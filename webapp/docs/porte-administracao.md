# Porte de Conta e Administração — etapa 3 da migração total (especificação)

Este documento é a especificação da **etapa 3** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.5 itens N1, N2, N3, N4, N7, N11 e
N13, §4.6 e §5): o que falta da conta (recuperação de senha, perfil, ativar e
desativar o 2FA, volta ao endereço pretendido), a administração de usuários,
grupos, permissões e módulos, a Visão geral e as Configurações, as telas de
administração do e-mail, as atualizações de banco, o checkup e o backup
conforme a decisão do dono. Aparência e marca (N8, etapa 4) e o Assistente (N9,
etapa 8) **não** entram.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/administracao/`, o schema
Drizzle e as dependências), construir (API, comandos, telas), integrar,
revisar, verificar e fechar. Nada é publicado em produção antes do dia da
virada (o deploy prepara, não liga).

Convenções (as mesmas de [`porte-nucleo.md`](porte-nucleo.md)):

- **AD**_n_ é um **requisito**: um comportamento observável do PHP atual que o
  porte reproduz, com a origem em `arquivo:linha`. Caminhos a partir da raiz
  do repositório; `N/` quer dizer `core/src/` e `C/` quer dizer
  `core/controllers/`. As linhas são as do PHP em `9ec2aea` (22/12/2026).
- **XA**_n_ é uma **divergência deliberada** (§5): só por segurança, LGPD,
  defeito do PHP corrigido no app ou impossibilidade técnica, cada uma
  justificada e com o teste que a prova.
- **PDA**_n_ é um **defeito do PHP achado neste porte** (§6), com a
  reprodução. Pela regra da migração total (plano §2, itens 3 e 4), o defeito
  é corrigido **só no app novo**; o PHP só recebe o que for urgente de
  segurança, LGPD ou perda de dado, e quem decide é o orquestrador.
- **DA**_n_ é uma **decisão do dono aplicada por padrão** (§4): o padrão que
  esta etapa segue, registrado como **padrão a confirmar pelo dono**, com o
  ponto exato do código que muda se ele escolher outra opção.
- Textos entre aspas são exatos (acentos, pontuação, travessões).
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo gesto
  nos dois lados, não só o mesmo dado.

Serviços do núcleo que esta etapa **usa e não reinventa** (etapa 1,
[`porte-nucleo.md`](porte-nucleo.md)): `notificar()` (nenhuma ação desta
etapa cria notificação: conferido em `C/auth.php`, `C/admin.php`,
`C/admin_mail.php` e `N/Auth.php`, que só servem o sino já portado; o app
também não cria, AD121), a fila `mail_queue` (`enfileirar`,
`processarFila`, `estatisticaDaFila`, `recentesDaFila`, `reenfileirarFalhas`,
`enfileirarTeste`), o cliente SMTP (`conversarSmtp`, `enviarEmail`), a cifra
(`cifrarSegredo`/`revelarSegredo`), a configuração efetiva (`configDoEmail`), a
casca (`aplicarCasca`, `normalizarCampoCasca`), a auditoria
(`registrarAuditoria`, `ctx.auditar`), a limpeza (`executarLimpeza`), o
executor e a trava das tarefas (`pegarTrava`/`soltarTrava`), o registro de
execução (`tarefas.<nome>.ultima_execucao`), o tradutor de endereços antigos
(`enderecosAntigos` do `defineModule` e o mapa do núcleo) e a gravação em
`settings` pela visão (`tabelaDeConfiguracoes`).

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões do dono aplicadas por padrão](#4-decisões-do-dono-aplicadas-por-padrão)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Colunas lidas e gravadas](#8-colunas-lidas-e-gravadas)
9. [Contratos Zod](#9-contratos-zod)
10. [Schema Drizzle](#10-schema-drizzle)
11. [Dependências](#11-dependências)
12. [Pendências e encaixes](#12-pendências-e-encaixes)
13. [Estado no servidor (etapa API, 22/12/2026)](#13-estado-no-servidor-etapa-api-22122026)
14. [Estado na web (etapa Web, 23/12/2026)](#14-estado-na-web-etapa-web-23122026)
15. [Estado na publicação (etapa Deploy, 23/12/2026)](#15-estado-na-publicação-etapa-deploy-23122026)
16. [Estado final (etapa Integrar, 23/12/2026)](#16-estado-final-etapa-integrar-23122026)
17. [Revisão, rodada 1 (23/12/2026)](#17-revisão-rodada-1-23122026)
18. [Revisão, rodada 2 (23/12/2026)](#18-revisão-rodada-2-23122026)
19. [Revisão: correção das correções (23/12/2026)](#19-revisão-correção-das-correções-23122026)
20. [Fechamento (24/12/2026)](#20-fechamento-24122026)
21. [Velocidade do porte](#21-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                                    | Linhas | Papel                                                                                    |
| -------------------------------------------------------------------------- | -----: | ---------------------------------------------------------------------------------------- |
| `C/auth.php` (154–333, 414–475, 577–774, 814–826)                          |   ~560 | perfil, senha, 2FA, recuperação de senha, telas de entrada, volta ao endereço pretendido |
| `C/admin.php`                                                              |  1 700 | acesso, menu, usuários, ficha, grupos, módulos, Visão geral, Configurações, migrações    |
| `C/admin_mail.php`                                                         |  1 310 | as sete abas de E-mail (configuração, layout, teste, recebimento, fila, diagnóstico...)  |
| `C/admin_backup.php`                                                       |    486 | só para a decisão N7 (a tela não é portada, DA1)                                         |
| `N/Auth.php`                                                               |    562 | `establish`, `provisionFromMoodle` (acessos padrão), época de senha, `requireLogin`      |
| `N/Perms.php`                                                              |    503 | `setGroupGrants`, `setUserGrants`, `inheritedFor`, `effectiveIgnoringAdmin`, `grantsOf`  |
| `N/Access.php`                                                             |     89 | o RBAC antigo que `moodle.default_access` ainda grava                                    |
| `N/Modules.php`, `N/AdminPanel.php`                                        |    245 | ordem/rótulo/ícone dos módulos, abas dos painéis por permissão                           |
| `N/Settings.php`, `N/Config.php`                                           |     98 | leitura e gravação de `settings`, o `config.php`                                         |
| `N/Totp.php`, `N/Session.php`, `N/Csrf.php`, `N/RateLimit.php`             |    485 | segredo, URI `otpauth`, época de restauração, CSRF, limite de tentativas                 |
| `N/Migrations.php`                                                         |    280 | executor, `split`, códigos tolerados, `schema_migrations`, aviso de pendência            |
| `N/HealthCheck.php`                                                        |    905 | o checkup (reescrito para o VPS, AD103)                                                  |
| `N/Exposicao.php`                                                          |    665 | a sonda de exposição (vira `smoke-test --raiz`, plano §8.5)                              |
| `N/Backup.php`, `N/BackupDump.php`, `N/BackupRestore.php`                  |  5 537 | só para a decisão N7: a higiene da restauração (1156–1236), a época (1351–1372)          |
| `N/MailConfig.php`                                                         |    288 | campos, origem por campo, `save`, `reset`, trava `mail.lock`                             |
| `N/MailTester.php`                                                         |    278 | teste de entrega: três caminhos, 12 por hora, histórico, dicas por código                |
| `N/MailDiagnostics.php`                                                    |    314 | ambiente, saúde da fila, DNS (SPF, DMARC, DKIM, MX), portas                              |
| `N/MailInbox.php`                                                          |    478 | teste de recebimento IMAP/POP3 por socket                                                |
| `N/ImapCliente.php`                                                        |    402 | o cliente IMAP do Meu espaço (fica para a etapa 8; lido para o encaixe, §12)             |
| `install.php`, `scripts/migrate.php`, `scripts/banco-local.php`            |   ~500 | instalador e linha de comando das migrações                                              |
| `scripts/imap_falso.py`                                                    |    263 | servidor IMAP de teste (usado nos testes do recebimento)                                 |
| `core/views/layout.php` (215–224), `N/Layout.php` (110)                    |     11 | aviso de migração pendente no topo                                                       |
| `sql/schema.sql` e `sql/migrations/002…023`                                |      — | `users`, `user_groups`, `user_group_members`, `permission_grants`, `modules`...          |
| `modules/*/module.php` (chave `admin`), `modules/meu/lib.php` (409–461)    |      — | abas dos painéis de cada módulo; a trava contra endereço interno do Meu espaço           |
| `deploy/vps/backup.sh`, `restaurar-ensaio.sh`, `mariadb/webapp-visoes.sql` |      — | backup externo, ensaio de restauração, visões do usuário do banco do Node                |

E o que o app novo já tem e esta etapa usa: `nucleo/autenticacao.ts`,
`limiteLogin.ts`, `moodle.ts`, `totp.ts` (com o anti-replay), `senhas.ts`,
`sessao.ts`, `contas.ts` (a visão de contas), `permissoes.ts`, `modulos.ts`,
`estabelecer.ts`, `rotas/conta.ts` (`/me`, `/logout`, `/senha`),
`rotas/entrada.ts`, os serviços de e-mail, fila, limpeza e tarefas da etapa 1,
`contextos/acesso.ts` (`QUALQUER_USUARIO`, `ADMIN_GLOBAL`), o catálogo gerado
(`catalogo.gerado.ts`) e, na tela, `Entrar.tsx`, `TrocarSenha.tsx`,
`sessao.ts` (`voltaValida`, `comVolta`), `menus.ts` e `admin/VisaoGeral.tsx`.

### 1.2 O que fica de fora (e o encaixe)

- **Aparência, marca, temas, CSS do administrador, galeria de superfícies,
  portal com as opções da marca** (`admin_appearance.php`, `surfaces.php`, as
  ações `appearance*`, `theme_*`, `surfaces`): etapa 4 (N8). Esta etapa
  reserva no menu da Administração a posição de "Aparência" (entre
  "Configurações" e "Atualizações de banco") e o tradutor deixa esses
  endereços sem destino até lá.
- **Assistente (IA)** (`assistente*`): etapa 8 (N9). Mesma reserva de posição
  ("Assistente (IA)", entre "E-mail" e "Auditoria").
- **Cliente IMAP do Meu espaço** (`N/ImapCliente.php`): etapa 8 (MEU3). Esta
  etapa entrega a trava contra endereço interno (AD87) que ele vai reusar.
- **Backup e restauração pela tela** (`admin_backup.php`, `N/Backup*.php`): não
  são portados (DA1). Entra a tela de status e o comando de restauração.
- **Sonda de exposição pela tela** (`health_exposicao`, `N/Exposicao.php`):
  vira o `smoke-test.sh --raiz` diário (plano §4.2, §8.5; etapa 11). O checkup
  do Node mostra o resultado do último smoke, se houver (AD104).

### 1.3 O que já existe no app e só é conferido aqui

- Troca de senha pelo próprio usuário (`POST /auth/senha`, `TrocarSenha.tsx`),
  com o limite `senha:<id>` (L7) e a derrubada das outras sessões.
- Volta ao endereço pretendido depois de entrar (`voltaValida`, `comVolta`,
  `?volta=` na entrada e na troca obrigatória): AD27 só acrescenta o que falta.
- Teto absoluto de sessão de 12 h (`SESSION_MAX_SECONDS=43200`) e inatividade
  de 8 h: DA4 mantém.
- Auditoria (tela, filtro, IP mascarado, atividade recente): etapa 1.

---

## 2. Requisitos

### A. Recuperação de senha

- **AD1** Link "Esqueci minha senha" na tela de entrada (`C/auth.php:434-436`),
  abaixo do botão "Entrar". No app, já há a tela de entrada; o link leva a
  `/esqueci-senha`.
- **AD2** Tela "Recuperar senha" (`C/auth.php:734-753`), fora do shell
  (`renderBare`): avisos de uma tela para a outra no topo; texto "Informe seu
  e-mail e enviaremos um link para redefinir a senha."; campo de e-mail
  (`type="email"`, `required`, `autofocus`, marcador "seu@email.com"); botão
  "Enviar link"; link "Voltar ao login". Título da aba "Recuperar senha".
- **AD3** Pedido (`C/auth.php:283-301`): só POST com CSRF (GET volta para a
  tela); o e-mail é aparado; procura `users` com `email = ?` (collation
  `utf8mb4_unicode_ci`, sem diferenciar maiúsculas) e `active = 1`; **só** se
  a conta existe, está ativa e tem senha local (`password_hash` não nulo):
  token de 32 bytes aleatórios em hexadecimal (64 caracteres), grava
  `password_resets (user_id, token_hash, expires_at)` com `token_hash =
sha256(token)` em hexadecimal e `expires_at = NOW() + INTERVAL 30 MINUTE`
  (relógio do banco), e manda o e-mail. Em **todos** os casos a resposta é a
  mesma: aviso de sucesso "Se o e-mail existir, enviaremos as instruções de
  redefinição." e volta à tela de entrada. Conta só do Moodle (sem senha
  local) não recebe nada. Ver XA1, XA2, XA3 e PDA1.
- **AD4** E-mail da recuperação (`C/auth.php:296-297`): assunto "Redefinição de
  senha"; corpo `<p>Para redefinir sua senha, acesse: <a href="LINK">LINK</a></p><p>O link vale por 30 minutos.</p>`,
  com `LINK` = `core_url('index.php?m=auth&a=reset&token=' . token)`; passa
  pela casca no envio (NC20, NC27). No PHP o envio é síncrono
  (`Mailer::send`); no app vai pela fila (XA1).
- **AD5** Tela "Redefinir senha" (`C/auth.php:755-774`), fora do shell: texto
  "Defina sua nova senha."; campos "Nova senha (mín. 8 caracteres)" e
  "Confirmar nova senha" (`minlength="8"`, `required`); botão "Redefinir
  senha"; o token num campo escondido. A tela **não** confere o token antes de
  aparecer: a conferência é na gravação.
- **AD6** Gravação (`C/auth.php:307-332`): só POST com CSRF; procura
  `password_resets` com `token_hash = sha256(token)`, `used_at IS NULL` e
  `expires_at > NOW()`; sem linha → aviso de erro "Link inválido ou expirado."
  e vai para "Recuperar senha"; nova senha com menos de 8 bytes (`strlen`) ou
  confirmação diferente → aviso "Senha muito curta ou confirmação divergente."
  e volta à mesma tela com o token; senão grava `password_hash` (bcrypt
  `$2y$12$`) e `force_password_change = 0` na conta, registra a época
  (`password_changed_at = NOW()`, `N/Auth.php:461-466`) — o que derruba toda
  sessão aberta da pessoa na próxima requisição —, marca `used_at = NOW()` no
  pedido, aviso "Senha redefinida. Faça login." e vai para a entrada. Não
  audita, não confere se a conta continua ativa e não invalida outros pedidos
  ainda válidos da mesma pessoa (PDA9; XA4).
- **AD7** Limpeza dos pedidos: alvo `password_resets` da limpeza (7 dias, piso
  1; NC39), já portado. A restauração apaga todos (DA1, AD112).

### B. Perfil e "Meus acessos"

- **AD8** Tela "Meu perfil" (`C/auth.php:577-640`; ação `profile` exige login,
  `:154-157`): título "Meu perfil" (ícone `bi-person`); cartão do formulário
  com "Nome" (obrigatório), "E-mail" (desabilitado), "Usuário" (desabilitado,
  com "Conta vinculada ao Moodle." e o ícone `bi-mortarboard` quando
  `auth_source = 'moodle'`), "Telefone"; botões "Salvar" e "Senha e 2FA"
  (ícone `bi-shield-lock`, leva à tela de segurança). Título da aba "Meu
  perfil".
- **AD9** Cartão "Meus acessos" (`C/auth.php:613-636`): para cada módulo de
  `Modules::all()` — na ordem da Administração > Módulos, **inclusive os
  desativados** — em que a pessoa tem ao menos uma permissão efetiva: ícone e
  nome do módulo (rótulo do hospital, se houver) e o selo "N/T permissões"
  (efetivas / total do catálogo do módulo). Embaixo, "Grupos:" com um selo por
  grupo da pessoa (sem ordem definida: o `SELECT` não tem `ORDER BY`). No app,
  a lista vem só dos módulos do catálogo (todos os oito, portados ou não, como
  o PHP) e os grupos em ordem alfabética (XA6).
- **AD10** Gravação do perfil (`C/auth.php:159-172`): POST com CSRF; nome e
  telefone aparados; nome vazio → "Informe o nome."; senão `UPDATE users SET
name, phone` da própria conta, atualiza o nome da sessão e "Perfil
  atualizado."; volta ao perfil. Sem limite de tamanho (nome acima de 150 ou
  telefone acima de 40 caracteres derrubam o pedido no `sql_mode` estrito,
  PDA11) e sem auditoria (o plano pede auditar, §3.5 N1). Ver XA5.

### C. Senha e verificação em duas etapas

- **AD11** Tela "Senha e verificação em duas etapas" (`C/auth.php:642-732`;
  título da aba "Senha e 2FA"): com troca obrigatória (ou `force=1` no
  endereço), o alerta "Você precisa definir uma nova senha antes de
  continuar."; dois cartões lado a lado. A tela usa o Bootstrap e os ícones
  locais (`vendor_local`) e só carrega os scripts do QR na etapa que mostra o
  QR: nada de outro host na página que mostra o segredo (U1). No app, a troca
  obrigatória continua na tela já portada (`/trocar-senha`); a tela normal é
  `/perfil/seguranca`.
- **AD12** Cartão "Alterar senha" (`C/auth.php:654-681`): conta só do Moodle
  sem senha local mostra "Sua conta autentica pelo Moodle. Definir uma senha
  local é opcional (permite entrar mesmo se o Moodle estiver fora do ar)."; o
  campo "Senha atual" aparece só fora da troca obrigatória e com senha local;
  "Nova senha (mín. 8 caracteres)", "Confirmar nova senha"; botão "Alterar
  senha". A gravação é o `POST /auth/senha` já portado (`C/auth.php:180-230`;
  L7). Ver PDA3 e XA7 (conta só do Moodle).
- **AD13** Cartão "Verificação em duas etapas (2FA)", estado **ativo**
  (`C/auth.php:687-693`): selo "Ativo" e "Sua conta exige código do
  autenticador ao entrar."; campo "Código" (`inputmode="numeric"`,
  `maxlength="6"`) e botão "Desativar".
- **AD14** Estado **em configuração** (`C/auth.php:694-710`): "1. Adicione a
  chave abaixo no Google/Microsoft Authenticator (ou leia o QR):"; a chave
  (base32) em fonte monoespaçada; o QR desenhado na própria página a partir da
  URI `otpauth` (com `noscript` "Sem JavaScript o QR não aparece: digite a
  chave acima no aplicativo."; rótulo "QR Code 2FA"); "2. Digite o código
  gerado para confirmar:"; campo (marcador "000000", `maxlength="6"`) e botão
  "Ativar 2FA".
- **AD15** Estado **desligado** (`C/auth.php:711-716`): "Proteja sua conta
  exigindo um código do aplicativo autenticador além da senha." e o botão
  "Configurar 2FA" (ícone `bi-qr-code`).
- **AD16** "Configurar 2FA" (`C/auth.php:238-245`): POST com CSRF; descarta a
  chave antiga `2fa_setup_secret` da sessão (a da tela que mandava o segredo a
  um serviço externo, U1); gera um segredo novo (`Totp::generateSecret`: 20
  bytes aleatórios em base32, 32 caracteres; `N/Totp.php:15-19`) e o guarda na
  sessão (`2fa_setup_local`); volta à tela. Um novo clique troca o segredo.
- **AD17** URI de provisionamento (`N/Totp.php:47-53`):
  `otpauth://totp/` + `rawurlencode(<emissor> + ':' + <e-mail da conta>)` +
  `?secret=<segredo>&issuer=` + `rawurlencode(<emissor>)` +
  `&algorithm=SHA1&digits=6&period=30`, com emissor = nome da organização
  (`Branding::name()`: `brand.name` → `org_name` → `app.name` → "Portal
  Corporativo"). No app, o nome vem de `nomeDaMarca` (unidade da sessão).
- **AD18** "Ativar 2FA" (`C/auth.php:247-262`): POST com CSRF; descarta
  `2fa_setup_secret`; com o segredo em configuração e o código válido
  (`Totp::verify`, janela ±1, `N/Totp.php:21-34`; o código perde tudo que não
  é dígito e precisa ter 6) → `UPDATE users SET two_factor_secret = <segredo>,
two_factor_enabled = 1`, tira o segredo da sessão, audita `2fa.enable`
  (entidade `users`, id da própria conta, detalhes `{"qr":"local"}`, sem
  módulo) e "Verificação em duas etapas ativada."; senão "Código inválido — o
  2FA não foi ativado.". O segredo é gravado **em claro** (ADR 0002; DA6). A
  marca `{"qr":"local"}` é a que `sql/consultas/2fa-qr-externo-producao.sql`
  usa para separar os segredos que foram ao serviço externo (U1): o app grava
  a mesma.
- **AD19** "Desativar" (`C/auth.php:264-276`): POST com CSRF; com 2FA ativo e o
  código válido para o segredo gravado → `UPDATE users SET two_factor_secret =
NULL, two_factor_enabled = 0`, audita `2fa.disable` (sem detalhes) e
  "Verificação em duas etapas desativada."; senão "Código inválido — o 2FA
  continua ativo.". Não pede a senha.
- **AD20** Nenhuma das três ações do 2FA limita palpites de código nem
  impede o reuso do mesmo código (PDA10; XA8).
- **AD21** Segundo fator na entrada e troca de senha: já portados
  (`rotas/entrada.ts`, `rotas/conta.ts`; L1–L10). Esta etapa não muda o login.

### D. Volta ao endereço pretendido

- **AD22** Sem sessão, o PHP guarda o endereço pedido (`REQUEST_URI`) em
  `intended_url` antes de mandar à entrada (`N/Auth.php:544-551`).
- **AD23** Depois de entrar (senha, ou senha e código; `C/auth.php:814-826`):
  com troca obrigatória, vai para a tela de segurança com `force=1` (o
  endereço pretendido fica guardado e se perde: depois da troca, a senha leva
  ao Início, `:227`); senão, se o endereço guardado contém `index.php` e não
  contém `m=auth`, vai para `BASE_URL` + a parte a partir de `/index.php`
  (nunca para outro domínio); senão, Início.
- **AD24** No app (já existe, `web/src/sessao.ts`): o destino de volta vai no
  `?volta=` e só aceita caminho do próprio app (começando por `/`, sem `//`,
  `/\`, `/api/`, `/entrar`, `/trocar-senha` nem caractere de controle). O
  endereço antigo passa pelo tradutor antes (`/index.php?...` → caminho novo,
  AD120), então favoritos e links de e-mail chegam ao destino depois da
  entrada. Diferença: a troca obrigatória **mantém** o destino (o PHP perdia).
- **AD25** O destino sobrevive ao 2FA (a etapa do código fica na mesma tela de
  entrada) e à recuperação de senha **não** (depois de "Redefinir senha", a
  entrada abre sem destino, como no PHP).

### E. Usuários

- **AD26** Acesso (`C/admin.php:29-56`): toda ação da Administração exige
  login; as do núcleo (lista `$coreActions`) exigem administrador global
  (`Auth::requireGlobalAdmin`, 403 "Acesso restrito aos administradores da
  plataforma."); a Visão geral exige `AdminPanel::canAccess` (admin global,
  quem gerencia layouts ou quem alcança alguma aba de painel de módulo). No
  app: `config.perm = ADMIN_GLOBAL` nas rotas do núcleo (já existe), e as de
  painel de módulo com as chaves do módulo.
- **AD27** Menu da Administração (`C/admin.php:58-98`), seção
  "Administração": "Visão geral" (`bi-speedometer2`, todos); só para o admin
  global, nesta ordem: "Usuários" (`bi-people`), "Grupos de permissões"
  (`bi-diagram-3`), "Módulos" (`bi-grid`), "Configurações" (`bi-sliders`),
  "Aparência" (`bi-palette`, etapa 4), "Atualizações de banco"
  (`bi-database-up`), "Backup" (`bi-hdd-stack`), "E-mail" (`bi-envelope-at`),
  "Assistente (IA)" (`bi-stars`, etapa 8), "Auditoria" (`bi-journal-text`, já
  portado); seção "Padronização" com "Layouts de documentos" (já portado);
  seção "Configuração dos módulos" com um item por módulo que tenha painel
  alcançável (AD71). No app, cada item entra quando a tela existe; o
  "Checkup do sistema" fica no item de "Atualizações de banco" (chave ativa
  `migrations`, como o PHP, `:1662`).
- **AD28** Lista "Usuários" (`C/admin.php:477-563`): título "Usuários"
  (`bi-people`); botão "Novo usuário" (`bi-plus-lg`); busca "Buscar por nome,
  e-mail ou usuário" (`LIKE %q%` em `name`, `email` e `username`, sem escapar
  `%` e `_`, PDA7); `ORDER BY name LIMIT 500` (sem paginação; XA9); colunas:
  "Usuário" (nome em negrito; selo "Admin" se `is_admin`; selo com
  `bi-mortarboard` e título "Autentica via Moodle" se `auth_source =
'moodle'`; embaixo "e-mail · usuário"), "Grupos" (selos), uma coluna por
  módulo de `Modules::all()` (ícone, título = nome) com a contagem de
  permissões efetivas (admin global = total do catálogo) em selo verde ou "—",
  "Status" ("ativo" verde, "inativo" vermelho) e as ações "Permissões"
  (`bi-shield-check`) e "Editar" (`bi-pencil`).
- **AD29** Formulário (`C/admin.php:565-663`): título "Novo usuário" ou
  "Editar usuário" (`bi-person-gear`); cartão "Dados do usuário": "Nome *",
  "Usuário *", "E-mail _" (`type="email"`), "Senha" com "(em branco = não
  alterar)" na edição ou "_" na criação (`minlength="8"` só no HTML; PDA4),
  para conta do Moodle "Conta vinculada ao Moodle — senha local é opcional.";
  chaves "Exigir troca de senha no próximo login", "Ativo" (marcada na
  criação) e "Administrador global (todas as permissões em todos os
  módulos)"; cartão "Grupos" com "O usuário herda todas as permissões dos
  grupos marcados. Ajustes finos são feitos em **Permissões** após salvar.",
  sem grupos "Nenhum grupo criado ainda — criar grupo.", uma caixa por grupo
  (nome e "— descrição"), na edição o botão "Editar permissões individuais";
  botões "Salvar" e "Cancelar"; na edição de outra conta, o formulário
  "Desativar usuário" (`bi-person-x`) com a confirmação "Desativar este
  usuário?".
- **AD30** Gravação (`C/admin.php:665-749`): POST com CSRF; nome, usuário e
  e-mail aparados e obrigatórios ("Preencha nome, usuário e e-mail.", volta à
  lista); usuário com `:` → "O nome de usuário não pode conter \":\"."; e-mail
  com `:` → "O e-mail não pode conter \":\"." (os dois voltam ao formulário);
  duplicidade **cruzada** (`username IN (usuario, email) OR email IN (email,
usuario)`, outra conta) → "Já existe um usuário com esse e-mail ou nome de
  usuário."; o e-mail não é validado no servidor (PDA4).
- **AD31** Edição: `UPDATE users SET name, username, email, is_admin, active,
force_password_change`; com senha preenchida, grava o hash (`$2y$12$`) e a
  época (`password_changed_at = NOW()`), o que derruba as sessões da conta na
  próxima requisição; se for a própria conta, mantém a sessão atual; audita
  `user.update` (entidade `users`, id, módulo `admin`, **sem detalhes**,
  PDA12). Ver XA10, XA11.
- **AD32** Criação: senha obrigatória ("Defina uma senha inicial."); `INSERT
INTO users (name, username, email, password_hash, is_admin, active,
force_password_change)`; registra a época; audita `user.create` (módulo
  `admin`, sem detalhes); depois de criar vai para a ficha de permissões da
  conta nova ("Usuário salvo."); na edição, para a lista.
- **AD33** Grupos da conta (`C/admin.php:737-745`): apaga todas as filiações e
  insere as marcadas (só ids de grupos existentes, sem repetir), sem
  auditoria do que mudou.
- **AD34** Desativar (`C/admin.php:751-760`): POST com CSRF; nunca a própria
  conta; `UPDATE users SET active = 0`; audita `user.deactivate` (módulo
  `admin`); "Usuário desativado."; volta à lista. Não existe excluir. A conta
  desativada perde a sessão na próxima requisição (`N/Auth.php:505-513`). A
  própria conta pode ser desativada pelo formulário de edição (PDA5).
- **AD35** Conta de administrador e a visão de contas: no PHP, o admin global
  edita qualquer conta, inclusive de outros administradores. No app em
  produção, o usuário do banco do Node não alcança contas de administrador
  (visão `unificar_webapp_contas`, pdf2-04); toda gravação nelas (senha, 2FA,
  dados, promoção, rebaixamento, ativação) vai para o comando do servidor
  (DA2, AD114–AD117).

### F. Ficha de permissões

- **AD36** Tela (`C/admin.php:762-813`): título "Permissões — <nome>"
  (`bi-shield-check`), botão "Voltar"; para administrador global, o alerta
  "Este usuário é **administrador global** e possui todas as permissões
  automaticamente — a matriz abaixo não se aplica enquanto essa opção estiver
  ativa."; "Grupos do usuário:" com selos; a árvore (AD37) com as caixas
  marcadas = efetivo **sem o papel de administrador**
  (`Perms::effectiveIgnoringAdmin`, `N/Perms.php:470-490`) e as herdadas de
  grupo (`inheritedFor`) marcadas com o ícone `bi-diagram-3` "Herdada de
  grupo"; a legenda "= herdada de grupo. Desmarcar uma permissão herdada cria
  uma exceção individual (negação) para este usuário; marcar uma não herdada
  cria uma concessão individual."; botões "Salvar permissões" e "Cancelar".
  Conta inexistente → volta à lista.
- **AD37** Árvore (`C/admin.php:118-197`): um cartão por módulo de
  `Modules::all()` que tenha catálogo, com o ícone e o nome; um botão por
  preset (`bi-magic`, o rótulo do preset) que marca exatamente as chaves do
  preset expandido e desmarca as outras do módulo; "Marcar tudo" e "Limpar";
  um bloco por recurso (rótulo em caixa alta, link "todas" que marca as ações
  do recurso) e uma caixa por ação ("rótulo da ação").
- **AD38** O que a ficha mostrou (`C/admin.php:799-804`): um campo escondido
  por módulo, `perms_mostradas[<slug>]`, com as chaves do catálogo que
  apareceram marcadas, separadas por vírgula.
- **AD39** Gravação (`C/admin.php:815-894`): POST com CSRF; conta inexistente
  → lista; para cada módulo do formulário que existe no catálogo
  (`admin_read_perms_post`, `:200-211`): `antes` = efetivo atual (sem o papel,
  se a conta for admin); com `perms_mostradas`: `marcou` = marcadas − mostradas,
  `desmarcou` = mostradas − marcadas; nada mudou → o módulo não é regravado;
  senão o desejado = (`antes` ∪ `marcou`) − `desmarcou`; sem `perms_mostradas`
  (formulário antigo), o desejado = as marcadas. Grava com
  `Perms::setUserGrants` (AD40) e calcula concedidas (depois − antes) e
  revogadas (antes − depois) por módulo.
- **AD40** `setUserGrants` (`N/Perms.php:370-414`): só chaves do catálogo;
  herdado = o que os grupos concedem (`inheritedFor`, chave normalizada) ∪
  tudo, se o módulo é `'todos'`; apaga os registros individuais da conta no
  módulo; para cada chave do catálogo: desejada e não herdada → `allowed = 1`;
  não desejada e herdada → `allowed = 0`; igual ao herdado → nada;
  `granted_by` = quem gravou. Sem transação (XA13).
- **AD41** Auditoria (`C/admin.php:862-865`): `perms.user_update` (entidade
  `users`, id, módulo `admin`) com detalhes
  `{"concedidas":{"<slug>":["chave",...]},"revogadas":{...}}` quando algo
  mudou, senão sem detalhes.
- **AD42** Avisos (`C/admin.php:866-892`): conta admin com algum módulo
  regravado → "Permissões individuais gravadas. Enquanto for administrador
  global, este usuário continua com todas as permissões."; nada mudou →
  "Nenhuma permissão foi alterada."; senão "Permissões do usuário
  atualizadas: N concedida(s), N revogada(s)." e, havendo revogadas, um aviso
  "Revogadas: <Módulo>: <Recurso> — <Ação>, ...; <Módulo>: ...." (rótulos do
  catálogo; chave crua se não houver rótulo). Volta à ficha.
- **AD43** As regras PM1, PM4–PM7, L5 e L9 valem também na gravação: a ficha
  lê e grava pelas mesmas funções de efetivo, herança e normalização
  (`norm()`) que o diferencial de permissões já confere; uma linha gravada à
  mão fora do catálogo não aparece marcada nem é regravada; o módulo `'todos'`
  mostra tudo marcado menos as negações e grava a negação ao desmarcar.

### G. Grupos

- **AD44** Lista (`C/admin.php:898-938`): título "Grupos de permissões"
  (`bi-diagram-3`), botão "Novo grupo"; texto "Defina as permissões uma vez no
  grupo e todos os membros as herdam. Exceções individuais podem ser feitas na
  tela de permissões de cada usuário."; colunas "Grupo" (nome e descrição),
  "Membros" (contagem), "Permissões" (contagem de `allowed = 1`) e editar;
  vazia, "Nenhum grupo criado."; `ORDER BY name`.
- **AD45** Formulário (`C/admin.php:940-1020`): título "Novo grupo" ou "Editar
  grupo"; cartão "Dados do grupo" com "Nome *" (marcador "ex.: Gestores de
  RH") e "Descrição"; cartão "Membros" com o filtro "filtrar..." e uma caixa
  por usuário **ativo** (nome e e-mail, `ORDER BY name`, todos de uma vez);
  "Permissões do grupo" com a árvore (AD37) marcada pelas concessões do grupo
  lidas com `norm()` (PM5); botões "Salvar grupo" e "Cancelar"; na edição,
  "Excluir grupo" (`bi-trash`) com a confirmação "Excluir este grupo? Os
  membros perdem as permissões herdadas dele.".
- **AD46** Gravação (`C/admin.php:1022-1059`): POST com CSRF; nome aparado e
  obrigatório ("Informe o nome do grupo."); nome repetido (collation) → "Já
  existe um grupo com esse nome." (as duas voltam à lista); cria ou atualiza
  `user_groups (name, description)`; **apaga todos os membros e insere os
  marcados** (só ids de usuários existentes); **regrava todas as concessões**
  de cada módulo do formulário (`setGroupGrants`, `N/Perms.php:342-360`: apaga
  as do grupo no módulo e insere as marcadas que estão no catálogo, `allowed =
1`); audita `perms.group_save` (entidade `user_groups`, id, módulo `admin`,
  detalhes `{"name":"<nome>"}`); "Grupo salvo."; volta ao formulário. Ver
  XA12.
- **AD47** Exclusão (`C/admin.php:1061-1072`): POST com CSRF; apaga as
  concessões do grupo e o grupo (os membros vão junto pela chave estrangeira
  `ON DELETE CASCADE`); audita `perms.group_delete` (módulo `admin`); "Grupo
  excluído."; volta à lista.

### H. Módulos

- **AD48** Tela (`C/admin.php:1076-1158`): título "Módulos" (`bi-grid`);
  tabela com "Módulo" (ícone do hospital ou do manifesto, nome; selo "arquivos
  ausentes" se o slug está no banco sem manifesto; descrição do manifesto),
  "Nome no sistema" (campo, até 100, marcador = nome do manifesto), "Ícone"
  (campo, até 60, marcador = ícone do manifesto), "Ordem" (0..9999), "No topo"
  e "Ativo" (caixas); botão "Salvar". As linhas vêm de `modules ORDER BY
sort_order`.
- **AD49** Abrir a tela **grava** (`C/admin.php:1100-1107`): para cada
  manifesto em disco, `INSERT INTO modules (slug, name, icon, sort_order,
active) VALUES (..., 1) ON DUPLICATE KEY UPDATE name, icon` (PDA8; XA14).
- **AD50** Gravação (`C/admin.php:1077-1099`): POST com CSRF; para cada linha
  enviada: `active` e `show_in_topbar` pelas caixas, `sort_order` preso em
  0..9999, `label` aparado (vazio → nulo; senão até 100 caracteres),
  `custom_icon` aparado e aceito só se casar com `^bi-[a-z0-9-]{1,50}$`
  (senão nulo); `UPDATE modules ... WHERE slug = ?`; "Módulos atualizados.";
  sem auditoria (XA14). Desativar um módulo vale na hora para as rotas dele
  (404 "Módulo não encontrado ou desativado.", já portado).

### I. Visão geral e moldura dos painéis

- **AD51** Visão geral de quem **não** é admin global (`C/admin.php:241-250`):
  título "Administração" (`bi-gear`), "Você tem acesso às configurações
  abaixo. A gestão de usuários, grupos e permissões é feita pelos
  administradores da plataforma." e os cartões dos painéis (AD54).
- **AD52** Visão geral do admin global (`C/admin.php:251-309`): título
  "Administração da plataforma"; quatro números — "Usuários" (todas as contas,
  `bi-people`), "Ativos" (`active = 1`, `bi-person-check`), "Grupos"
  (`bi-diagram-3`), "Contas Moodle" (`auth_source = 'moodle'`,
  `bi-mortarboard`); o alerta da fila (AD53); "Atividade recente" (já
  portada, NC37); os cartões dos painéis.
- **AD53** Alerta da fila (`C/admin.php:281-287`): com pendentes ou falhas,
  "Fila de e-mails: N pendente(s), N com falha — gerenciar." (link para a aba
  Fila). Pendentes = `status = 'pending'` (inclui as retidas).
- **AD54** Cartões "Configuração dos módulos" (`C/admin.php:214-237`): um por
  módulo com painel alcançável (`AdminPanel::modulesFor`), com o ícone e o
  rótulo do painel (ou os do módulo) e a lista das abas alcançáveis separadas
  por " · " (as escondidas contam).
- **AD55** Moldura do painel de um módulo (`C/admin.php:313-388`,
  `N/AdminPanel.php:160-185`): `slug` só `[a-z0-9_-]`; sem manifesto, sem
  painel ou módulo desativado → 404 "Este módulo não possui painel de
  configuração."; sem nenhuma aba alcançável → 403 "Você não tem permissão
  para configurar este módulo."; aba pedida e não alcançável → 403 "Você não
  tem permissão para esta configuração."; sem aba → a primeira alcançável;
  cabeçalho "<ícone> <rótulo> — configuração" e o botão "Abrir o módulo"
  (`bi-box-arrow-up-right`); a barra de abas (a aba `hidden` só aparece quando
  é a atual); o conteúdo é a tela do módulo. Aba alcançável: admin global
  todas; os demais, as abas cujo `perm` (uma chave ou lista "qualquer uma")
  eles têm no módulo.
- **AD56** Abas declaradas hoje (`modules/*/module.php`, chave `admin`):
  Documentos (Setores `sectors.view`, Categorias `categories.view`, Usuários
  do setor `sectors.view` escondida — já portado), Comunicação (Categorias de
  canais `categories.view`, Emojis personalizados `emojis.view`, Mensagens
  `settings.view`), Enfermagem, Manutenção (Setores `sectors.view`,
  Categorias de equipamentos `categories.view`), RH (Departamentos
  `departments.view`, Cargos `positions.view`, Acessos dos funcionários
  `employee_access.view`, Aniversariantes (A4) `birthdays.configure`, Vacinas
  (catálogo) `vaccines.config`). Esta etapa entrega a moldura e o catálogo das
  abas no TypeScript (AD119); cada porte de módulo entrega o conteúdo das
  suas abas.

### J. Configurações

- **AD57** Tela (`C/admin.php:1160-1394`; título "Configurações",
  `bi-sliders`), cartão "Geral": "Nome da organização (exibido no topo)"
  (`org_name`, padrão = `app.name`); "ID da unidade padrão (módulos
  multi-unidade legados)" (`default_hospital_id`, padrão "1") com "Usado pelos
  módulos Documentos e Manutenção, que herdaram estrutura multi-unidade.";
  bloco "Notificações" (`bi-bell`) com o texto "De quanto em quanto tempo o
  sino procura novidades. Valores menores deixam a notificação mais imediata e
  aumentam o número de consultas; a aba em segundo plano usa o intervalo
  maior.", "Aba à frente (segundos)" (2..120) e "Aba em segundo plano
  (segundos)" (10..600), "Padrão: 5 s e 20 s (a mesma ordem de grandeza do
  chat)."; bloco "HTTPS" (sai da tela, XA15); botão "Salvar".
- **AD58** Gravação do "Geral" (`C/admin.php:1161-1192`): POST com CSRF;
  `org_name` aparado (vazio é gravado como vazio, e a marca cai para
  `app.name`); `default_hospital_id` = `max(1, (int))`;
  `notifications.poll_active` = 2..120 (padrão 5); `notifications.poll_idle`
  = 10..600 (padrão 20); os campos de HTTPS e HSTS; "Configurações salvas.";
  sem auditoria (XA15). O `default_hospital_id` vale para as sessões que
  nascerem depois (é lido no login, `N/Auth.php:329`).
- **AD59** Cartão "Limpeza automática" (`C/admin.php:1282-1357`): "última
  execução em dd/mm/aaaa hh:mm (N registro(s) removidos)" ou "ainda não
  executou" (`cleanup.last_run_at`, `cleanup.last_run_count`); o texto "Por
  quantos dias cada tipo de registro é guardado. Passado o prazo, o cron apaga
  — **0 significa nunca apagar**. O que ainda está em uso nunca é removido:
  notificação não lida, e-mail pendente na fila e o backup mais recente
  ficam."; a chave "Executar a limpeza junto com a rotina periódica (cron)"
  (`cleanup.enabled`); um campo por alvo (rótulo, 0..3650 "dias", o texto de
  ajuda de cada alvo e "Mínimo N dias (ou 0 para nunca apagar)." quando há
  piso); botões "Salvar prazos", "Simular (só contar)" (GET) e "Limpar agora"
  (POST, confirmação "Executar a limpeza agora? Os registros fora do prazo
  serão apagados."); a nota sobre a retenção dos pacotes de backup em
  "Administração › Backup" (sai com DA1). Rótulos, padrões, pisos e textos já
  estão no app (`Nucleo.ALVOS_LIMPEZA`, NC39–NC41).
- **AD60** "Salvar prazos" (`C/admin.php:1496-1503`): `cleanup.enabled` "1"/"0";
  cada prazo por `Cleanup::save` (0, ou entre o piso e 3 650; NC40; a regra
  `prazoParaGravar` já está portada); audita `cleanup.save` (entidade
  `settings`, sem id, módulo `admin`); "Prazos de limpeza salvos.".
- **AD61** "Simular" e "Limpar agora" (`C/admin.php:1505-1524`; NC47): GET
  simula, POST com CSRF executa; aviso "Simulação — seriam removidos N
  registro(s). <rótulo>: N · ..." ou "Limpeza concluída — removidos N
  registro(s). ..." ("nada fora do prazo" sem itens), tipo `success` com
  total > 0, senão `info`. Ver XA16.
- **AD62** Cartão "E-mail (SMTP)" (`C/admin.php:1359-1373`): "Habilitado" com
  "host:porta · de <remetente>" ou "Desabilitado" com o texto que manda
  habilitar em `config/config.php`. Lê **só o arquivo** (PDA14): no app, a
  configuração efetiva (XA15).
- **AD63** Cartão "Integração Moodle" (`C/admin.php:1374-1389`): "Habilitada"
  com URL, Serviço e "Token admin" ("configurado" ou "—"), ou "Desabilitada" e
  o texto de como habilitar. No app, lido do `webapp.env` (`MOODLE_*`); o
  token nunca aparece.
- **AD64** Mapa das chaves do `config.php` para o `webapp.env` (N3): tabela em
  §3.5. O `cron_secret` sai (o `cron.php` por URL já não existe no VPS; plano
  §8.5). As chaves de HTTPS (`security.force_https`, `security.hsts_seconds`,
  `security.hsts_subdomains`) ficam em `settings`, mas o app não as lê nem as
  grava: quem manda é o Nginx (`deploy/vps/nginx`). Sem prazo de retorno ao
  PHP (decisão do dono de 23/12/2026), podem ficar ou ser apagadas por
  migração versionada depois de D+1.

### K. E-mail: configuração

- **AD65** Tela "E-mail" (`C/admin_mail.php:175-229`): título "E-mail"
  (`bi-envelope-at`); à direita, "envio ligado"/"envio desligado" e "· SMTP
  host:porta" ou "· sem servidor SMTP (função mail())"; com `mail.lock`, o
  alerta de configuração travada; sete abas, nesta ordem: "Configuração"
  (`bi-sliders`), "Layout" (`bi-palette`), "Teste de entrega"
  (`bi-send-check`), "Recebimento" (`bi-inbox`), "Fila" (`bi-list-ol`),
  "Diagnóstico" (`bi-activity`), "Histórico de testes" (`bi-clock-history`);
  aba desconhecida → "Configuração". Todas as ações exigem admin global (a
  checagem é repetida em cada função, `:12-15`).
- **AD66** Aba "Configuração" (`C/admin_mail.php:232-399`): cada campo com o
  selo da origem do valor ("tela", "arquivo" ou "padrão",
  `N/MailConfig.php:86-92`); cartão "Servidor de saída (SMTP)" com "Enviar
  e-mails" (+ "Desligado, nada sai do sistema — comunicados e avisos ficam
  esperando na fila."), "Servidor", "Porta" (1..65535), "Segurança"
  (`N/MailConfig.php:44-48`: "STARTTLS (porta 587 — recomendado)", "SSL/TLS
  direto (porta 465)", "Sem criptografia (porta 25 — só em rede interna)"),
  "Usuário", "Senha" (marcador "•••••••• (guardada)" ou "não definida", a
  caixa "apagar a senha guardada" quando há senha, e o aviso sobre a chave do
  aplicativo de exemplo); cartão "Identificação da mensagem" com "Endereço
  \"De\"", "Nome do remetente" (marcador = nome da organização), "Responder
  para", "Nome na apresentação (EHLO)"; cartão "Comportamento" com "Tempo
  limite (s)" (3..60) e "Se o SMTP falhar" (três opções do `fallback_mail`);
  botões "Salvar" e "Devolver ao arquivo" (confirmação); o quadro "Como isto
  funciona". Com a trava, os campos ficam desabilitados e os botões somem.
- **AD67** "Salvar" (`C/admin_mail.php:83-129`, `N/MailConfig.php:213-240`):
  com a trava → "A configuração de e-mail está travada em config/config.php
  (mail.lock)."; senão, para cada campo enviado: limpa CR, LF e NUL e apara;
  `enabled` "1"/"0"; `port` = `max(1, min(65535, (int) ou 587))`; `timeout` =
  `max(3, min(60, (int) ou 15))`; `encryption` em `tls|ssl|''` (senão `tls`);
  `fallback_mail` em `auto|0|1` (senão `auto`); `from` e `reply_to` vazios ou
  e-mail válido (senão **mantém o valor efetivo atual**); o resto até 190
  caracteres; grava `mail.<campo>` (vazio é vazio deliberado, nunca nulo);
  senha: em branco = não mexer, "apagar" = `''`, senão cifrada (`v1:`, NC29);
  audita `mail.config.save` (entidade `settings`, sem id, **sem módulo**,
  detalhes "Configuração de e-mail atualizada (servidor: <host ou "sem
  SMTP">)"); "Configuração de e-mail salva." mais " A senha foi apagada." ou
  " A senha foi guardada cifrada." quando a senha mudou. Ver XA17 (a trava
  contra endereço interno).
- **AD68** "Devolver ao arquivo" (`C/admin_mail.php:93-98`,
  `N/MailConfig.php:243-250`): apaga `mail.<campo>` e `mail.pass` de
  `settings`; audita `mail.config.reset` ("Configuração de e-mail devolvida ao
  arquivo"); "Configuração devolvida ao que está em config/config.php.". No
  app, o "arquivo" é o `webapp.env` (DA5), e os textos dizem isso.

### L. E-mail: teste de entrega e histórico

- **AD69** Aba "Teste de entrega" (`C/admin_mail.php:402-464`): "Enviar para"
  (preenchido com o e-mail de quem está logado; "Use um endereço que você
  consiga abrir agora."); "Caminho" com três opções (`N/MailTester.php:34-38`:
  "Direto pelo servidor SMTP", "Função mail() do PHP", "Pela fila (prova que o
  cron está agendado)"); botão "Enviar teste" (desabilitado sem testes
  restantes) e "N de 12 testes restantes nesta hora"; o quadro "O que o teste
  prova (e o que não prova)" com os limites (`N/MailDiagnostics.php:261-270`)
  e "O assunto e o corpo são fixos, escritos pelo próprio sistema — o
  formulário não envia texto livre para ninguém.".
- **AD70** Disparo (`C/admin_mail.php:132-149`, `N/MailTester.php:46-105`):
  destino limpo e válido, senão `ENDERECO_INVALIDO` "Endereço de destino
  inválido."; caminho desconhecido vira `smtp`; já há 12 testes na última hora
  (somando todos os admins, inclusive os em andamento) → `LIMITE` "Limite de
  12 testes por hora atingido. Tente novamente mais tarde."; grava a linha de
  `mail_tests` **antes** de enviar (`result = 'running'`, `user_id`,
  `user_name` até 150, `to_email`, `path`, `ip`); assunto "Teste de entrega —
  <organização>"; corpo fixo (AD71); caminho `queue` → enfileira como teste
  (`module = 'core'`, `ref_type = 'mail_test'`, `is_test = 1`, NC30) e fecha a
  linha com `ok` e o `queue_id`; caminho `smtp` → envio com transcrição, sem
  cair para `mail()`, envio ligado à força e tempo limite seguro; caminho
  `mail` → força `mail()` (no app, XN7: `SEM_SERVIDOR`); fecha a linha
  (`finished_at`, `result` ok/fail, `error_code` até 40, `error_message` com
  os segredos ocultos até 500, `duration_ms`, `steps` em JSON, `transcript`
  oculta até 60 000, `path`); expurgo oportunista (AD73); audita `mail.test`
  (entidade `mail_tests`, id) com o texto "Teste de e-mail para <endereço> —
  aceito|falhou" (PDA15; XA18); com id, vai ao detalhe no histórico; sem id, o
  erro e volta à aba.
- **AD71** Corpo do teste (`N/MailTester.php:119-148`): HTML fixo com "Teste de
  entrega de e-mail", "Se você está lendo esta mensagem, o envio de e-mail do
  **<organização>** está funcionando.", a tabela "Enviado em", "Caminho",
  "Destinatário", "Solicitado por <nome> (<IP>)" e "Mensagem automática de
  teste, disparada em Administração > E-mail. Não é necessário responder.";
  título na cor primária da marca. Ver XA19 (sem o IP).
- **AD72** Aba "Histórico de testes" (`C/admin_mail.php:628-764`): lista dos
  30 últimos (`ORDER BY id DESC`): "#", "Quando" (dd/mm hh:mm), "Para",
  "Caminho", "Resultado" ("aceito", "em andamento" ou o código), "Tempo" (ms),
  "Quem" e "ver"; vazia, "Nenhum teste ainda."; "Os registros são apagados
  depois de 90 dias.". Detalhe de um teste: "Teste #N" com o selo ("aceito
  pelo servidor", "em andamento" ou "falhou"), "Quando" (dd/mm/aaaa hh:mm:ss ·
  N ms), "Para", "Caminho", "Solicitado por" (nome e IP); caminho fila com o
  estado na fila (e o aviso de pendente); falha com o código, a mensagem e a
  dica (AD74); sucesso com "O servidor de saída aceitou a mensagem. Confira
  agora a caixa de <endereço> — inclusive a pasta de spam."; "Tempo de cada
  etapa" (barras em ms) e "Conversa com o servidor" com a nota "C: o que o
  sistema enviou · S: o que o servidor respondeu. Usuário e senha aparecem
  mascarados.".
- **AD73** Expurgo (`N/MailTester.php:224-237`): a cada teste, linhas
  `running` com mais de 10 min viram `fail` com `INTERROMPIDO` "O teste não
  terminou (tempo de execução esgotado?)."; com chance de 1 em 20, apaga as
  linhas com mais de 90 dias. A limpeza do núcleo apaga com mais de 30 (NC39).
- **AD74** Dicas por código (`N/MailTester.php:240-277`): os 18 textos de
  `explain`, iguais (os de `DESABILITADO`, `SEM_SERVIDOR`, ..., `LIMITE`,
  `INTERROMPIDO`); no app, os textos que mandam a `config/config.php` ou à
  função `mail()` dizem `webapp.env` e "servidor SMTP".

### M. E-mail: fila

- **AD75** Aba "Fila" (`C/admin_mail.php:467-560`): quatro números
  ("Pendentes", "Retidas por configuração", "Com falha", "Enviadas"); com
  retidas, o alerta "**Mensagens retidas.** Elas falharam por um motivo que
  vale para todas (envio desligado, servidor não informado, autenticação
  recusada) e por isso _não_ gastaram tentativas: assim que a configuração for
  corrigida, a próxima execução do cron as envia."; botões "Processar agora"
  (`bi-play`) e "Reenfileirar falhas" (`bi-arrow-repeat`); as 60 últimas
  (`ORDER BY id DESC`): "#", "Quando" (dd/mm hh:mm), "Para" (+ selo "teste"),
  "Assunto" (60 caracteres), "Estado" ("enviada", "falhou", "retida" ou
  "pendente", com "Nx" das tentativas), "Via" (`smtp`, ou "mail()" com o
  título que explica), "Erro" (o código em selo e a mensagem em 160
  caracteres); vazia, "A fila está vazia.". A estatística e as retidas seguem
  o NC32 (com a correção PDN4).
- **AD76** "Processar agora" (`C/admin.php:1684-1689`): POST com CSRF;
  `MailQueue::process(200)` no próprio pedido; "Processado: N enviado(s), N
  falha(s), N reagendado(s)."; volta à aba. Ver XA20.
- **AD77** "Reenfileirar falhas" (`C/admin.php:1691-1696`): POST com CSRF;
  `failed` → `pending`, `attempts = 0`, reserva limpa (NC32, já portado);
  "N e-mail(s) reenfileirado(s).". Reenfileira também as canceladas pela
  restauração (`RESTAURACAO`): o aviso da restauração alerta (AD112).
- **AD78** Endereço antigo `m=admin&a=mailqueue` → aba Fila
  (`C/admin.php:1677-1682`).

### N. E-mail: diagnóstico

- **AD79** Aba "Diagnóstico" (`C/admin_mail.php:563-625`): "Este servidor"
  (AD80), "Fila e rotina automática" (AD81), "Verificações que saem para a
  rede" com "Estas consultas podem demorar alguns segundos e por isso só rodam
  quando você pede." e os botões "Verificar SPF, DKIM e DMARC" e "Testar
  portas de saída" (resultado da última verificação com "Resultado de
  dd/mm/aaaa hh:mm:ss", mostrado uma vez), e "Fora do alcance do sistema" com
  os limites. Cada item com o selo "ok", "atenção", "problema" ou "info".
- **AD80** "Este servidor" (`N/MailDiagnostics.php:24-97`): versão do PHP;
  OpenSSL; `stream_socket_client`; função `mail()`; tempo máximo de execução;
  alinhamento do remetente com o servidor ("Endereço do remetente" não
  configurado → problema; domínios diferentes → "Remetente e servidor em
  domínios diferentes" com o texto; servidor por IP → "Servidor informado por
  IP"; senão "Remetente alinhado ao servidor"), com o domínio base que
  reconhece `com|org|net|gov|edu.br` (`:289-302`); "Remetente de exemplo"
  (`@localhost` ou `exemplo.com`); "Autenticação sem criptografia"; "Chave do
  aplicativo padrão"; "Sem OpenSSL para cifrar a senha". No app, os itens que
  só existem no PHP saem e entram os do Node (XA21).
- **AD81** "Fila e rotina automática" (`N/MailDiagnostics.php:105-138`):
  "Fila" (aviso com pendentes), "Rotina automática (cron)" pela
  `cron.last_run_at` (nunca → aviso; mais de 2 h → aviso; senão ok, com "há
  N min/h/dia(s)"), "Mensagens paradas há mais de um dia" (pendentes com mais
  de 24 h → problema). No app, a rotina é o registro da tarefa `fila-email`
  (XA21).
- **AD82** DNS (`N/MailDiagnostics.php:147-209`): domínio do remetente (sem
  ele → "Configure o endereço \"De\" antes de verificar o DNS."); "Domínio
  verificado"; SPF (ausente → aviso com o texto; mais de um → problema "Mais
  de um SPF"; senão o registro); DMARC em `_dmarc.<domínio>` (ausente →
  aviso); DKIM só com `mail.dkim_selector` (sem → info "Não verificável daqui:
  ..."; com → encontrado em 120 caracteres + "…" ou aviso); MX (até 3,
  "alvo (prioridade)", ou "Sem MX"). Só sob clique (POST com CSRF), resultado
  guardado na sessão até a próxima tela.
- **AD83** Portas (`N/MailDiagnostics.php:217-258`): só do servidor
  configurado; sem servidor → "Informe o servidor SMTP para testar as
  portas."; nome que não resolve → "Nome do servidor não resolvido"; para 25,
  465, 587 e 2525, conexão TCP com 4 s: "Porta N aberta" (ms) ou "Porta N
  bloqueada" (erro, ms); no fim o item "Como ler".

### O. E-mail: recebimento

- **AD84** Aba "Recebimento" (`C/admin_mail.php:1113-1310`): o texto de
  abertura; sem a extensão `imap` do PHP, a nota (sai no app); o resultado do
  último teste (uma vez): "Não foi possível ler a caixa" (código — mensagem e
  a dica), "Caixa acessada com sucesso", "Ciclo completo: a mensagem enviada
  chegou" ou "A caixa abriu, mas a mensagem ainda não apareceu" (com o
  código procurado e "Repita o teste em instantes."), com o tempo em ms e "N
  mensagem(ns) na caixa."; "Últimas mensagens da caixa" (De, Assunto, Data;
  a encontrada destacada); "Conversa com o servidor" recolhível. Ver XA22.
- **AD85** Formulário "Servidor de recebimento" (`C/admin_mail.php:1199-1275`):
  "Protocolo" (IMAP/POP3, "IMAP mantém as mensagens no servidor; prefira-o."),
  "Servidor", "Segurança" ("SSL/TLS direto", "STARTTLS", "Sem criptografia"),
  "Porta" ("993/143 IMAP · 995/110 POP3"), "Tempo limite (s)" (3..60),
  "Usuário", "Senha" (marcador conforme haja senha; "Guardada cifrada, como a
  do SMTP. ..."), "Caixa (IMAP)" (marcador INBOX), "Verificar o certificado do
  servidor"; botões "Salvar" e, com senha, "Esquecer a senha" (confirmação).
- **AD86** Gravação (`C/admin_mail.php:1033-1056`, `N/MailInbox.php:73-126`):
  "Esquecer a senha" apaga `mail.inbox.password` ("Senha da caixa
  removida."); senão normaliza e grava `mail.inbox.<campo>`: `enabled` e
  `verify_peer` "1"/"0" (o formulário não tem `enabled`: grava sempre "0",
  PDA17), `protocol` `imap|pop3`, `security` `ssl|starttls|none` (senão
  `ssl`), `port` vazio ou 1..65535, `timeout` 3..60 (padrão 12), `host` só
  `[A-Za-z0-9.\-:\[\]]`, `mailbox` sem CR/LF até 100 (vazio → INBOX), o resto
  sem CR/LF até 200; senha preenchida → cifrada; audita `mail.inbox.save`
  (módulo `admin`); "Configuração de recebimento salva.". Porta vazia = padrão
  do protocolo e da segurança (`:65-71`).
- **AD87** Trava contra endereço interno (a do Meu espaço,
  `modules/meu/lib.php:409-461`): o host tem de resolver **só** para
  endereços públicos (recusa privado, loopback, link-local e reservado; um
  único IP interno reprova; nome que não resolve reprova). A tela do admin no
  PHP **não** tem a trava (plano §3.5, N4). No app, vale no SMTP e no IMAP,
  ao gravar e a cada conexão, com a exceção declarada no servidor (XA17).
- **AD88** Teste (`C/admin_mail.php:1063-1111`, `N/MailInbox.php:140-188`):
  POST com CSRF; usa os valores salvos (o formulário só manda "ciclo" e
  "para"); "Ciclo completo (enviar e procurar)" (marcado por padrão): envia a
  "para" (padrão o usuário da caixa) o assunto "Teste de recebimento
  PORTAL-<6 hex maiúsculos>" e o corpo fixo, sem transcrição; falha no envio →
  resultado `ENVIO` com a dica "O envio falhou antes da procura; resolva na
  aba \"Teste de entrega\"."; senão espera 3 s; abre a caixa: sem servidor →
  `SEM_SERVIDOR` "Informe o servidor de recebimento (IMAP ou POP3)."; sem
  usuário → `AUTENTICACAO` "Informe o usuário da caixa."; orçamento total de
  3× o tempo limite; DNS antes ("Servidor não encontrado: <host>"); conexão
  (`CONEXAO`/`TEMPO_ESGOTADO`); IMAP: saudação `* OK`, STARTTLS se pedido,
  `LOGIN` (recusa → `AUTENTICACAO`), `SELECT` (recusa → `CAIXA`), `EXISTS`,
  `FETCH` dos cabeçalhos De/Assunto/Data das até 10 últimas, `LOGOUT`; POP3:
  `+OK`, STLS, `USER`/`PASS`, `STAT`, `TOP n 0` das 10 últimas, `QUIT`;
  procura o código no assunto; transcrição de até 120 linhas sem a senha;
  audita `mail.inbox.test` com `{"ok":..,"code":..,"ciclo":..}` (módulo
  `admin`). O envio do ciclo **não** conta no limite de 12 por hora (PDA16).
- **AD89** Dicas do recebimento (`N/MailInbox.php:463-477`): os nove textos de
  `explain`, iguais.

### P. E-mail: layout (casca)

- **AD90** Aba "Layout" (`C/admin_mail.php:852-1026`): o texto de abertura;
  cartão "Cabeçalho" ("Aplicar este layout aos e-mails" + "Desligado, cada
  mensagem sai como o módulo a escreveu (comportamento antigo).", "Cor do
  cabeçalho" + "Padrão: a cor da marca.", "Texto do cabeçalho" com o selo de
  contraste, "Mostrar o logotipo", "Mostrar o nome da organização"); cartão
  "Corpo" ("Fundo da página", "Fundo do cartão", "Cor do texto" e "Cor dos
  links" com selo de contraste, "Largura (px)" 320..900 passo 10, "Cantos
  (px)" 0..24, "Fonte" com as oito pilhas e "Só fontes que existem nos
  clientes de e-mail — fonte da web não carrega no Outlook."); cartão
  "Rodapé" ("Assinatura" até 120 + "Vazio usa o nome da organização.",
  "Aviso" até 500, "Texto adicional (HTML simples)" até 500); botões "Salvar
  layout", "Restaurar padrão" (confirmação) e "Enviar um teste"; a
  pré-visualização ao lado (AD92).
- **AD91** Gravação (`C/admin_mail.php:771-816`): "Restaurar padrão" apaga
  `mail.layout.*` (audita `mail.layout.reset`, "Layout dos e-mails
  restaurado ao padrão."); senão normaliza (NC28, já portado) e grava; audita
  `mail.layout.save` (módulo `admin`); confere o contraste de "Texto do
  cabeçalho" × cabeçalho, "Texto do corpo" × cartão e "Links" × cartão
  (`Tokens::contrastReport`); tudo ok → "Layout dos e-mails salvo. Vale para
  os próximos envios, inclusive os que já estão na fila."; senão "Layout
  salvo, mas com baixo contraste em: <rótulo> (<texto>), .... A WCAG pede
  4,5:1 para texto normal — quem abrir o e-mail pode não conseguir ler.".
- **AD92** Pré-visualização (`C/admin_mail.php:819-850`): GET (valores salvos)
  ou POST com CSRF (valores do formulário, normalizados como na gravação);
  `MailTemplate::wrap` do assunto "Exemplo de mensagem do portal", do corpo de
  exemplo, da prévia "Assim aparece a prévia na caixa de entrada." e do botão
  "Abrir o portal"; `Content-Security-Policy: sandbox allow-same-origin`.
  Ver XA23.

### Q. Atualizações de banco

- **AD93** Tela "Atualizações de banco de dados" (`C/admin.php:1443-1494`):
  título com `bi-database-up`; botão "Checkup do sistema"
  (`bi-heart-pulse`); com pendentes, "Aplicar pendentes (N)" (confirmação
  "Aplicar N atualização(ões) pendente(s) no banco de dados agora?"); o texto
  sobre `sql/migrations/`, a idempotência, o backup antes e a alternativa
  `php scripts/migrate.php`; os resultados da última aplicação (uma vez, da
  sessão): "<arquivo>: aplicada|FALHOU (N comandos, N já existiam)" e cada
  erro em fonte monoespaçada; a tabela "Arquivo", "Status" ("aplicada" verde
  ou "pendente" amarelo), "Aplicada em" (dd/mm/aaaa hh:mm ou "—"); sem
  arquivos, "Nenhum arquivo de migração.". Ver XA24.
- **AD94** Arquivos (`N/Migrations.php:46-85`): `sql/migrations/*.sql` em
  ordem natural (`natsort`); pasta ausente ≠ pasta vazia (`temSql`): o
  checkup recusa afirmar qualquer coisa sem a pasta. No app, o `strnatcmp` do
  PHP portado byte a byte (`Administracao.ordemNatural`) e os nomes que
  começam com ponto fora, como no `glob` (fid1-01, §17).
- **AD95** `schema_migrations` (`N/Migrations.php:56-65,88-93`): `filename`
  (chave), `applied_at` (padrão agora), `notes`; criada se não existe. No app,
  só o comando cria (XA24).
- **AD96** Aplicar um arquivo (`N/Migrations.php:134-175`): divide em
  comandos (AD97); executa um a um; erro com código tolerado (1050, 1060,
  1061, 1062, 1068, 1091, 1826, 1022, e 1005 com "121" na mensagem) → conta
  como pulado ("<90 primeiros caracteres do comando, espaços juntados> …
  (<código>)"); outro erro → para, registra "<trecho> … → <mensagem>" e
  **não** marca o arquivo; tudo certo → `INSERT INTO schema_migrations
(filename, notes) VALUES (?, '<N> statements; <N> pulados') ON DUPLICATE KEY
UPDATE applied_at = NOW(), notes = VALUES(notes)`. Aplicar todas
  (`:178-189`) para no primeiro arquivo com falha.
- **AD97** `split` (`N/Migrations.php:210-279`): respeita aspas simples, duplas
  e crases (com `\` escapando dentro de aspas, não de crases); tira
  comentários `--` (sem exigir espaço depois), `#` e `/* */` (inclusive os
  `/*! */` condicionais); separa em `;`; apara e descarta vazios. O split do
  Node tem de ser igual, conferido por diferencial (AD-teste em §7.1).
- **AD98** Gravação da aplicação pela tela (`C/admin.php:1665-1673`): POST com
  CSRF; audita `migrations.apply` (entidade `schema_migrations`, sem id,
  módulo `admin`, detalhes `{"files":[...],"failed":N}`); "Uma atualização
  falhou — veja os detalhes abaixo." ou "N atualização(ões) aplicada(s).".
- **AD99** Marcar todas como aplicadas (`N/Migrations.php:192-203`,
  `scripts/migrate.php --mark-all`): `INSERT ... ON DUPLICATE KEY UPDATE
applied_at = applied_at` com a nota "instalação"; usado pelo instalador e
  pelo `banco-local.php` ("instalação local").
- **AD100** Aviso no topo (`N/Layout.php:110`, `core/views/layout.php:215-224`):
  só para o admin global, com pendentes (resultado guardado 5 min na sessão,
  `N/Migrations.php:106-123`; erro conta como "sem pendentes"): "**Atualizações
  de banco pendentes.** Há alterações de estrutura desta versão do sistema que
  ainda não foram aplicadas — algumas funções podem falhar até que sejam
  executadas." e o botão "Aplicar agora" (leva à tela).
- **AD101** Linha de comando (`scripts/migrate.php`): lista "[x]/[ ] arquivo
  (data)"; `--status` só lista; `--mark-all`; sem pendentes "Nada pendente.";
  aplica e imprime "== arquivo: OK|FALHOU (N statements, N pulados por já
  existirem)", os pulados ("~") e os erros ("!"); sai com 1 se algum falhou.
- **AD102** Instalador (`install.php`): cria o banco, aplica `sql/schema.sql` e
  `sql/modules/*.sql`, marca as migrações, cria ou atualiza o admin
  (`is_admin = 1`, `active = 1`, bcrypt 12) e grava o `config.php`
  preservando `app.key` e `cron_secret` de uma instalação anterior e gravando
  `app.base_url` com o endereço real. No app, vira etapa do `provisionar.sh`
  (XA24), nunca rota.

### R. Checkup

- **AD103** Checkup do PHP (`C/admin.php:1571-1663`, `N/HealthCheck.php`):
  título "Checkup de saúde do sistema" (`bi-heart-pulse`); botões
  "Atualizações de banco", "Testar exposição das pastas" e "Verificar de
  novo"; o resumo ("N item(ns) precisam de atenção", "Nada impede o
  funcionamento, mas há N recomendação(ões)" ou "Tudo certo", os selos "N ok",
  "N atenção", "N problema", "N informação" e "verificado em dd/mm/aaaa
  hh:mm"); "Todos os itens são apenas leitura: esta página não altera nada no
  sistema. ..."; seis grupos (`:22-29`: "Banco de dados", "PHP e extensões",
  "Pastas e arquivos", "Segurança", "Rotinas e e-mail", "Backup"), cada item
  com nível, título, detalhe e "O que fazer:". No app, reescrito para o VPS
  (XA25) com estes grupos e itens:

  | Grupo             | Itens (nível conforme a regra)                                                                                                                                                                                                                                                             |
  | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Banco de dados    | servidor (versão, info); migrações pendentes (como `N/HealthCheck.php:91-109`, com a pasta `sql/migrations` da versão publicada); tabelas esperadas (o `schema-confere` das tabelas do Drizzle); motor InnoDB; utf8mb4; tamanho (info); `max_allowed_packet` ≥ 16M; fuso da conexão −03:00 |
  | Node e serviços   | versão do Node e da publicação (`UNIFICAR_VERSAO`, info); Redis responde (erro se não); memória do processo (info); Chromium do PDF (o `/healthz/pdf`, sob clique)                                                                                                                         |
  | Pastas e arquivos | cada pasta de `ReadWritePaths` existe e é gravável pelo Node (`uploads/layouts`, `uploads/documentos` e as que os módulos acrescentarem); espaço livre no disco da raiz de uploads (aviso < 10%, erro < 5%)                                                                                |
  | Segurança         | `APP_URL` em https; `APP_KEY` igual à do PHP (só se houve senha cifrada: "senha ilegível" na configuração de e-mail = erro); `SESSION_SECRET` longo; administradores ativos (0 = erro, > 5 = aviso, como `:734-744`); resultado do último `smoke-test --raiz` (exposição), quando houver   |
  | Rotinas e e-mail  | executor (`cron.executor`); cada tarefa registrada com a última execução, a situação e a idade (mais de 2× a agenda = aviso, recusada/falha = erro); envio de e-mail ligado; fila (pendentes, falhas, paradas há mais de um dia, como `:786-803`); notificações não lidas (info)           |
  | Backup            | último backup (comprovante, DA1): idade (≤ 26 h ok, ≤ 50 h aviso, mais = erro), tamanho, última conferência (`restic check`) e último ensaio de restauração                                                                                                                                |

- **AD104** O checkup nunca altera nada nem mostra mensagem de erro crua do
  banco (só a classe e o código); cada item com "O que fazer" quando não está
  ok.

### S. Backup e restauração (decisão N7)

- **AD105** No PHP: tela "Backup" com abas (lista dos pacotes, agendamento,
  como restaurar), gerar pacote pela tela, baixar, apagar, conferir por
  digest e agendar (`C/admin_backup.php`); retenção diária/semanal/mensal na
  limpeza (NC46); restauração só pela linha de comando
  (`scripts/restore.php`, `N/BackupRestore.php`). **Não é portado** (DA1).
- **AD106** Tela de status no app (`/admin/backup`, admin global): "Último
  backup" (término dd/mm/aaaa hh:mm, idade, id curto do snapshot, tamanho do
  dump e da cópia), "Conferência" (último `restic check`: data e resultado),
  "Ensaio de restauração" (último: data, resultado e duração), o estado dos
  timers como o comprovante os registrou e o texto de como restaurar (AD107,
  AD108). Lê só os arquivos de estado que os scripts do `deploy/vps` gravam
  (§3.4); sem eles, "Nenhum backup registrado neste servidor." com o que
  fazer.
- **AD107** Restauração pela linha de comando (`unificar-restaurar`, root): o
  snapshot escolhido do restic (ou o último), um dump de segurança do banco
  atual antes de tocar em qualquer coisa (recusa seguir se falhar), carga do
  dump, restauração de `uploads/` e `storage/` (opcional, `--sem-arquivos`),
  a **mesma higiene do PHP** (`N/BackupRestore.php:1156-1236`): fila pendente
  cancelada (`status = 'failed'`, `error_code = 'RESTAURACAO'`, `last_error`
  "Cancelada pela restauração do backup <id> em <data>: a fila voltou do
  pacote e reenviaria e-mails já entregues.", reserva limpa) ou apagada ou
  mantida (`--fila-email=cancelar|apagar|manter`, padrão cancelar), `DELETE
FROM password_resets`, `DELETE FROM login_attempts`, época de sessão
  avançada (`security.session_epoch` = `max(agora, atual + 1)`), e mais a
  limpeza do Redis (todas as chaves de sessão, `user:*:sessions`, `pre2fa:*`,
  `totp:ultimo:*`, as configurações de 2FA em andamento e os bilhetes do
  canal de denúncias, sob o `REDIS_PREFIX`); para e religa o Node e as
  tarefas em volta; confirmação digitada; saída só com contagens e ids.
- **AD108** Pacotes antigos do PHP (`.tar.gz` do `Core\Backup`): restaurados
  só com o código PHP (`php scripts/restore.php --inspect` e
  `--restore=ID`), numa máquina com o PHP CLI e o repositório; primeiro em
  outro banco (modo de teste, que neutraliza senhas e 2FA); em produção, com
  o Node e as tarefas parados, e depois a limpeza do Redis do AD107. O
  `security.session_epoch` avançado pelo PHP derruba as sessões do Node (já
  respeitado, `nucleo/sessao.ts`).
- **AD109** A época de restauração (`N/Session.php:47-69`): sessão nascida
  antes da época morre com "O sistema foi restaurado de um backup; entre de
  novo." — já portado.
- **AD110** A limpeza diária do núcleo continua exigindo o comprovante do
  backup do dia (NC48, §4.2 do núcleo); o comprovante passa a ser o do backup
  oficial (o mesmo `backup.sh`), sem mudar a regra.
- **AD111** Retenção: a do restic (7 diários, 4 semanais, 12 mensais,
  `deploy/vps/backup.sh`); a nota de retenção da tela de Configurações sai.
- **AD112** Depois de uma restauração, "Reenfileirar falhas" devolveria à
  fila as canceladas pela restauração (`RESTAURACAO`): a tela da fila mostra
  o aviso quando houver canceladas por restauração (contagem por código).

### T. Contas de administrador sem o PHP (decisão §10 item 7)

- **AD113** No app em produção, a visão `unificar_webapp_contas` continua sem
  administradores (filtro `is_admin = 0` e `WITH CASCADED CHECK OPTION`
  intocados; DA2): toda gravação de credencial, 2FA, dados, ativação ou papel
  numa conta de administrador é recusada pelo app com a mensagem que manda ao
  comando do servidor (AD114), e o banco garante.
- **AD114** Comando `unificar-contas` (root no servidor, com uma conta do
  MariaDB fora do alcance do Node): `listar-admins`, `senha <usuario>` (lê a
  senha do terminal duas vezes, nunca de argumento; regra de 8 bytes; grava
  `password_changed_at` e derruba as sessões no Redis), `2fa-desligar
<usuario>`, `2fa-ligar <usuario>` (mostra a chave e a URI `otpauth`, confere
  um código), `promover <usuario>`, `rebaixar <usuario>` (recusa o último
  administrador ativo), `ativar` e `desativar <usuario>` (recusa o último),
  `dados <usuario> --nome --telefone --email --usuario` (mesmas validações da
  tela). Cada ação audita com `user_id` nulo, IP vazio, módulo `admin` e
  `"origem":"linha_de_comando"` nos detalhes (só nomes de campo); a saída só
  traz ids e contagens.
- **AD115** Promoção e rebaixamento pela tela: em produção, a chave
  "Administrador global" aparece desabilitada com o aviso; nos testes e no
  desenvolvimento (sem a visão), a tela grava como o PHP.
- **AD116** A tela de usuários **lista** os administradores (leitura direta de
  `users`) e a ficha de permissões deles é editável (concessões em
  `permission_grants` não passam pela visão), como no PHP (AD36).
- **AD117** Encaixe para a opção que o dono escolher: a gravação de conta passa
  por um único `GravadorDeContas` com três implementações (pela visão, direto
  e privilegiado); a opção (a) do plano (visão com administradores e a troca
  na rota exigindo a senha atual e o 2FA de quem age) é trocar o gravador da
  API e ligar a rota já especificada como `PUT
/admin/usuarios/:id/credenciais-de-admin` (§3.1, desligada por padrão).

### U. Acessos padrão das contas do Moodle (decisão §10 item 8)

- **AD118** No PHP (`N/Auth.php:284-287`, `N/Access.php:42-55`): a conta criada
  pelo login do Moodle recebe, para cada `módulo => nível` de
  `moodle.default_access`, uma linha em `user_module_access` (RBAC antigo, que
  nenhuma tela lê mais); o efeito em micropermissões só aparece quando o
  `scripts/migrate_role_grants.php` converte o nível no preset do manifesto
  (`Perms::setUserGrants` com o preset expandido, só para quem não tem
  concessão no módulo). No app (DA3): na criação da conta pelo Moodle, para
  cada `slug:preset` de `MOODLE_DEFAULT_ACCESS`, grava as concessões
  individuais do preset expandido (`expandir`, só chaves do catálogo) como o
  `setUserGrants` grava, numa transação com a criação da conta, com
  `granted_by` nulo; preset ou módulo desconhecido é recusado na partida da
  API (configuração inválida). Nenhuma notificação, nenhum e-mail.

### V. Catálogo de permissões no TypeScript (§6 item 20)

- **AD119** Hoje o catálogo (recursos, ações, rótulos, presets, `'todos'`) nasce
  no `module.php` e é gerado para o TypeScript (`gerar-permkeys.mjs`,
  `catalogo.gerado.ts`, `verificar:permkeys`); as abas dos painéis (`admin`)
  não são exportadas. No fim desta etapa, a fonte passa a ser o TypeScript:
  `catalogo.gerado.ts` vira `catalogo.ts` escrito à mão (mesmo conteúdo, sem o
  aviso de gerado), mais as abas dos painéis de cada módulo; o gerador vira o
  **conferidor** (`pnpm conferir:catalogo`: o TypeScript tem de ser igual ao
  que os `module.php` exportam, enquanto o PHP existir) e, na etapa 11, o
  conferidor é congelado num gabarito (plano §7.4). Ver XA28 e §12 (ordem
  com as outras frentes).

### W. Endereços antigos

- **AD120** Padrões do núcleo que esta etapa acrescenta ao tradutor
  (`nucleo/tradutor.ts`), todos relativos ao próprio domínio (NC64):

  | `index.php?...`                                                                                                                                                                                                                                                                                                                                                                             | Destino                                                                                  |
  | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
  | `m=auth&a=login`, `m=auth&a=two_factor`                                                                                                                                                                                                                                                                                                                                                     | `{BASE}/entrar`                                                                          |
  | `m=auth&a=forgot`                                                                                                                                                                                                                                                                                                                                                                           | `{BASE}/esqueci-senha`                                                                   |
  | `m=auth&a=reset&token=T` (T só hexadecimal, 64)                                                                                                                                                                                                                                                                                                                                             | `{BASE}/redefinir-senha#token=T` (o token só no fragmento, XA2)                          |
  | `m=auth&a=profile`                                                                                                                                                                                                                                                                                                                                                                          | `{BASE}/perfil`                                                                          |
  | `m=auth&a=security[&force=1]`                                                                                                                                                                                                                                                                                                                                                               | `{BASE}/perfil/seguranca`                                                                |
  | `m=auth&a=portal`, `m=auth` sem ação, `m=auth&a=logout` (sair é POST no app: não sai)                                                                                                                                                                                                                                                                                                       | `{BASE}/` (`exato` falso no logout)                                                      |
  | `m=admin` sem ação ou `a=index`                                                                                                                                                                                                                                                                                                                                                             | `{BASE}/admin`                                                                           |
  | `m=admin&a=users[&q=Q]`                                                                                                                                                                                                                                                                                                                                                                     | `{BASE}/admin/usuarios[?busca=Q]`                                                        |
  | `m=admin&a=user_form` / `&id=N`                                                                                                                                                                                                                                                                                                                                                             | `{BASE}/admin/usuarios/novo` / `{BASE}/admin/usuarios/N`                                 |
  | `m=admin&a=user_perms&id=N`                                                                                                                                                                                                                                                                                                                                                                 | `{BASE}/admin/usuarios/N/permissoes`                                                     |
  | `m=admin&a=groups` / `group_form` / `group_form&id=N`                                                                                                                                                                                                                                                                                                                                       | `{BASE}/admin/grupos`, `/novo`, `/N`                                                     |
  | `m=admin&a=modules`                                                                                                                                                                                                                                                                                                                                                                         | `{BASE}/admin/modulos`                                                                   |
  | `m=admin&a=settings`                                                                                                                                                                                                                                                                                                                                                                        | `{BASE}/admin/configuracoes`                                                             |
  | `m=admin&a=migrations`                                                                                                                                                                                                                                                                                                                                                                      | `{BASE}/admin/atualizacoes`                                                              |
  | `m=admin&a=health`                                                                                                                                                                                                                                                                                                                                                                          | `{BASE}/admin/checkup`                                                                   |
  | `m=admin&a=backup[&tab=...]`                                                                                                                                                                                                                                                                                                                                                                | `{BASE}/admin/backup` (`exato` falso com aba)                                            |
  | `m=admin&a=mail[&tab=config\|layout\|test\|inbox\|queue\|diag\|log][&id=N]`, `m=admin&a=mailqueue`                                                                                                                                                                                                                                                                                          | `{BASE}/admin/email[/layout\|/teste\|/recebimento\|/fila\|/diagnostico\|/historico[/N]]` |
  | `m=admin&a=module&slug=S[&tab=T]`                                                                                                                                                                                                                                                                                                                                                           | o mapa do módulo S (`enderecosAntigos`), senão sem destino                               |
  | as ações só de POST (`do_login`, `forgot_send`, `reset_save`, `profile_save`, `password_save`, `twofa_*`, `user_save`, `user_delete`, `user_perms_save`, `group_save`, `group_delete`, `cleanup_*`, `migrations_apply`, `mailqueue_process`, `mailqueue_retry`, `mail_*` de gravação, `backup_*` de gravação), `appearance*`, `theme_*`, `surfaces`, `assistente*`, `manifest`, `brand_css` | sem destino (etapa 4 e 8 acrescentam as suas)                                            |

### X. Rotinas, notificações e cadência

- **AD121** Esta etapa não tem rotina própria no PHP nem cria notificação
  (nenhuma chamada a `Notifications::send` em `C/auth.php`, `C/admin.php`,
  `C/admin_mail.php` e `N/Auth.php`; as de `C/auth.php:342-398` são o sino,
  já portado). O que as telas mostram vem das rotinas do núcleo e do
  servidor, com estas cadências: a fila de e-mail a cada 5 minutos
  (`deploy/vps/systemd/unificar-tarefa@fila-email.timer`; no PHP, o
  `cron.php` de hora em hora, `unificar-cron.timer` às :05, até 300 por
  rodada); a limpeza todo dia às 04:20 (`unificar-tarefa@limpeza.timer`:
  `password_resets` com 7 dias, `mail_tests` com 30, NC39); o backup todo dia
  às 02:40 (`unificar-backup.timer`) e a conferência do restic aos domingos
  às 04:20 (`unificar-restic-check.timer`); o ensaio de restauração é manual
  (`restaurar-ensaio.sh`). Dentro das telas: o expurgo oportunista dos testes
  de entrega (1 em 20, AD73) e o aviso de migração pendente guardado por 5
  minutos (AD100). Nada disso muda nesta etapa; a tela de status do backup
  (AD106) e o checkup (AD103) só leem o que elas deixam.

---

## 3. Superfície nova

### 3.1 API — `{BASE_PATH}/api/...`

**Contexto público** (sem sessão; checagem de origem; só JSON; limite por IP
do contexto e os limites próprios de XA1):

| Método | Caminho                 | Contrato                                       | PHP             |
| ------ | ----------------------- | ---------------------------------------------- | --------------- |
| POST   | `/auth/recuperar-senha` | `PedidoRecuperacao` → `RespostaRecuperacao`    | `a=forgot_send` |
| POST   | `/auth/redefinir-senha` | `RedefinicaoSenha` → `OkResposta` \| `ErroApi` | `a=reset_save`  |

**Contexto autenticado** (sessão → troca de senha → 401 → CSRF → permissão).
As rotas da conta usam `QUALQUER_USUARIO`; as da Administração do núcleo,
`ADMIN_GLOBAL` (403 com "Acesso restrito aos administradores da
plataforma."). Nenhuma é de módulo. Contratos no namespace `Administracao`
(§9).

| Método | Caminho                                         | `config.perm`      | Contrato                                                    | PHP                                |
| ------ | ----------------------------------------------- | ------------------ | ----------------------------------------------------------- | ---------------------------------- |
| GET    | `/conta/perfil`                                 | `QUALQUER_USUARIO` | → `Perfil` (dados, meus acessos, grupos)                    | `a=profile`                        |
| PUT    | `/conta/perfil`                                 | `QUALQUER_USUARIO` | `GravacaoPerfil` → `OkResposta`                             | `a=profile_save`                   |
| GET    | `/conta/seguranca`                              | `QUALQUER_USUARIO` | → `EstadoSeguranca` (senha local, origem, estado do 2FA)    | `a=security`                       |
| POST   | `/conta/2fa/configurar`                         | `QUALQUER_USUARIO` | → `ConfiguracaoDoisFatores` (chave e URI)                   | `a=twofa_setup`                    |
| POST   | `/conta/2fa/ativar`                             | `QUALQUER_USUARIO` | `CodigoDoisFatores` → `OkResposta`                          | `a=twofa_activate`                 |
| POST   | `/conta/2fa/desativar`                          | `QUALQUER_USUARIO` | `CodigoDoisFatores` → `OkResposta`                          | `a=twofa_disable`                  |
| GET    | `/admin/visao-geral`                            | `ADMIN_GLOBAL`     | → `VisaoGeral` (os quatro números e a fila)                 | `a=index`                          |
| GET    | `/admin/usuarios?busca=&ativos=&pagina=`        | `ADMIN_GLOBAL`     | `FiltroUsuarios` → `PaginaUsuarios`                         | `a=users`                          |
| GET    | `/admin/usuarios/:id`                           | `ADMIN_GLOBAL`     | → `FormularioUsuario`                                       | `a=user_form&id`                   |
| POST   | `/admin/usuarios`                               | `ADMIN_GLOBAL`     | `NovoUsuario` → `UsuarioGravado`                            | `a=user_save` (sem id)             |
| PUT    | `/admin/usuarios/:id`                           | `ADMIN_GLOBAL`     | `EdicaoUsuario` → `UsuarioGravado`                          | `a=user_save` (com id)             |
| POST   | `/admin/usuarios/:id/desativar`                 | `ADMIN_GLOBAL`     | → `OkResposta`                                              | `a=user_delete`                    |
| GET    | `/admin/usuarios/:id/permissoes`                | `ADMIN_GLOBAL`     | → `FichaPermissoes`                                         | `a=user_perms`                     |
| PUT    | `/admin/usuarios/:id/permissoes`                | `ADMIN_GLOBAL`     | `GravacaoFicha` → `ResultadoFicha`                          | `a=user_perms_save`                |
| PUT    | `/admin/usuarios/:id/credenciais-de-admin`      | `ADMIN_GLOBAL`     | (encaixe da opção (a), AD117; **desligada** por padrão)     | —                                  |
| GET    | `/admin/grupos`                                 | `ADMIN_GLOBAL`     | → `ListaGrupos`                                             | `a=groups`                         |
| GET    | `/admin/grupos/:id`                             | `ADMIN_GLOBAL`     | → `FormularioGrupo`                                         | `a=group_form`                     |
| POST   | `/admin/grupos`                                 | `ADMIN_GLOBAL`     | `GravacaoGrupo` → `ResultadoGrupo`                          | `a=group_save` (sem id)            |
| PUT    | `/admin/grupos/:id`                             | `ADMIN_GLOBAL`     | `GravacaoGrupo` → `ResultadoGrupo`                          | `a=group_save` (com id)            |
| DELETE | `/admin/grupos/:id`                             | `ADMIN_GLOBAL`     | → `OkResposta`                                              | `a=group_delete`                   |
| GET    | `/admin/modulos`                                | `ADMIN_GLOBAL`     | → `ListaModulosAdmin`                                       | `a=modules` (GET)                  |
| PUT    | `/admin/modulos`                                | `ADMIN_GLOBAL`     | `GravacaoModulos` → `OkResposta`                            | `a=modules` (POST)                 |
| GET    | `/admin/configuracoes`                          | `ADMIN_GLOBAL`     | → `Configuracoes`                                           | `a=settings`                       |
| PUT    | `/admin/configuracoes/geral`                    | `ADMIN_GLOBAL`     | `GravacaoGeral` → `OkResposta`                              | `a=settings` (POST)                |
| PUT    | `/admin/configuracoes/limpeza`                  | `ADMIN_GLOBAL`     | `GravacaoLimpeza` → `OkResposta`                            | `a=cleanup_save`                   |
| GET    | `/admin/limpeza/simulacao`                      | `ADMIN_GLOBAL`     | → `Nucleo.ResultadoLimpeza`                                 | `a=cleanup_run` (GET)              |
| POST   | `/admin/limpeza/executar`                       | `ADMIN_GLOBAL`     | → `Nucleo.ResultadoLimpeza` (409 com a trava ou sem backup) | `a=cleanup_run` (POST)             |
| GET    | `/admin/email/configuracao`                     | `ADMIN_GLOBAL`     | → `ConfiguracaoEmailTela`                                   | `a=mail&tab=config`                |
| PUT    | `/admin/email/configuracao`                     | `ADMIN_GLOBAL`     | `GravacaoEmail` → `ResultadoGravacaoEmail`                  | `a=mail_save`                      |
| POST   | `/admin/email/configuracao/devolver-ao-arquivo` | `ADMIN_GLOBAL`     | → `OkResposta`                                              | `a=mail_save&op=reset`             |
| GET    | `/admin/email/teste`                            | `ADMIN_GLOBAL`     | → `EstadoTesteEntrega` (restantes, sugestão)                | `a=mail&tab=test`                  |
| POST   | `/admin/email/teste`                            | `ADMIN_GLOBAL`     | `PedidoTesteEntrega` → `ResultadoTesteEntrega`              | `a=mail_test`                      |
| GET    | `/admin/email/testes`                           | `ADMIN_GLOBAL`     | → `HistoricoTestes`                                         | `a=mail&tab=log`                   |
| GET    | `/admin/email/testes/:id`                       | `ADMIN_GLOBAL`     | → `DetalheTeste`                                            | `a=mail&tab=log&id`                |
| GET    | `/admin/email/fila`                             | `ADMIN_GLOBAL`     | → `TelaFila`                                                | `a=mail&tab=queue`                 |
| POST   | `/admin/email/fila/processar`                   | `ADMIN_GLOBAL`     | → `Nucleo.ResultadoProcessamento` (409 com a trava)         | `a=mailqueue_process`              |
| POST   | `/admin/email/fila/reenfileirar`                | `ADMIN_GLOBAL`     | → `{ reenfileiradas }`                                      | `a=mailqueue_retry`                |
| GET    | `/admin/email/diagnostico`                      | `ADMIN_GLOBAL`     | → `Diagnostico` (servidor, fila e limites)                  | `a=mail&tab=diag`                  |
| POST   | `/admin/email/diagnostico/:verificacao`         | `ADMIN_GLOBAL`     | `dns`\|`portas` → `ItensDiagnostico`                        | `a=mail_probe`                     |
| GET    | `/admin/email/recebimento`                      | `ADMIN_GLOBAL`     | → `ConfiguracaoCaixaTela`                                   | `a=mail&tab=inbox`                 |
| PUT    | `/admin/email/recebimento`                      | `ADMIN_GLOBAL`     | `GravacaoCaixa` → `OkResposta`                              | `a=mail_inbox_save`                |
| POST   | `/admin/email/recebimento/esquecer-senha`       | `ADMIN_GLOBAL`     | → `OkResposta`                                              | `a=mail_inbox_save&esquecer_senha` |
| POST   | `/admin/email/recebimento/teste`                | `ADMIN_GLOBAL`     | `PedidoTesteCaixa` → `ResultadoTesteCaixa`                  | `a=mail_inbox_test`                |
| GET    | `/admin/email/layout`                           | `ADMIN_GLOBAL`     | → `LayoutEmailTela`                                         | `a=mail&tab=layout`                |
| PUT    | `/admin/email/layout`                           | `ADMIN_GLOBAL`     | `GravacaoLayoutEmail` → `ResultadoLayoutEmail`              | `a=mail_layout_save`               |
| POST   | `/admin/email/layout/restaurar`                 | `ADMIN_GLOBAL`     | → `OkResposta`                                              | `a=mail_layout_save&restaurar`     |
| POST   | `/admin/email/layout/previa`                    | `ADMIN_GLOBAL`     | `GravacaoLayoutEmail` → `text/html` (XA23)                  | `a=mail_layout_preview`            |
| GET    | `/admin/migracoes`                              | `ADMIN_GLOBAL`     | → `EstadoMigracoes`                                         | `a=migrations`                     |
| GET    | `/admin/checkup`                                | `ADMIN_GLOBAL`     | → `Checkup`                                                 | `a=health`                         |
| GET    | `/admin/backup`                                 | `ADMIN_GLOBAL`     | → `StatusBackup`                                            | `a=backup` (decisão N7)            |

O `/auth/me` (já existe) ganha dois campos: `paineis` (os painéis de módulo
que a pessoa alcança, com as abas, para o menu e os cartões; AD54, AD55) e
`migracoesPendentes` (só para o admin global; AD100).

Erros: `ErroApi` (400 `validacao` com a mensagem do PHP; 404 `nao_encontrado`
para usuário, grupo ou teste inexistente; 403 `permissao`; 403 `administrador`
para gravação em conta de administrador em produção, AD113; 409 `ocupado` com
a trava ou `sem_backup` na limpeza; 429 `bloqueado` nos limites).

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                        | Tela                                                                                         | Exige (pelo `/me`) |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------ |
| `/esqueci-senha`                            | "Recuperar senha" (AD2), fora do shell                                                       | nada               |
| `/redefinir-senha` (token no fragmento `#`) | "Redefinir senha" (AD5), fora do shell                                                       | nada               |
| `/perfil`                                   | "Meu perfil" e "Meus acessos" (AD8–AD10)                                                     | sessão             |
| `/perfil/seguranca`                         | "Senha e verificação em duas etapas" (AD11–AD20)                                             | sessão             |
| `/admin` (já existe)                        | Visão geral, agora com os números e o alerta da fila (AD51–AD54)                             | Administração      |
| `/admin/usuarios`, `/novo`, `/:id`          | lista paginada e formulário (AD28–AD35)                                                      | admin global       |
| `/admin/usuarios/:id/permissoes`            | ficha (AD36–AD43)                                                                            | admin global       |
| `/admin/grupos`, `/novo`, `/:id`            | grupos (AD44–AD47)                                                                           | admin global       |
| `/admin/modulos`                            | módulos (AD48–AD50)                                                                          | admin global       |
| `/admin/configuracoes`                      | configurações e limpeza (AD57–AD63)                                                          | admin global       |
| `/admin/email` e as abas                    | `/layout`, `/teste`, `/recebimento`, `/fila`, `/diagnostico`, `/historico[/:id]` (AD65–AD92) | admin global       |
| `/admin/atualizacoes`                       | atualizações de banco, só leitura (AD93; XA24)                                               | admin global       |
| `/admin/checkup`                            | checkup (AD103, AD104)                                                                       | admin global       |
| `/admin/backup`                             | status do backup (AD106)                                                                     | admin global       |
| `/admin/<slug>/<aba>`                       | moldura dos painéis de módulo (AD55); Documentos já existe                                   | aba do painel      |

O que a SPA precisa e o PHP tem de graça: o segredo do 2FA em configuração
some se a pessoa recarregar a página ou abrir outra aba (fica no Redis
amarrado à sessão, XA8, e a tela pede de novo); a ficha e o grupo gravam o
diff do que **aquela** tela mostrou, então duas abas abertas não se apagam
(XA12); cancelar a navegação no meio de uma gravação não deixa estado pela
metade (transação, XA13); outra pessoa entrando no mesmo navegador limpa as
consultas (já é feito no logout); o resultado de um teste de e-mail ou de
recebimento é devolvido na resposta, não guardado na sessão (o PHP guardava
para a tela seguinte).

### 3.3 Serviços internos

`apps/api/src/nucleo/` e `apps/api/src/admin/` (novo):

- **`nucleo/recuperacao.ts`** — pedido (AD3, XA1–XA3) e redefinição (AD6, XA4);
  limites no Redis (`recuperar:ip:<sha256 do IP>`, `recuperar:conta:<id>`);
  e-mail pela fila (`enfileirar`, módulo nulo, `ref_type =
'password_reset'`, `ref_id` = id do pedido).
- **`nucleo/doisFatores.ts`** — segredo em configuração no Redis
  (`2fa:configurando:<hash da sessão>`, 10 min), URI (AD17), ativar e
  desativar com o limite `conf2fa:<id>` em `login_attempts` e o anti-replay
  (`AntiReplayTotp`) — XA8.
- **`nucleo/contas.ts`** (amplia o existente) — o `GravadorDeContas` (AD117):
  `pelaVisao` (produção, sem administradores), `direto` (testes e
  desenvolvimento) e `privilegiado` (só o comando, AD114).
- **`admin/usuarios.ts`**, **`admin/fichaPermissoes.ts`** (o diff de AD39 e o
  `setUserGrants` de AD40 numa transação; as regras puras em
  `@unificar/shared`), **`admin/grupos.ts`**, **`admin/modulos.ts`**,
  **`admin/configuracoes.ts`**, **`admin/visaoGeral.ts`**.
- **`admin/email/`** — `configuracao.ts` (AD66–AD68), `testeEntrega.ts`
  (AD69–AD74, limite atômico por
  `GET_LOCK('unificar:email-teste:<md5 do banco, 7>', 5)`; o banco no nome
  desde a junção da etapa 6b, `Nucleo.SQL_NOME_DA_TRAVA`, porte-rh.md §32.9),
  `diagnostico.ts` (AD79–AD83, `node:dns` com tempo limite), `caixa.ts`
  (AD84–AD89: o cliente IMAP/POP3 de diagnóstico, por `node:net`/`node:tls`),
  `layout.ts` (AD90–AD92), `redeSegura.ts` (AD87, XA17: resolve, confere
  cada IP e conecta no IP conferido).
- **`admin/migracoes.ts`** — `dividirSql` (AD97), leitura dos arquivos e de
  `schema_migrations`, aplicação (só usada pelo comando).
- **`admin/checkup.ts`**, **`admin/backup.ts`** (lê os arquivos de estado,
  §3.4).
- **`nucleo/moodle.ts`** (amplia) — acessos padrão (AD118).

### 3.4 Comandos

O build da API passa a gerar, além de `dist/index.js` e `dist/tarefas.js`:

```bash
node dist/migracoes.js --status          # o que está aplicado e pendente (só leitura)
node dist/migracoes.js --aplicar         # aplica as pendentes (precisa da conta de DDL)
node dist/migracoes.js --marcar-todas    # instalação nova (provisionar.sh)
node dist/contas.js <subcomando> ...     # contas de administrador (AD114)
```

- **`migracoes`**: lê `MIGRACOES_DIR` (a pasta `sql/migrations` da versão
  publicada); conecta com a conta de DDL de `/etc/unificar/migracoes.env`
  (root, 0600; nunca a do Node); pega
  `GET_LOCK('unificar:migracoes:<md5 do banco, 7>', 0)` (o banco no nome desde
  a junção da etapa 6b, `Nucleo.SQL_NOME_DA_TRAVA`; ocupada → sai com 0 e o
  aviso); mesma saída do `scripts/migrate.php`
  (AD101) e mesmas notas em `schema_migrations`; audita `migrations.apply`
  como o PHP, com `user_id` nulo e IP vazio; códigos de saída 0, 1 (falhou),
  2 (uso), 3 (recusada: sem a conta de DDL). Instalado como `unificar-migrar`
  pelo `provisionar.sh`, que também o usa na instalação nova (o instalador
  vira etapa do provisionamento, AD102).
- **`contas`**: AD114; conecta com `/etc/unificar/contas.env` (root, 0600); a
  conta do MariaDB só tem `SELECT` e `UPDATE` nas colunas de conta de
  `users` e `INSERT` em `audit_log`; o Redis do `webapp.env` só para derrubar
  as sessões. Instalado como `unificar-contas`.
- **`deploy/vps/restaurar.sh`** (`unificar-restaurar`, root; AD107): não é
  do Node; usa o `restic` e o `mariadb` do servidor, e a higiene é um SQL
  fixo versionado (`deploy/vps/restaurar-higiene.sql`).
- **Estado do backup** (DA1): o `backup.sh`, o `--conferir` e o
  `restaurar-ensaio.sh` passam a gravar, ao lado do comprovante, o arquivo
  `estado.json` (0644, só números, datas e ids):
  `{"backup":{"fim","snapshot","bytesBanco","arquivos","bytesAdicionados"},"conferencia":{"fim","ok"},"ensaio":{"fim","ok","segundos"}}`.
  O comprovante (`ultimo.json`, contrato da limpeza) não muda.

### 3.5 Configuração nova e o mapa do `config.php`

| Variável (`webapp.env`)  | Padrão  | Para quê                                                                              |
| ------------------------ | ------- | ------------------------------------------------------------------------------------- |
| `RECUPERACAO_POR_IP`     | `10`    | pedidos de recuperação por IP em 15 min (XA1)                                         |
| `RECUPERACAO_POR_CONTA`  | `3`     | e-mails de recuperação por conta por hora (XA1)                                       |
| `MOODLE_DEFAULT_ACCESS`  | vazio   | `slug:preset[,slug:preset]` (DA3); o `moodle.default_access` do `config.php`          |
| `MAIL_DKIM_SELECTOR`     | vazio   | o `mail.dkim_selector` (AD82)                                                         |
| `EMAIL_REDES_PERMITIDAS` | vazio   | redes internas aceitas para SMTP e IMAP (CIDR, separadas por vírgula; XA17)           |
| `MIGRACOES_DIR`          | (build) | a pasta `sql/migrations` da versão publicada                                          |
| `BACKUP_ESTADO`          | vazio   | o `estado.json` do backup (AD106); vazio = "Nenhum backup registrado neste servidor." |
| `SMOKE_ESTADO`           | vazio   | o resultado do último `smoke-test --raiz` (AD103)                                     |

Mapa das chaves do `config.php` (N3):

| `config.php`                                                                               | `webapp.env` / onde fica                                                                     |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `app.name`                                                                                 | `APP_NAME`                                                                                   |
| `app.base_url`                                                                             | `APP_URL` (+ `BASE_PATH`)                                                                    |
| `app.timezone`, `db.timezone`                                                              | fixos: −03:00 na conexão (`conexao.ts`) e `TZ` da unit                                       |
| `app.debug`                                                                                | não existe (o Node nunca mostra o erro cru; `LOG_LEVEL`)                                     |
| `app.key`                                                                                  | `APP_KEY` (o valor exato; NC29)                                                              |
| `db.host`, `db.port`, `db.name`, `db.user`, `db.pass`, `db.charset`                        | `DB_HOST`, `DB_PORT`/`DB_SOCKET`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (charset fixo utf8mb4) |
| `moodle.enabled`, `url`, `service`, `admin_token`, `extended_username_chars`, `link_label` | `MOODLE_*` (já existem)                                                                      |
| `moodle.default_access`                                                                    | `MOODLE_DEFAULT_ACCESS` (novo)                                                               |
| `mail.*` e `mail.lock`                                                                     | `MAIL_*` e `MAIL_LOCK` (já existem; DA5)                                                     |
| `mail.fallback_mail`                                                                       | lido e ignorado (XN7)                                                                        |
| `mail.dkim_selector`                                                                       | `MAIL_DKIM_SELECTOR` (novo)                                                                  |
| `security.session_name`                                                                    | fixo (`__Host-unificar_sessao`)                                                              |
| `security.session_lifetime`                                                                | `SESSION_IDLE_SECONDS` (+ `SESSION_MAX_SECONDS`, DA4)                                        |
| `security.login_max_attempts`, `login_lockout_min`                                         | `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_MIN` (`login_window_min` não é lido pelo PHP)           |
| `security.login_max_attempts_ip`, `login_ip_exempt`                                        | `LOGIN_MAX_ATTEMPTS_IP`, `LOGIN_IP_EXEMPT`                                                   |
| `security.trust_proxy`                                                                     | fixo: só o loopback (`trustProxy`)                                                           |
| `paths.storage`                                                                            | `STORAGE_DIR`                                                                                |
| `cron_secret`                                                                              | **sai** (plano §8.5)                                                                         |

### 3.6 Onde mora o código

- `packages/shared/src/administracao/` — contratos, mensagens e regras puras
  (§9).
- `packages/db/src/schema/nucleo.ts` — `schema_migrations` (nova) (§10).
- `apps/api/src/nucleo/` (recuperação, 2FA, contas, Moodle) e
  `apps/api/src/admin/` (o resto); rotas em `apps/api/src/rotas/conta.ts`
  (amplia), `rotas/recuperacao.ts` (público) e `rotas/admin/*.ts`;
  `apps/api/src/migracoes.ts` e `contas.ts` (entradas dos comandos).
- `apps/web/src/paginas/` (`EsqueciSenha.tsx`, `RedefinirSenha.tsx`,
  `Perfil.tsx`, `Seguranca.tsx`) e `apps/web/src/paginas/admin/`.
- `deploy/vps/`: `restaurar.sh`, `restaurar-higiene.sql`, `estado.json` no
  `backup.sh` e no `restaurar-ensaio.sh`, a conta de DDL e a das contas no
  `provisionar.sh`, as visões e os privilégios (§3.7).

### 3.7 Visões e privilégios planejados (para a etapa 11)

Nenhum privilégio entra nesta etapa de especificação. Quando as rotas
existirem (o levantamento definitivo é o único da etapa 11, pelo e2e
inteiro):

- **`unificar_webapp_contas`**: o **filtro** (`is_admin = 0`) e o `CHECK
OPTION` não mudam (DA2); entram na lista de colunas `username`, `phone`,
  `two_factor_secret` e `two_factor_enabled` (as que as telas de contas
  comuns gravam e a visão ainda não tem). Alternativa equivalente, se o dono
  preferir não tocar na visão: uma visão irmã só dessas colunas, com o mesmo
  filtro.
- **`users`** direto: `INSERT` ganha `force_password_change`,
  `password_changed_at` e `phone` (a criação de conta comum; `is_admin` fica
  fora da lista, então o Node não cria administrador).
- **`unificar_webapp_configuracoes`**: entram as chaves que esta etapa grava
  — `org_name`, `default_hospital_id`, `notifications.poll_active`,
  `notifications.poll_idle`, `cleanup.enabled`, `cleanup.%_days`,
  `mail.layout.%`, `mail.inbox.%` e, **só com `MAIL_LOCK=0`**, `mail.enabled`,
  `mail.host`, `mail.port`, `mail.encryption`, `mail.user`, `mail.pass`,
  `mail.from`, `mail.from_name`, `mail.reply_to`, `mail.ehlo`,
  `mail.timeout`, `mail.fallback_mail` (o `provisionar.sh` escreve a visão
  conforme o `MAIL_LOCK`; com a trava, um Node invadido não redireciona o
  SMTP, ver §12). Nunca `security.%`, `cron.executor` nem `brand.%` (etapa 4).
- `user_groups` `SELECT, INSERT, UPDATE, DELETE`; `user_group_members`
  `SELECT, INSERT, DELETE`; `permission_grants` `SELECT, INSERT, DELETE`;
  `modules` `SELECT, INSERT(slug,name,icon,label,custom_icon,sort_order,active,show_in_topbar),
UPDATE(label,custom_icon,sort_order,active,show_in_topbar)`; `mail_tests`
  `SELECT, INSERT, UPDATE, DELETE`; `password_resets` `SELECT(id,user_id,token_hash,expires_at,used_at,created_at),
INSERT(user_id,token_hash,expires_at), UPDATE(used_at), DELETE`;
  `schema_migrations` `SELECT`; `audit_log` como está.
- Contas novas do MariaDB, fora do alcance do Node: a de DDL (comando
  `migracoes`) e a das contas de administrador (comando `contas`), cada uma
  com a senha só num arquivo do root.
- A unit da API ganha saída de rede para o servidor SMTP (o mesmo
  `webapp_smtp_rede` da tarefa `fila-email`) e para o servidor IMAP da tela
  de recebimento: o teste de entrega, o "Processar agora", o diagnóstico de
  portas e o teste de recebimento rodam no processo da API.

Aplicado na publicação (§15), com a lista levantada pelo próprio MariaDB
(§15.3): `modules` e `mail_tests` ficaram diferentes do previsto acima.

---

## 4. Decisões do dono aplicadas por padrão

Cada uma é **padrão a confirmar pelo dono**, com o ponto que muda se a escolha
for outra.

| #   | Decisão (plano §10)                                                    | Padrão desta etapa                                                                                                                                                                                                                                                                                          | Para trocar                                                                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DA1 | Item 5: backup e restauração pela tela                                 | **Não** portar. O backup oficial é o dump do MariaDB + cópia externa (`deploy/vps/backup.sh`); o app tem a tela de status (AD106); a restauração é pela linha de comando com a época de sessão, a limpeza do Redis e a higiene do PHP (AD107); os pacotes antigos do PHP restauram com o código PHP (AD108) | Portar 1:1: as rotas e a tela de backup entram como módulo próprio do núcleo; a tela de status e o comando continuam como estão (são a base do porte 1:1 também)                                                                     |
| DA2 | Item 7: senha de administrador sem o PHP                               | A visão de contas **não** muda de filtro: o Node não grava conta de administrador; contas comuns ficam completas no app; para administradores, o comando `unificar-contas` no servidor (AD114), com uma conta do MariaDB que o Node não tem                                                                 | Opção (a): visão com administradores e a rota `credenciais-de-admin` exigindo senha atual e 2FA (AD117: trocar o gravador e ligar a rota); opção (b): verificador separado                                                           |
| DA3 | Item 8: acessos padrão das contas do Moodle                            | O efeito de hoje expresso em micropermissões: `MOODLE_DEFAULT_ACCESS` (`slug:preset`) vira as concessões individuais do preset na criação da conta (o que o `migrate_role_grants.php` faria com o nível gravado)                                                                                            | Grupo padrão em vez de concessões individuais (uma linha em `user_group_members`): trocar a função `acessosPadraoDoMoodle`                                                                                                           |
| DA4 | Item 9: teto absoluto de sessão de 12 h                                | Mantido (`SESSION_MAX_SECONDS=43200`)                                                                                                                                                                                                                                                                       | Mudar o valor no `webapp.env` (0 não é aceito; um número grande desliga na prática)                                                                                                                                                  |
| DA5 | Item 13: configuração de e-mail                                        | O bloco do arquivo continua (agora no `webapp.env`, `MAIL_*`) e o `MAIL_LOCK` também, como o PHP; a tela grava por cima, salvo com a trava                                                                                                                                                                  | "Só a tela": as variáveis `MAIL_*` ficam vazias e `MAIL_LOCK=0` (nenhum código muda)                                                                                                                                                 |
| DA6 | Item 16: cifra do segredo do 2FA                                       | Não cifrar agora: o segredo novo é gravado em claro, como o PHP lê (ADR 0002)                                                                                                                                                                                                                               | No dia da virada ou logo depois (ADR 0002, revisão de 23/12/2026), só no Node (`nucleo/doisFatores.ts` e `totp.ts`)                                                                                                                  |
| DA7 | Prazos de guarda gravados pelo Node (XA37; revisão da junção, rev3-08) | **Pendente.** Hoje a tela de Limpeza do app grava `cleanup.audit_days` e `cleanup.doc_history_days` como a do PHP, pela visão de configurações; quem tivesse as credenciais SQL do Node também (encurta a auditoria até 90 dias e liga a limpeza do histórico de Documentos, padrão "nunca")                | Se o dono quiser fechar: a visão só aceita do Node valores que não encurtam a guarda (auditoria 0 ou 365 ou mais; histórico de Documentos só 0), a tela recusa os outros com aviso, e encurtar passa a ser comando do servidor (§12) |

Decisões técnicas desta etapa (não são do dono, mas ficam registradas): o
diff da ficha também nos grupos (XA12); a limpeza manual exige o backup do dia
(XA16); "Processar agora" com teto de tempo (XA20); exceção de rede interna
pelo `webapp.env` (XA17); a API com saída para o SMTP e o IMAP (§3.7); o
catálogo no TypeScript no fim da etapa (AD119, §12).

---

## 5. Divergências deliberadas

| #    | PHP                                                                                                                                                                                                                                                                                                           | App novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Por quê                                                                                                                                                                                                                                                                                                                                                                                                                           | Teste que prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XA1  | Pedido de recuperação sem limite; e-mail enviado **no pedido** (segundos com SMTP) só quando a conta existe (PDA1)                                                                                                                                                                                            | Resposta igual e imediata em todos os casos; a procura da conta, o token e o e-mail (pela fila com o Node como executor; na hora, pelo envio do núcleo, com o PHP como executor: XA30) acontecem **depois** da resposta; limite por IP (10 em 15 min → 429 "Muitas tentativas. Aguarde alguns minutos e tente novamente.") e por conta (3 por hora, silencioso: a resposta não muda)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança: o tempo de resposta dizia se o e-mail tem conta; sem limite, o botão disparava e-mails em massa a funcionários                                                                                                                                                                                                                                                                                                         | `integracao/conta-administracao.test.ts` ("responde igual com e sem conta…", "limite por conta é silencioso; por IP, 429", "seg2-01: IP de LOGIN_IP_EXEMPT…") — só integração                                                                                                                                                                                                                                                                                                                                                 |
| XA2  | Link `BASE_URL + index.php?m=auth&a=reset&token=…`, com `BASE_URL` do `Host` do pedido sem `app.base_url` (PDA2)                                                                                                                                                                                              | Link sempre de `APP_URL`, no **formato antigo** (o PHP o atende enquanto estiver no ar; plano §8.6); o tradutor leva a `/redefinir-senha#token=…` e o token nunca vai em query de rota do app nem ao log. **Nota (23/12/2026):** sem prazo de retorno ao PHP, o formato antigo deixa de ser obrigatório depois da virada: o link pode ir direto para `/redefinir-senha#token=…`, e o tradutor continua aceitando o antigo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Segurança (envenenamento do Host)                                                                                                                                                                                                                                                                                                                                                                                                 | `diferencial/nucleo-tradutor.test.ts` (`a=reset&token=…` → `/redefinir-senha#token=…`); `integracao/conta-administracao.test.ts` ("com o PHP como executor da fila, o corpo vai com o link pronto…")                                                                                                                                                                                                                                                                                                                          |
| XA3  | Recuperação manda e-mail também para administrador e para os e-mails substitutos (`@sem-email.local`, `@moodle.local`)                                                                                                                                                                                        | Em produção, conta de administrador não recebe (o Node não grava a senha dela, DA2; a mesma resposta); e-mail substituto não entra na fila                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Coerência com DA2; os substitutos não existem (a fila só falharia três vezes)                                                                                                                                                                                                                                                                                                                                                     | `integracao/conta-administracao.test.ts` ("responde igual com e sem conta e só enfileira para conta ativa com senha local") — só integração                                                                                                                                                                                                                                                                                                                                                                                   |
| XA4  | Redefinir não confere conta ativa, não audita e não invalida os outros pedidos da pessoa (PDA9)                                                                                                                                                                                                               | Confere `active = 1` (inativa → "Link inválido ou expirado."); invalida os outros pedidos pendentes da conta (`used_at = NOW()`); audita `password.reset` (entidade `users`, sem detalhes); derruba as sessões no Redis na hora                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Segurança: um link antigo interceptado continuava valendo depois da troca                                                                                                                                                                                                                                                                                                                                                         | `integracao/conta-administracao.test.ts` ("redefine: valida token…", "seg1-01…", "seg1-03…"); `diferencial/admin-gestos.test.ts` ("recuperação: a mesma linha em password_resets…", nos dois sentidos)                                                                                                                                                                                                                                                                                                                        |
| XA5  | Perfil sem limite de tamanho (500 no estrito, PDA11) e sem auditoria                                                                                                                                                                                                                                          | Nome 1..150 e telefone até 40 caracteres, com mensagens; audita `profile.update` com os nomes dos campos que mudaram (`{"campos":["name"]}`), nunca os valores                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Teto explícito; o plano pede auditar a troca de nome (§3.5, N1)                                                                                                                                                                                                                                                                                                                                                                   | `integracao/conta-administracao.test.ts` ("grava com tetos e audita só os nomes das colunas"); `diferencial/admin-gestos.test.ts` ("perfil: o mesmo UPDATE e o mesmo aviso…")                                                                                                                                                                                                                                                                                                                                                 |
| XA6  | "Meus acessos" lista módulos de `Modules::all()` e grupos sem ordem                                                                                                                                                                                                                                           | Os módulos do catálogo na ordem da tabela `modules` (os mesmos oito) e os grupos em ordem alfabética                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Técnica: lista estável                                                                                                                                                                                                                                                                                                                                                                                                            | `integracao/conta-administracao.test.ts` ("mostra os acessos com N/T e os grupos em ordem alfabética") — só integração; o diferencial do HTML do PHP × `GET /conta/perfil` previsto em §7.1 não foi feito                                                                                                                                                                                                                                                                                                                     |
| XA7  | Conta só do Moodle não consegue definir senha local, apesar do texto da tela (PDA3)                                                                                                                                                                                                                           | A "senha atual" de uma conta só do Moodle é conferida **no Moodle** (`autenticarNoMoodle`), com o mesmo limite `senha:<id>`; certa → grava a senha local                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Defeito puro: a tela promete; conferir no Moodle mantém a exigência de provar quem é                                                                                                                                                                                                                                                                                                                                              | `integracao/conta-administracao.test.ts` ("conta só do Moodle define a senha local provando a do Moodle", Moodle falso) — só integração                                                                                                                                                                                                                                                                                                                                                                                       |
| XA8  | Códigos do 2FA na ativação e na desativação sem limite e reutilizáveis (PDA10); segredo em configuração na sessão do PHP                                                                                                                                                                                      | Limite `conf2fa:<id>` (5 em 15 min, em `login_attempts`, reservado antes de conferir); anti-replay do mesmo passo; o segredo em configuração no Redis amarrado à sessão (10 min), descartado no logout e na troca de sessão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Segurança: com uma sessão aberta, adivinhar o código de desativação desligava o 2FA                                                                                                                                                                                                                                                                                                                                               | `integracao/conta-administracao.test.ts` ("configura…", "limite conf2fa…"); `diferencial/admin-gestos.test.ts` ("2FA: ativado no app vale no login do PHP…"); `diferencial/admin-calculos.test.ts` (URI e código do `Totp`)                                                                                                                                                                                                                                                                                                   |
| XA9  | Usuários: `LIMIT 500` sem paginação; `LIKE` sem escapar `%` e `_` (PDA7)                                                                                                                                                                                                                                      | 50 por página (`pagina`, com o total), busca com `%`/`_` escapados; a ordem continua por nome (`ORDER BY name, id`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Teto explícito por pedido; busca literal                                                                                                                                                                                                                                                                                                                                                                                          | `integracao/administracao.test.ts` ("a lista: 50 por página, busca literal (_ e %), contagens por módulo") — só integração                                                                                                                                                                                                                                                                                                                                                                                                    |
| XA10 | `user_save` sem validar e-mail nem a regra da senha no servidor, deixando desativar a própria conta (PDA4, PDA5)                                                                                                                                                                                              | E-mail validado (como `MailConfig::isEmail`), nome até 150, usuário até 100, e-mail até 190; senha com a regra de 8 bytes; a própria conta não pode ser desativada nem rebaixada pelo formulário ("Você não pode desativar a sua própria conta.")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Defeitos puros; o rebaixamento de si mesmo trancava a Administração                                                                                                                                                                                                                                                                                                                                                               | `integracao/administracao.test.ts` ("as recusas do PHP na ordem, depois as novas (XA10)"); `diferencial/admin-gestos.test.ts` ("recusas: os mesmos textos…", a parte igual ao PHP)                                                                                                                                                                                                                                                                                                                                            |
| XA11 | `user.update` sem dizer o que mudou (PDA12); senha redefinida derruba as sessões só na próxima requisição                                                                                                                                                                                                     | Detalhes `{"campos":[...],"senha_redefinida":true,"admin":{"de":0,"para":1},"grupos":{"entrou":[ids],"saiu":[ids]}}` (só nomes e ids); sessões derrubadas na hora (Redis)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Plano §3.5 N2 (dizer a promoção); LGPD (sem valores)                                                                                                                                                                                                                                                                                                                                                                              | `integracao/administracao.test.ts` ("edição: grupos regravados, senha derruba as sessões…"); `diferencial/admin-gestos.test.ts` ("edição com senha nova e grupos regravados…")                                                                                                                                                                                                                                                                                                                                                |
| XA12 | Salvar grupo regrava todas as concessões e todos os membros (PDA10b)                                                                                                                                                                                                                                          | O mesmo diff da ficha: `mostradas` por módulo e os membros mostrados; só o que mudou na tela é aplicado; audita `perms.group_save` com `{"name","concedidas","revogadas","membros":{"entrou","saiu"}}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Plano §3.5 N2; duas abas não se apagam                                                                                                                                                                                                                                                                                                                                                                                            | `integracao/administracao.test.ts` ("cria, edita com o diff de duas abas e exclui"; "carga_deploy2-03…"); `diferencial/admin-gestos.test.ts` ("criação no caminho normal…") — o caso de duas abas só na integração                                                                                                                                                                                                                                                                                                            |
| XA13 | `setUserGrants`, `setGroupGrants`, a filiação e a exclusão de grupo sem transação                                                                                                                                                                                                                             | Cada gravação numa transação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Técnica: estado pela metade num erro ou numa gravação simultânea                                                                                                                                                                                                                                                                                                                                                                  | `integracao/administracao.test.ts` (grupos e ficha); `diferencial/admin-gestos.test.ts` (as mesmas linhas)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| XA14 | Abrir "Módulos" grava no banco (PDA8); salvar não audita                                                                                                                                                                                                                                                      | GET só lê (módulo do catálogo sem linha aparece com os padrões); a linha é criada ao salvar (`INSERT ... ON DUPLICATE KEY UPDATE`, com `name`/`icon` do catálogo); audita `modules.update` com os slugs alterados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Plano §3.5 N2 (não gravar em GET)                                                                                                                                                                                                                                                                                                                                                                                                 | `integracao/administracao.test.ts` ("o GET não grava; o PUT normaliza, cria a linha que falta…"); `diferencial/admin-gestos.test.ts` ("módulos: o mesmo UPDATE…")                                                                                                                                                                                                                                                                                                                                                             |
| XA15 | Configurações com HTTPS e HSTS; status do e-mail só do arquivo (PDA14); sem auditoria                                                                                                                                                                                                                         | Sem HTTPS e HSTS na tela (as chaves ficam intocadas em `settings`; podem sair por migração versionada depois de D+1); status do e-mail pela configuração efetiva; audita `settings.save` com as chaves alteradas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Plano §3.5 N3 (quem manda no HTTPS é o Nginx); defeito                                                                                                                                                                                                                                                                                                                                                                            | `diferencial/admin-gestos.test.ts` ("configurações gerais: as mesmas chaves… (sem HTTPS/HSTS, XA15)"); `integracao/administracao.test.ts` ("grava o Geral com os limites do PHP e nunca as chaves de HTTPS")                                                                                                                                                                                                                                                                                                                  |
| XA16 | "Limpar agora" sem a trava da rotina e sem conferir o backup do dia                                                                                                                                                                                                                                           | A mesma trava da tarefa `limpeza` (409 "já há uma execução de limpeza em andamento; esta não faz nada.") e o mesmo comprovante do backup do dia (sem ele, 409 com "Sem o backup do dia, a limpeza só simula."); a simulação continua livre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Perda de dado (XN12): o botão não pode ser o atalho da regra                                                                                                                                                                                                                                                                                                                                                                      | `integracao/administracao.test.ts` ("simular é livre; limpar sem o backup do dia é 409 (XA16)"); `e2e/administracao-sistema.spec.ts` — a trava compartilhada com a tarefa `limpeza` sem caso próprio                                                                                                                                                                                                                                                                                                                          |
| XA17 | Tela do admin sem trava contra apontar SMTP ou IMAP para endereço interno                                                                                                                                                                                                                                     | A trava do Meu espaço (AD87) ao gravar e a cada conexão, conectando no IP conferido (sem segunda resolução); exceção só para as redes de `EMAIL_REDES_PERMITIDAS` (o relay interno do hospital); loopback, link-local (inclusive 169.254.169.254) e reservados nunca                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança (SSRF); o relay interno por IP é comum em hospital (`N/MailDiagnostics.php:57-60`), por isso a exceção declarada no servidor                                                                                                                                                                                                                                                                                            | `integracao/administracao-email.test.ts` ("trava de rede (AD87; XA17)"); `unidade/implantacao.test.ts` — só integração                                                                                                                                                                                                                                                                                                                                                                                                        |
| XA18 | Auditoria do teste de entrega com o endereço de destino nos detalhes (PDA15)                                                                                                                                                                                                                                  | Auditoria só com o id do teste e o resultado (`{"resultado":"aceito"}`); o endereço fica em `mail_tests`, como no PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | LGPD: auditoria só com ids                                                                                                                                                                                                                                                                                                                                                                                                        | `integracao/administracao-email.test.ts` ("envia pelo SMTP de teste, grava a linha e o detalhe, audita sem o endereço") — só integração                                                                                                                                                                                                                                                                                                                                                                                       |
| XA19 | Corpo do teste com o IP de quem pediu                                                                                                                                                                                                                                                                         | Sem o IP (fica "Solicitado por <nome>"); o IP fica em `mail_tests` e aparece mascarado no histórico (como a auditoria, XN10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | LGPD: o IP não vai para uma caixa de e-mail                                                                                                                                                                                                                                                                                                                                                                                       | `integracao/administracao-email.test.ts` ("teste de entrega e histórico…") — só integração; o diferencial do corpo sem a linha do IP previsto em §7.1 não foi feito                                                                                                                                                                                                                                                                                                                                                           |
| XA20 | "Processar agora" processa 200 no pedido, sem trava (`max_execution_time` derruba no meio)                                                                                                                                                                                                                    | A trava da tarefa `fila-email` (409 com o texto do núcleo) e teto de 60 s: depois disso não pega mensagem nova e responde com as contagens; o resto fica para a próxima rodada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Teto explícito; dois processadores ao mesmo tempo (plano §8.5)                                                                                                                                                                                                                                                                                                                                                                    | `integracao/administracao-email.test.ts` ("processar com a trava da tarefa; 409 com ela ocupada") — só integração                                                                                                                                                                                                                                                                                                                                                                                                             |
| XA21 | Diagnóstico com itens do PHP (`mail()`, `stream_socket_client`, `max_execution_time`) e a rotina pela `cron.last_run_at`                                                                                                                                                                                      | Itens do Node (versão do Node, `APP_KEY` legível, saída de rede para o SMTP) e a rotina pelo registro da tarefa `fila-email`; DNS com tempo limite de 4 s por consulta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Impossibilidade técnica (não há PHP); o DNS do PHP não tinha tempo limite                                                                                                                                                                                                                                                                                                                                                         | `integracao/administracao-email.test.ts` ("XA21: os itens do Node…", revisão rodada 2) — só integração; o tempo limite do DNS sem caso próprio                                                                                                                                                                                                                                                                                                                                                                                |
| XA22 | Recebimento lista De/Assunto/Data das 10 últimas mensagens da caixa e guarda na sessão (PDA16b); o ciclo fura o limite de 12 por hora (PDA16)                                                                                                                                                                 | Mostra só o total, se o código foi encontrado e a data da mensagem encontrada; a transcrição sem as linhas de cabeçalho; o envio do ciclo conta no mesmo limite de 12 por hora (uma linha em `mail_tests` com o caminho `smtp`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | LGPD (endereços de terceiros); segurança (disparo)                                                                                                                                                                                                                                                                                                                                                                                | `diferencial/admin-email-ciclo.test.ts` (fid2-01, fid2-02); `integracao/administracao-email.test.ts` ("recebimento contra o imap_falso.py…", com `scripts/imap_falso.py`); `e2e/administracao-email.spec.ts`                                                                                                                                                                                                                                                                                                                  |
| XA23 | Pré-visualização da casca com `sandbox allow-same-origin`                                                                                                                                                                                                                                                     | `Content-Security-Policy: default-src 'none'; img-src data: <APP_URL>; style-src 'unsafe-inline'; sandbox` (sem `allow-same-origin`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança: o HTML da prévia não lê a origem do app                                                                                                                                                                                                                                                                                                                                                                                | `integracao/administracao-email.test.ts` ("grava, avisa baixo contraste e a prévia sai com a CSP…"); `e2e/administracao-email.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                        |
| XA24 | "Aplicar pendentes" pela tela (DDL na requisição web); instalador `install.php` pela web                                                                                                                                                                                                                      | A tela de atualizações é só leitura, com o comando a rodar (`sudo unificar-migrar --aplicar`); a aplicação é do comando, com a conta de DDL e a trava; o instalador é etapa do `provisionar.sh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Segurança: o usuário do banco do Node não tem DDL (privilégio mínimo; plano §6 item 16)                                                                                                                                                                                                                                                                                                                                           | `integracao/administracao-comandos.test.ts` ("migracoes (AD94–AD101; XA24)"); `integracao/administracao.test.ts` ("atualizações de banco só leitura"); `diferencial/admin-calculos.test.ts` (rotina das atualizações)                                                                                                                                                                                                                                                                                                         |
| XA25 | Checkup do PHP (PHP, `.htaccess`, cron, pacotes de backup)                                                                                                                                                                                                                                                    | Checkup do Node para o VPS (AD103)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Impossibilidade técnica                                                                                                                                                                                                                                                                                                                                                                                                           | `integracao/administracao.test.ts` ("o checkup só lê, tem os seis grupos e nenhuma mensagem crua") — só integração                                                                                                                                                                                                                                                                                                                                                                                                            |
| XA26 | Backup e restauração pela tela                                                                                                                                                                                                                                                                                | Tela de status e comando de restauração (DA1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decisão do dono (padrão a confirmar)                                                                                                                                                                                                                                                                                                                                                                                              | `unidade/implantacao.test.ts`; `integracao/administracao.test.ts` ("o status do backup lê o estado.json"); ensaio local                                                                                                                                                                                                                                                                                                                                                                                                       |
| XA27 | Conta de administrador editada pela tela                                                                                                                                                                                                                                                                      | Pelo comando do servidor (DA2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão do dono (padrão a confirmar)                                                                                                                                                                                                                                                                                                                                                                                              | `integracao/usuario-do-banco.test.ts` ("pdf2-04…", "Conta e Administração (etapa 3) com esse usuário…"); `e2e/administracao-conta.spec.ts` (web2-01)                                                                                                                                                                                                                                                                                                                                                                          |
| XA28 | Catálogo de permissões no `module.php`                                                                                                                                                                                                                                                                        | No TypeScript (`packages/shared/src/permissoes/catalogo.ts`, escrito à mão desde o fechamento), conferido contra o `module.php` enquanto o PHP existir (AD119)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Plano §6 item 20                                                                                                                                                                                                                                                                                                                                                                                                                  | `pnpm conferir:catalogo` (o `catalogo.ts` igual ao que os `module.php` exportam, abas dos painéis incluídas); `diferencial/menu-e-marca.test.ts` ("catálogo escrito à mão (AD119)": o conferidor passa e falha com um recurso novo só no PHP e com uma aba escondida); `packages/shared/test/permissoes.test.ts` (o `PermKey` e o `CATALOGO` são a mesma lista); `diferencial/admin-calculos.test.ts` ("PAINEIS_DOS_MODULOS é o que os module.php declaram")                                                                  |
| XA29 | `moodle.default_access` grava `user_module_access` (que nenhuma tela lê)                                                                                                                                                                                                                                      | Concessões do preset em `permission_grants` (DA3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decisão do dono (padrão a confirmar)                                                                                                                                                                                                                                                                                                                                                                                              | `integracao/conta-administracao.test.ts` ("a conta criada pelo Moodle recebe as concessões dos presets de MOODLE_DEFAULT_ACCESS") — só integração; o diferencial com o `migrate_role_grants.php` previsto em §7.1 não foi feito                                                                                                                                                                                                                                                                                               |
| XA30 | O e-mail de redefinição sai na hora (`Mailer::send`); só o sha256 do token fica no banco                                                                                                                                                                                                                      | O link pronto NUNCA é gravado no banco. Com o Node como executor da fila (`settings` `cron.executor` = `node`, o estado depois da virada), o e-mail vai pela fila sem o token em claro: o corpo guardado leva um marcador no lugar do link e o token cifrado com a `APP_KEY` (formato `v1:` do `mail.pass`); o link é montado do `APP_URL` na hora do envio; pedido vencido, usado ou token que não abre → `failed` com `REDEFINICAO_VENCIDA`, sem enviar. Com o PHP como executor (ou a chave ausente), o cron do PHP não saberia abrir o corpo guardado: o e-mail sai NA HORA, pelo envio do núcleo (`enviarEmail`, com a trava de rede), como o `forgot_send` do PHP, e nada da redefinição entra na fila; falha desse envio não é refeita (como no PHP: a pessoa pede outro), e o log leva só o id da conta e o código. Esses envios têm teto por processo da API (`LIMITES_RECUPERACAO.enviosNaHora` = 4, o papel que o pool do PHP-FPM faz no PHP): no teto, o pedido não gera link nem e-mail, e o log leva o id da conta e `ENVIOS_SIMULTANEOS`. Uma linha antiga com o link pronto (só de antes desta correção) sai como está | Segurança (seg1-02): com o link em claro em `mail_queue` (60 dias), quem só lia a fila redefinia a senha enquanto o link valia; a correção da rodada 1 ainda deixava isso com o PHP como executor, o padrão até a virada (correção das correções, §19). Sem retorno ao PHP (23/12/2026): a contingência R2 volta ao retrato da virada, de antes de qualquer mensagem guardada (antes do D o executor é o PHP e nada vai guardado) | `integracao/conta-administracao.test.ts` ("seg1-02: com o PHP como executor…": nenhuma linha da fila com `token=` de 64 hexadecimais, o link chega ao SMTP falso; SMTP fora do ar, nada na fila; "seg1-02: os envios na hora têm teto…": no teto, nem link nem e-mail, e a vaga volta); `diferencial/admin-gestos.test.ts` ("seg1-02: … o mesmo e-mail do forgot_send do PHP": a mesma mensagem dos dois lados, fora destino e token); `diferencial/admin-rotinas-semeado.test.ts`; `integracao/fila-envio-por-linha.test.ts` |
| XA31 | Pré-visualização do layout com valores não salvos só por POST com CSRF (AD92)                                                                                                                                                                                                                                 | O quadro da tela usa GET com os valores no endereço (a CSP própria, XA23), aceitos só quando o pedido prova que parte do app (`procedenciaDoPedido`, `contextos/origem.ts`): `Sec-Fetch-Site: same-origin`, ou, sem esse cabeçalho, `Origin` ou `Referer` da origem do app (o quadro manda o `Referer` com `referrerPolicy="same-origin"`; a página do app é `no-referrer`). De outro site, `same-site`, digitado (`none`), ou `Origin`/`Referer` de fora ou ilegível → 403; sem prova nenhuma (nem `Sec-Fetch-Site`, nem `Origin`, nem `Referer`) → os valores são ignorados e sai a prévia do que está salvo; sem valores, a prévia do que está salvo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Segurança (seg1-04): um link de fora mostrava rodapé e link do atacante sob a origem do hospital; a correção da rodada 1 ainda aceitava os valores de pedido sem `Sec-Fetch-Site` (Safari anterior ao 16.4, proxy que tira o cabeçalho) (correção das correções, §19)                                                                                                                                                             | `integracao/administracao-email.test.ts` ("GET da prévia…": os sites de fora e, sem `Sec-Fetch-Site`, o `Referer`/`Origin` de fora ou ilegível recusados sem o link do atacante no corpo; sem prova, os salvos; do quadro, os valores); e2e `administracao-email.spec.ts` (o quadro com `referrerpolicy="same-origin"`)                                                                                                                                                                                                       |
| XA32 | A rodada da fila lê o lote inteiro (`SELECT *`); o php-cli do cron não tem `memory_limit`                                                                                                                                                                                                                     | O corpo é lido uma linha por vez, na hora do envio; a rodada do "Processar agora" para em `FILA_EMAIL.bytesPorRodada` (48 MiB), solta a reserva do resto, e a primeira mensagem sai sempre. A tarefa `fila-email` não tem esse teto: manda o lote inteiro (300) numa execução, como no núcleo (revisão da junção, rev3-03)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Teto explícito (porte-documentos §20): no Node o heap é do processo inteiro (carga1-01/02, núcleo)                                                                                                                                                                                                                                                                                                                                | `integracao/fila-envio-por-linha.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| XA33 | Unidade padrão `(string) max(1, (int) $v)`: satura em `PHP_INT_MAX`                                                                                                                                                                                                                                           | `min(4294967295, max(1, inteiro))`: o maior id de `doc_hospitals.id` (INT UNSIGNED); igual ao PHP de 1 até o teto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Antes, acima de 2^53 o Node perdia a precisão e a partir de 1e21 gravava "1e+30" (fid1-02)                                                                                                                                                                                                                                                                                                                                        | `diferencial/admin-revisao1.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| XA34 | Prévia do layout: o controller respeita o "Aplicar este layout" (desligado → corpo cru)                                                                                                                                                                                                                       | Igual ao PHP (o app forçava a casca ligada)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Fidelidade (fid1-03): "o que se vê é o que sai"                                                                                                                                                                                                                                                                                                                                                                                   | `integracao/administracao-email.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| XA35 | Acesso padrão do Moodle (`moodle.default_access`) para um módulo sem linha em `modules` (Enfermagem; o "Meu espaço" até alguém abrir Administração > Módulos): `Access::set` falha na chave estrangeira `fk_uma_module`, o primeiro login pelo Moodle responde 500 e a conta fica criada sem o acesso (PDA23) | As concessões vão direto para `permission_grants`, que não tem essa chave: a conta nasce com o acesso configurado, nas mesmas linhas que o PHP gravaria com a linha de `modules` presente                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Defeito do PHP corrigido no app (PDA23)                                                                                                                                                                                                                                                                                                                                                                                           | `diferencial/admin-acessos-padrao.test.ts` ("XA35/PDA23": o PHP devolve o erro 1452 e não grava nada; o Node grava)                                                                                                                                                                                                                                                                                                                                                                                                           |
| XA36 | Grupo com membro inativo: o formulário lista só as contas ativas (`C/admin.php:956`) e o `group_save` apaga e regrava os membros (`C/admin.php:1044-1047`): salvar o grupo tira dele quem está inativo                                                                                                        | Decisão do dono de 23/12/2026 ("Deixa para o app novo"): o membro inativo aparece no formulário marcado, com "(inativo)", e gravar sem desmarcar o mantém; desmarcar o tira; um inativo que não é membro não entra como novo (nem por pedido feito à mão). A ficha e a lista de usuários não mexem nos vínculos de quem está inativo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão do dono (junção da etapa 3)                                                                                                                                                                                                                                                                                                                                                                                               | `integracao/grupos-inativos.test.ts` (falha antes do ajuste, passa depois); `diferencial/admin-gestos.test.ts` ("XA36": o PHP esconde o inativo e o tira ao gravar; o app o mostra e o mantém — a única diferença do gesto); e2e `administracao-usuarios.spec.ts` ("XA36": rótulo "(inativo)", gravar sem desmarcar, desmarcar)                                                                                                                                                                                               |
| XA37 | A tela de Limpeza do PHP grava `cleanup.*_days`                                                                                                                                                                                                                                                               | A tela do app grava as mesmas chaves pela visão `unificar_webapp_configuracoes`; com isso, quem tivesse o SQL do Node também as grava, e as visões "vencidas" (auditoria, fila, histórico dos Documentos) passam a enxergar o que o prazo gravado manda, nunca abaixo do piso (90, 7 e 365 dias)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | **Pendente de decisão do dono (DA7, §12)**, levado na revisão da junção (rev3-08): enfraquece a propriedade do núcleo vc-seg-03 (o Node não gravava essas chaves); até a decisão, o piso fica na visão, não numa chave                                                                                                                                                                                                            | `integracao/usuario-do-banco.test.ts` (as visões vencidas com cada prazo canônico e o piso)                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**Complemento da XA4 (revisão, rodada 1).** Os pedidos pendentes de
redefinição caem também na troca de senha pela própria pessoa, na gravação do
administrador com senha nova, e-mail novo ou mudança de ativação, na
desativação e nos subcomandos `senha`, `dados --email`, `ativar` e
`desativar` do `unificar-contas` (`invalidarPedidosDeRedefinicao`, seg1-01;
o PHP não invalida em nenhum desses caminhos, PDA20); e o pedido é reservado
de forma atômica (`UPDATE ... WHERE used_at IS NULL`, uma linha): pedidos
simultâneos com o mesmo token dão um sucesso e uma auditoria (seg1-03; PDA21).

Ficam **iguais** de propósito: a mensagem única da recuperação (AD3); a
validade de 30 min e o sha256 do token; a regra de 8 bytes (`strlen`); a
recuperação só para conta com senha local; o diff da ficha e o
`setUserGrants` (AD39, AD40); a duplicidade cruzada de usuário e e-mail; os
códigos tolerados e o `split` das migrações; o limite de 12 testes por hora
somando todos os admins; o expurgo de 90 dias do histórico de testes; a
gravação de `mail.inbox.enabled` como "0" (PDA17, sem efeito).

---

## 6. Defeitos do PHP achados

Reproduzidos no PHP 8.3 (`/usr/bin/php`) sobre o banco `unificar_adm3_espec`
(`scripts/banco-local.php`), com o config de teste do webapp, ou por leitura
do código quando indicado. Nenhum foi corrigido no PHP.

| #      | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Reprodução                                                                                                                                                                                                                                                                                                                                                      | No porte                                                      |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| PDA1   | **Recuperação de senha diz quem tem conta e não tem limite** (`C/auth.php:283-301`): o e-mail é enviado de forma síncrona (`Mailer::send`) só para conta existente, ativa e com senha local; com o SMTP ligado, a resposta demora segundos nesse caso e milissegundos no outro. Nenhum limite por IP nem por conta                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | leitura do código: o `Mailer::send` (conversa SMTP com orçamento de até 3× o tempo limite, NC22) só roda dentro do `if ($user && ...)`; nada conta pedidos. Com o envio ligado, o tempo de resposta separa e-mails com conta dos sem conta, e um laço de pedidos manda e-mails sem fim à mesma pessoa                                                           | XA1                                                           |
| PDA2   | **Link de redefinição a partir do `Host` do pedido** sem `app.base_url` (`core/bootstrap.php` `BASE_URL`, `core_url`): o token vai para o domínio de quem pediu. O checkup do PHP já acusa (`N/HealthCheck.php:681-692`), o instalador novo grava `app.base_url` e, no VPS, o `server` padrão do Nginx responde 444 a `Host` desconhecido                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `php -S 127.0.0.1:8501` com um `index.php` de rascunho que carrega o `core/bootstrap.php` (config de teste, `base_url` nulo) e imprime `core_url('index.php?m=auth&a=reset&token=…')`; `curl -H 'Host: atacante.example.com'` → `http://atacante.example.com/index.php?m=auth&a=reset&token=aaaaaaaa`                                                           | XA2                                                           |
| PDA3   | **Conta só do Moodle não consegue definir senha local** (`C/auth.php:199-209` × `:658-669`): a tela esconde "Senha atual" quando não há senha local e diz que definir uma é opcional, mas a gravação trata `password_hash` nulo como senha atual errada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | leitura do código: fora da troca obrigatória, `$senhaAtualErrada = ... && (!$me['password_hash']                                                                                                                                                                                                                                                                |                                                               | ...)`é verdadeiro com hash nulo → sempre "Senha atual incorreta."; o mesmo vale hoje no`POST /auth/senha` do app | XA7 |
| PDA4   | **Senha e e-mail sem validação no servidor no cadastro de usuários** (`C/admin.php:598,665-735`): o mínimo de 8 caracteres e o `type="email"` existem só no HTML                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | leitura do código: um POST com `password=1` e `email=nao-e-email` grava a conta                                                                                                                                                                                                                                                                                 | XA10                                                          |
| PDA5   | **O admin pode desativar ou rebaixar a própria conta pelo formulário** (`C/admin.php:708-712`): o `user_delete` protege a própria conta (`:754`), o `user_save` não; o último administrador fica sem acesso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | leitura do código: editar a própria conta com "Ativo" desmarcado grava `active = 0`; a sessão cai na requisição seguinte                                                                                                                                                                                                                                        | XA10                                                          |
| PDA6   | **Gravar usuário com id inexistente** audita `user.update` e derruba o pedido na filiação (`C/admin.php:708-744`): o `UPDATE` não acha linha, a auditoria é gravada e o `INSERT` em `user_group_members` falha na chave estrangeira (500)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código                                                                                                                                                                                                                                                                                                                                               | 404 antes de gravar                                           |
| PDA7   | **Busca de usuários com `%` e `_` como curinga** (`C/admin.php:481-484`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leitura do código: buscar "_" lista todos                                                                                                                                                                                                                                                                                                                       | XA9                                                           |
| PDA8   | **Abrir Administração > Módulos grava no banco** (`C/admin.php:1100-1107`) — o plano já registrava (§3.5, N2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | leitura do código                                                                                                                                                                                                                                                                                                                                               | XA14                                                          |
| PDA9   | **Redefinição deixa os outros links válidos e aceita conta desativada** (`C/auth.php:313-331`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | leitura do código: dois pedidos seguidos geram dois tokens; usar um marca só ele; o outro continua valendo por 30 min, mesmo depois da troca                                                                                                                                                                                                                    | XA4                                                           |
| PDA10  | **Ativar e desativar o 2FA sem limite de palpites** (`C/auth.php:247-276`): com uma sessão aberta, códigos em sequência desativam o 2FA; o código também pode ser reusado na janela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leitura do código: nenhum `RateLimit` nas duas ações                                                                                                                                                                                                                                                                                                            | XA8                                                           |
| PDA10b | **Salvar grupo regrava tudo** (`C/admin.php:1043-1054`) — o plano já registrava                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leitura do código: uma concessão dada ao grupo por outra aba depois de abrir o formulário some ao salvar                                                                                                                                                                                                                                                        | XA12                                                          |
| PDA11  | **Perfil sem limite de tamanho** (`C/auth.php:162-170`): nome acima de 150 ou telefone acima de 40 caracteres derrubam o pedido (`sql_mode` estrito)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | leitura do código e do esquema (`users.name VARCHAR(150)`, `phone VARCHAR(40)`)                                                                                                                                                                                                                                                                                 | XA5                                                           |
| PDA12  | **`user.update` não diz o que mudou** (`C/admin.php:722`) — o plano já registrava                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | leitura do código                                                                                                                                                                                                                                                                                                                                               | XA11                                                          |
| PDA14  | **Configurações mostra o e-mail "Desabilitado" com o envio ligado pela tela** (`C/admin.php:1363-1371`): lê `core_config('mail.enabled')` (só o arquivo) em vez do `MailConfig`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leitura do código: com `mail.enabled = '1'` em `settings` e o arquivo com `false`, o cartão diz "Desabilitado" e manda editar o `config.php`                                                                                                                                                                                                                    | XA15                                                          |
| PDA15  | **Endereço de e-mail na auditoria do teste de entrega** (`C/admin_mail.php:141-142`): detalhes "Teste de e-mail para <endereço> — aceito\|falhou", guardados 365 dias                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | leitura do código                                                                                                                                                                                                                                                                                                                                               | XA18                                                          |
| PDA16  | **O teste de recebimento fura o limite de 12 por hora** (`C/admin_mail.php:1079-1101`): o ciclo completo envia com `Mailer::sendDetailed` direto, para o endereço digitado, sem passar pelo `MailTester`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leitura do código                                                                                                                                                                                                                                                                                                                                               | XA22                                                          |
| PDA16b | **O teste de recebimento mostra De e Assunto das mensagens da caixa** (`N/MailInbox.php:321-326`, `C/admin_mail.php:1169-1187`) e guarda na sessão do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código                                                                                                                                                                                                                                                                                                                                               | XA22                                                          |
| PDA17  | **`mail.inbox.enabled` sem campo na tela** (`C/admin_mail.php:1044-1049`, `N/MailInbox.php:41-51`): a gravação sempre escreve "0"; ninguém lê a chave                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | leitura do código                                                                                                                                                                                                                                                                                                                                               | igual (sem efeito)                                            |
| PDA18  | **Duas aplicações de migração ao mesmo tempo** (`N/Migrations.php:178-189`): sem trava, dois cliques (ou tela e linha de comando) rodam o mesmo DDL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leitura do código                                                                                                                                                                                                                                                                                                                                               | trava no comando (§3.4)                                       |
| PDA19  | **Limite de 12 testes por hora não é atômico** (`N/MailTester.php:56-64,190-198`): conta e grava em dois passos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leitura do código: dois testes simultâneos com 11 na hora passam os dois                                                                                                                                                                                                                                                                                        | `GET_LOCK` (§3.3)                                             |
| PDA20  | **Troca de senha, de e-mail e reativação não derrubam os links de redefinição pendentes** (`C/auth.php` `password_save`, `C/admin.php:716` `user_save`): só o `reset_save` marca `password_resets`, e só o próprio pedido (PDA9). Um link interceptado (ou enviado ao e-mail antigo) continua valendo por até 30 min depois da troca, e o `reset_save` ainda zera o `force_password_change` que o admin acabou de marcar                                                                                                                                                                                                                                                                                                                                                                      | revisão rodada 1 (seg1-01), PHP 8.4: `php -S` + login, `password_save` (302), "pedidos pendentes depois da troca: 1", `reset_save` com o link antigo (302 para o login) e "senha gravada = do invasor? sim"                                                                                                                                                     | XA4 (complemento, §17)                                        |
| PDA21  | **O mesmo token de redefinição vale várias vezes quando os pedidos chegam juntos** (`C/auth.php:313-331`): confere `used_at IS NULL`, calcula o bcrypt e só então marca, sem conferir as linhas afetadas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | revisão rodada 1 (seg1-03), PHP 8.4: três `reset_save` simultâneos por curl (cada um com a sua sessão e CSRF) → três 302 de sucesso, "pedidos usados: 1", a senha final a de um deles                                                                                                                                                                           | XA4 (complemento, §17)                                        |
| PDA22  | **O teste de recebimento termina em "Erro interno" (500) depois de enviar** (`C/admin_mail.php:1108`): `Audit::log('mail.inbox.test', 'settings', null, null, [...], 'admin')` passa `null` nos detalhes (4º argumento) e o array no 5º, que é `?int $userId` (`N/Audit.php:10-16`); o PHP 8 lança `TypeError`. O resultado já foi guardado na sessão antes da auditoria, então a aba mostra o resultado ao recarregar, mas nenhuma linha de auditoria do teste de recebimento é gravada                                                                                                                                                                                                                                                                                                      | revisão rodada 2 (fid2-02), PHP 8.4: `php -S` + login, o ciclo completo com o SMTP falso — POST `inbox_test` → 500; `storage/logs/php_errors.log`: "Argument #5 ($userId) must be of type ?int, array given, called in core/controllers/admin_mail.php on line 1108"; o GET da aba mostra o resultado (`diferencial/admin-email-ciclo.test.ts`)                 | o Node audita `mail.inbox.test` com `{ok, code, ciclo}` (§18) |
| PDA23  | **O primeiro login pelo Moodle termina em "Erro interno" (500) quando o `moodle.default_access` cita um módulo sem linha em `modules`** (`N/Auth.php:285-287` → `N/Access.php:42-55`): `Access::set` grava em `user_module_access`, cuja chave estrangeira `fk_uma_module` (`sql/schema.sql:118`) exige a linha em `modules`; o `sql/schema.sql` e as migrações não criam as linhas de `enfermagem` e de `meu` (só a tela Administração > Módulos, `C/admin.php:1103`, insere as que faltam). A conta já foi criada antes do laço (sem transação), fica sem os acessos padrão seguintes e sem o `user.provision_moodle` na auditoria; no login seguinte ela já existe e o laço não roda de novo. Não é perda de dado nem exposição: a pessoa entra sem acesso e o administrador concede à mão | fechamento (24/12/2026), PHP 8.3 e 8.4: banco novo pelo `scripts/banco-local.php --recriar`; o harness `acessosPadraoMoodle` (`diferencial/php/administracao.php`), o mesmo laço do `Auth`, chama `Access::set` para `enfermagem` e recebe o erro 1452 do MariaDB, sem linha em `user_module_access` (`diferencial/admin-acessos-padrao.test.ts`, "XA35/PDA23") | o Node grava em `permission_grants` (XA35)                    |

(PDA13 foi descartado durante a leitura: a falta de auditoria do `org_name`
está coberta por XA15.)

**Destaque para o orquestrador.** PDA1 é de segurança e vale para o PHP em
produção hoje: com o envio de e-mail ligado, o tempo de resposta da
recuperação de senha separa e-mails com conta dos sem conta, e o formulário
não tem limite nenhum. Não é perda de dado nem LGPD direta (não revela nada
além de "existe conta com este e-mail"), e a correção completa (resposta
antes da procura e e-mail pela fila) mexe em mais de um lugar; o app novo
nasce corrigido (XA1). PDA2 já está acusado pelo checkup do PHP e mitigado no
VPS; PDA15 é LGPD de baixo alcance (o endereço é o que o próprio admin
digitou). Nenhum foi corrigido no PHP nesta etapa.

---

## 7. Testes

Princípios da migração total: o PHP é a especificação executável enquanto
existir; **nenhum** teste novo de interoperação "PHP vivo atendendo junto";
comparar com o mesmo gesto; começar pelo diferencial. PHP 8.4
(`/opt/php84/bin/php`) quando houver, como a produção; o harness é o de
`test/diferencial/php/harness.php` (um `administracao.php` ao lado), com
`UNIFICAR_CONFIG` = `test/apoio/config-teste.php` e `UNIFICAR_DB_NAME`. As
gravações que mudam o mesmo registro são comparadas em **duas cópias do mesmo
banco** (como a fila e a limpeza do núcleo), com o gesto do PHP feito pela
tela de verdade (`php -S` + login, como nos fluxos de Documentos).

Os nomes de arquivo desta seção eram o plano da especificação; os arquivos de
verdade (e o caso que prova cada divergência) estão na coluna "Teste que
prova" de §5, conferida pelo `unidade/docs-ancoras.test.ts` (fid2-05 da
revisão, rodada 2). Do que §7.1 previa como diferencial, ficaram só na
integração: o "Meus acessos" (AD8–AD10, o HTML do PHP × `GET /conta/perfil`),
a lista de usuários concatenada, o corpo do teste de entrega sem a linha do IP
(XA19), a normalização do recebimento e as concessões do Moodle com o
`migrate_role_grants.php` (§18).

### 7.1 Diferenciais contra o PHP

| O que                                    | Como                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recuperação** (AD3–AD6)                | Contas gêmeas (ativa com senha, ativa só Moodle, inativa, inexistente); o pedido pela tela do PHP e pela rota do Node: a mesma mensagem, as mesmas linhas em `password_resets` (estrutura: `expires_at - created_at = 30 min`, `token_hash` de 64 hex, `used_at` nulo); a redefinição com o token de cada lado: as mesmas linhas em `users` (hash confere nos dois lados, `force_password_change = 0`, `password_changed_at` preenchido) e `used_at`; as mensagens de erro (expirado, usado, curta, divergente). Divergências comparadas: XA1, XA3, XA4 |
| **Perfil e "Meus acessos"** (AD8–AD10)   | Contas gêmeas com grupos e concessões variadas: o HTML da tela do PHP extraído (módulos, "N/T", grupos) × `GET /conta/perfil`; a gravação nos dois lados → as mesmas linhas                                                                                                                                                                                                                                                                                                                                                                             |
| **2FA** (AD16–AD19)                      | Configurar, ativar com o código calculado do segredo (de cada lado) e desativar: as mesmas linhas em `users` e a mesma auditoria (`2fa.enable` com `{"qr":"local"}`, `2fa.disable`); a URI `otpauth` igual à `Totp::provisioningUri` com o mesmo segredo                                                                                                                                                                                                                                                                                                |
| **Usuários** (AD28–AD34)                 | Corpus de formulários (válidos, vazios, `:`, duplicidades cruzadas, senha em branco na edição, grupos) em duas cópias: as mesmas linhas em `users` e `user_group_members`, a mesma ação e entidade de auditoria e as mesmas mensagens; a lista do PHP (até 500, com busca) × as páginas do Node concatenadas (mesma ordem e contagens por módulo)                                                                                                                                                                                                       |
| **Ficha** (AD36–AD43)                    | Gerador com semente fixa: contas comuns e admins, grupos, negações gravadas à mão (`'RH'`, `'Agenda.View'`), módulo `'todos'`; para cada cenário, o mesmo "mostradas" e "marcadas" no PHP (POST da ficha de verdade) e no Node, em duas cópias: as mesmas linhas em `permission_grants`, os mesmos detalhes de `perms.user_update` e os mesmos avisos                                                                                                                                                                                                   |
| **Grupos** (AD44–AD47)                   | O mesmo gesto nos dois lados: as mesmas linhas no caminho normal; o caso de duas abas mostra a divergência XA12 (o PHP apaga a concessão nova, o Node a mantém)                                                                                                                                                                                                                                                                                                                                                                                         |
| **Módulos** (AD48–AD50)                  | O mesmo POST → as mesmas linhas de `modules` (o GET do Node não grava: XA14)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Configurações** (AD57–AD61)            | Os mesmos valores (inclusive fora dos limites) → as mesmas chaves em `settings`; o Node não toca nas de HTTPS; os prazos da limpeza como `Cleanup::save`                                                                                                                                                                                                                                                                                                                                                                                                |
| **E-mail: configuração** (AD66–AD68)     | Corpus de campos (porta 0, 70000, texto; tempo 0, 99; criptografia inválida; `from` inválido mantendo o atual; CR/LF; 300 caracteres) → as mesmas linhas `mail.*`; a senha cifrada de um lado decifra do outro (já coberto no núcleo); "devolver ao arquivo" apaga as mesmas chaves                                                                                                                                                                                                                                                                     |
| **E-mail: teste de entrega** (AD69–AD74) | O SMTP falso do núcleo (`test/apoio/smtpFalso.ts`) atendendo os dois lados: a mesma linha de `mail_tests` (menos o IP mascarado), os mesmos comandos SMTP, a mesma transcrição; o corpo comparado sem a linha do IP (XA19); o limite de 12 contado igual                                                                                                                                                                                                                                                                                                |
| **E-mail: recebimento** (AD86–AD88)      | `MailInbox::normalize` × a normalização do Node num corpus; o teste contra o `scripts/imap_falso.py` (numa porta da etapa) nos dois lados: o mesmo código, total e "encontrada"; credenciais erradas → `AUTENTICACAO` nos dois                                                                                                                                                                                                                                                                                                                          |
| **E-mail: layout** (AD90–AD92)           | A gravação (a normalização já é diferencial no núcleo) → as mesmas linhas `mail.layout.*`; os avisos de contraste iguais ao `Tokens::contrastReport` (a regra pura conferida função a função)                                                                                                                                                                                                                                                                                                                                                           |
| **Migrações** (AD94–AD99)                | `Migrations::split` × `dividirSql` em todos os `sql/migrations/*.sql`, `sql/schema.sql`, `sql/modules/*.sql` e num corpus sorteado (`;` dentro de aspas, crases, `\'`, `--` sem espaço, `#`, `/*! */`, linhas vazias); aplicar as pendentes em duas cópias de um banco com 020–023 desmarcadas → o mesmo `information_schema` e as mesmas linhas de `schema_migrations` (notas iguais)                                                                                                                                                                  |
| **Moodle** (AD118)                       | Conta criada pelo Moodle falso com `default_access` no PHP + `migrate_role_grants.php` numa cópia × a criação pelo Node com `MOODLE_DEFAULT_ACCESS` noutra: as mesmas linhas em `permission_grants`                                                                                                                                                                                                                                                                                                                                                     |
| **Tradutor** (AD120)                     | Cada padrão da tabela no `nucleo-tradutor` ampliado; nenhum destino sai do domínio; o token de redefinição só no fragmento                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Catálogo** (AD119)                     | `pnpm conferir:catalogo`: o `catalogo.ts` igual ao que os `module.php` exportam, inclusive as abas dos painéis                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### 7.2 Integração (API e comandos)

- `integracao/conta-administracao.test.ts` ("recuperação de senha") — corpo e status iguais com e sem conta;
  o trabalho depois da resposta; 429 por IP; silêncio por conta; fila com o
  link do formato antigo e `APP_URL`; admin e e-mail substituto sem fila;
  token usado, expirado, de conta inativa; os outros pedidos invalidados;
  sessões derrubadas; nada de e-mail, token ou senha no log.
- `integracao/conta-administracao.test.ts` ("perfil", "2FA", "Moodle") — perfil (tetos, auditoria só com nomes de
  campo), 2FA (segredo no Redis amarrado à sessão, anti-replay, limite
  `conf2fa`, conta de admin recusada em produção), conta só do Moodle
  definindo senha local pelo Moodle falso.
- `integracao/administracao.test.ts` e `integracao/administracao-email.test.ts` — matriz de acesso de toda rota de §3.1
  (anônimo 401, comum 403, gestor de painel 403 no núcleo, admin 200), CSRF
  em todo método não-GET, 404 de id inexistente, tetos (página, busca,
  tamanhos), transações (erro no meio não deixa estado pela metade), as
  travas (limpeza e fila: 409 com a tarefa rodando ao mesmo tempo), a trava de
  rede (127.0.0.1, 169.254.169.254, 10.0.0.5 recusados; com
  `EMAIL_REDES_PERMITIDAS=10.0.0.0/8`, o 10.0.0.5 aceito; nome que resolve
  para dentro recusado), o teto de 60 s do "Processar agora".
- `integracao/administracao-email.test.ts` ("recebimento contra o imap_falso.py") — o `scripts/imap_falso.py` numa porta da
  etapa: sucesso, credencial errada, caixa inexistente, tempo esgotado (porta
  que aceita e cala), e a resposta sem De/Assunto.
- `integracao/administracao-comandos.test.ts` ("migracoes") — o comando `dist/migracoes.js` num
  processo à parte: `--status`, `--aplicar` com a trava ocupada, arquivo com
  erro (para e não marca), tolerados, `--marcar-todas`; a tela só lê.
- `integracao/administracao-comandos.test.ts` ("contas") — o comando `dist/contas.js`: cada
  subcomando, recusa do último admin, senha lida do terminal (nunca de
  argumento), auditoria com `origem`, sessões derrubadas, saída sem nome nem
  e-mail.
- `integracao/usuario-do-banco.test.ts` (amplia) — tudo desta etapa com os
  GRANT de produção e as visões: a conta comum completa; a de admin recusada
  pelo app **e** pelo banco; `settings` só pelas chaves da visão; com
  `MAIL_LOCK=1`, a visão sem `mail.host`.
- `unidade/implantacao.test.ts` (amplia) — `restaurar.sh` (passos, higiene,
  Redis, confirmação), `estado.json` no `backup.sh` e no ensaio, as contas
  de DDL e de admin no `provisionar.sh`, a saída de rede da API para o SMTP e
  o IMAP.

### 7.3 E2E (Playwright, build de produção)

- Recuperação ponta a ponta: pedir, o e-mail na fila (o SMTP falso entrega),
  abrir o link antigo (o tradutor leva a `/redefinir-senha#token=…`),
  redefinir, entrar.
- Perfil e "Meus acessos"; "Senha e 2FA": configurar (QR sem nenhum pedido a
  outro host: o teste escuta a rede), ativar, sair, entrar com o código,
  desativar.
- Usuários: criar, editar, desativar, senha redefinida derrubando a sessão de
  outra janela; ficha: preset, "Marcar tudo", "todas", herdada, salvar e o
  aviso de revogadas; duas abas na ficha sem se apagarem.
- Grupos, Módulos (desativar um módulo e o 404 dele), Configurações (os
  intervalos do sino valendo no poller), limpeza (simular; "Limpar agora"
  recusado sem backup).
- E-mail: configurar, testar (SMTP falso), histórico, fila (processar,
  reenfileirar), diagnóstico, recebimento (`imap_falso.py`), layout com a
  prévia.
- Atualizações de banco (pendente aparece no aviso do topo só para o admin),
  checkup, backup (com um `estado.json` de teste).
- Celular sem rolagem lateral, teclado, nenhum erro de console nem recusa de
  CSP, service worker sem resposta de `/api` em cache.

### 7.4 LGPD nos testes

Só dados fictícios (`@example.com`; CPFs só no padrão `000.000.0XX-XX`). O log
do Node, a saída dos comandos e os detalhes de auditoria são capturados e
conferidos sem nome, e-mail, telefone, senha, token, segredo do 2FA nem
conteúdo de e-mail; as credenciais do `imap_falso.py` são as do próprio
servidor de teste e nunca vão para log.

---

## 8. Colunas lidas e gravadas

Para o levantamento único de privilégios (etapa 11). "L" = lida, "G" = gravada.

| Tabela               | Colunas                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`              | L: `id`, `name`, `username`, `email`, `phone`, `is_admin`, `active`, `auth_source`, `moodle_user_id`, `password_hash`, `two_factor_secret`, `two_factor_enabled`, `force_password_change`, `password_changed_at`. G (conta comum, pela visão ou na criação): `name`, `username`, `email`, `phone`, `password_hash`, `force_password_change`, `password_changed_at`, `active`, `two_factor_secret`, `two_factor_enabled`. G (só o comando): as mesmas e `is_admin` |
| `user_groups`        | L/G: `id`, `name`, `description`                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `user_group_members` | L/G: `group_id`, `user_id`                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `permission_grants`  | L: `subject_type`, `subject_id`, `module_slug`, `perm_key`, `allowed`. G: as mesmas e `granted_by` (INSERT, DELETE)                                                                                                                                                                                                                                                                                                                                               |
| `modules`            | L: `slug`, `label`, `custom_icon`, `sort_order`, `active`, `show_in_topbar` (e `name`, `icon` para o selo "arquivos ausentes"). G: `slug`, `name`, `icon`, `label`, `custom_icon`, `sort_order`, `active`, `show_in_topbar`                                                                                                                                                                                                                                       |
| `settings`           | L: `org_name`, `default_hospital_id`, `notifications.*`, `cleanup.*`, `mail.*`, `mail.layout.*`, `mail.inbox.*`, `cron.executor`, `tarefas.*`, `brand.name` (emissor do 2FA). G (pela visão): §3.7                                                                                                                                                                                                                                                                |
| `password_resets`    | L: `id`, `user_id`, `expires_at`, `used_at` (pelo `token_hash`). G: `user_id`, `token_hash`, `expires_at` (INSERT), `used_at`                                                                                                                                                                                                                                                                                                                                     |
| `mail_tests`         | L/G: todas (é a tabela do teste)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `mail_queue`         | L: `id`, `to_email`, `subject`, `status`, `attempts`, `error_code`, `last_error`, `delivery`, `is_test`, `created_at` (a tela da fila); G: pelo núcleo (`enfileirar`, `processarFila`, `reenfileirarFalhas`)                                                                                                                                                                                                                                                      |
| `audit_log`          | G: as ações desta etapa (INSERT); L: já portado (a tela de auditoria e a atividade recente)                                                                                                                                                                                                                                                                                                                                                                       |
| `login_attempts`     | L/G: as chaves `senha:<id>` (já) e `conf2fa:<id>` (nova)                                                                                                                                                                                                                                                                                                                                                                                                          |
| `schema_migrations`  | L: `filename`, `applied_at` (a tela); G: só o comando (`filename`, `applied_at`, `notes`)                                                                                                                                                                                                                                                                                                                                                                         |
| `notifications`      | L: contagem de não lidas (checkup)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `user_module_access` | nenhuma (DA3)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `information_schema` | L: tabelas, motor, collation e tamanho (checkup)                                                                                                                                                                                                                                                                                                                                                                                                                  |

---

## 9. Contratos Zod

`packages/shared/src/administracao/`, exportados pelo `index.ts` do
`@unificar/shared` como o namespace `Administracao` (`import { Administracao }
from '@unificar/shared'`), pelo mesmo motivo de `Nucleo` e `Documentos`. Os
campos, padrões e códigos do e-mail, da casca, da fila e da limpeza não são
repetidos: vêm de `Nucleo` (etapa 1).

| Arquivo            | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `comum.ts`         | `ParamIdUsuario`, `ParamIdGrupo`, `Pagina` (genérico paginado), `LIMITES_CONTA` (150, 100, 190, 40), `CampoTexto` (barreira de abuso), `NivelVerificacao`, `ItemVerificacao`, `RespostaComAviso`, `OrigemConta`, `rawurlencodePhp`, `cortarCaracteres` (o `mb_substr`), `tamanhoEmCaracteres`                                                                                                                                                                                                                                                                                                                                        |
| `conta.ts`         | `VALIDADE_REDEFINICAO_MIN`, `TOKEN_REDEFINICAO`, `tokenRedefinicaoValido`, `LIMITES_RECUPERACAO`, `ehEmailSubstituto`, `PedidoRecuperacao`, `RespostaRecuperacao`, `RedefinicaoSenha`, `corpoEmailRecuperacao` (AD4), `linkRedefinicao` (XA2), `Perfil`, `AcessoDoModulo`, `GravacaoPerfil`, `problemaNoPerfil`, `limparPerfil`, `EstadoSeguranca`, `ConfiguracaoDoisFatores`, `CodigoDoisFatores`, `codigoDoisFatores`, `uriOtpauth` (AD17), `LIMITE_CODIGO_2FA`, `DETALHES_2FA_ATIVADO`                                                                                                                                            |
| `usuarios.ts`      | `USUARIOS_POR_PAGINA`, `FiltroUsuarios`, `LinhaUsuario`, `PaginaUsuarios`, `FormularioUsuario`, `NovoUsuario`, `EdicaoUsuario`, `UsuarioGravado`, `problemaAntesDaDuplicidade` (as recusas de AD30 na ordem do PHP), `problemaDepoisDaDuplicidade` (a senha inicial e as de XA10), `detalhesDaEdicao` (XA11)                                                                                                                                                                                                                                                                                                                         |
| `permissoes.ts`    | `ChavesPorModulo`, `FichaPermissoes`, `GravacaoFicha`, `ResultadoFicha`, `desejadoDaFicha` (o diff de AD39), `registrosDoUsuario` (AD40), `mudancasDoModulo` (AD41), `ListaGrupos`, `FormularioGrupo`, `GravacaoGrupo`, `ResultadoGrupo`, `diferencaDeMembros` (XA12)                                                                                                                                                                                                                                                                                                                                                                |
| `modulos.ts`       | `LinhaModuloAdmin`, `ListaModulosAdmin`, `EntradaModulo`, `GravacaoModulos`, `ICONE_PROPRIO`, `normalizarModulo` (AD50)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `visaoGeral.ts`    | `VisaoGeral`, `AbaPainel`, `PainelModulo`, `PainelDaPessoa`, `abasAlcancaveis` (AD55)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `configuracoes.ts` | `Configuracoes`, `GravacaoGeral`, `normalizarGeral` (AD58), `GravacaoLimpeza`, `normalizarLimpeza` (AD60), `CHAVES_HTTPS_INTOCADAS` (XA15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `email.ts`         | `ABAS_EMAIL`, `OrigemCampo`, `ConfiguracaoEmailTela`, `GravacaoEmail`, `limparCampoEmail`, `normalizarCampoEmail` (AD67), `CAMINHOS_TESTE`, `caminhoDoTeste`, `TESTE_ENTREGA`, `PedidoTesteEntrega`, `ResultadoTesteEntrega`, `LinhaTeste`, `HistoricoTestes`, `DetalheTeste`, `DICAS_TESTE_ENTREGA` (AD74), `TelaFila`, `PROCESSAR_AGORA_TETO_S`, `Diagnostico`, `ItensDiagnostico`, `PADROES_CAIXA`, `normalizarCampoCaixa` e `portaPadraoCaixa` (AD86), `ResultadoTesteCaixa`, `DICAS_CAIXA` (AD89), `mensagemDoCiclo`, `LayoutEmailTela`, `GravacaoLayoutEmail`, `PARES_CONTRASTE_CASCA`, `ResultadoLayoutEmail`, `PREVIA_CASCA` |
| `migracoes.ts`     | `CODIGOS_TOLERADOS`, `erroToleradoNaMigracao`, `notaDaMigracao`, `NOTA_INSTALACAO`, `trechoDoComando`, `ordemNatural`, `ArquivoMigracao`, `EstadoMigracoes`, `COMANDO_APLICAR` (o `dividirSql` fica na API, com o diferencial contra `Migrations::split`)                                                                                                                                                                                                                                                                                                                                                                            |
| `checkup.ts`       | `GRUPOS_CHECKUP`, `Checkup`, `LIMITES_CHECKUP`, `resumoDoCheckup` (os textos de `C/admin.php:1597-1614`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `backup.ts`        | `EstadoBackup` (o `estado.json` de §3.4), `StatusBackup`, `nivelDoBackup`, `FILA_NA_RESTAURACAO`, `erroDaRestauracao`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `mensagens.ts`     | `MENSAGENS_ADMINISTRACAO`: os textos exatos de §2 que chegam à tela, e os novos das divergências (marcados "novo")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Testes desta etapa: `packages/shared/test/administracao.test.ts`. As regras
puras são conferidas contra um gabarito gerado pelo PHP 8.4 de verdade
(`packages/shared/test/gabaritos/administracao.php`, que chama
`Totp::provisioningUri`, `MailInbox::normalize` e `defaultPort` e as mesmas
expressões de `MailConfig::save`, de Módulos, de Configurações e do diff da
ficha, gravando `administracao.php84.json`): 395 casos. O gabarito já pegou um
detalhe que a leitura deixou passar: a caixa "0" vira "INBOX" (o `?:` do
PHP trata "0" como falso). O resto (recusas, tetos, resumo do checkup,
migrações, backup) com casos escritos a partir do código. O diferencial
contra o PHP rodando, com o banco, vem na etapa da API (§7.1).

---

## 10. Schema Drizzle

`packages/db/src/schema/nucleo.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php
unificar_adm3_espec --recriar`):

| Tabela               | Situação     | Lida/gravada por                                        |
| -------------------- | ------------ | ------------------------------------------------------- |
| `users`              | já declarada | conta, usuários, recuperação, 2FA, Visão geral          |
| `user_groups`        | já declarada | grupos, perfil, lista de usuários                       |
| `user_group_members` | já declarada | grupos, usuários, ficha                                 |
| `permission_grants`  | já declarada | ficha, grupos, Moodle                                   |
| `modules`            | já declarada | módulos, menu                                           |
| `settings`           | já declarada | configurações, e-mail, caixa, layout                    |
| `password_resets`    | já declarada | recuperação (agora lida e gravada)                      |
| `mail_tests`         | já declarada | teste de entrega e histórico (agora lida e gravada)     |
| `mail_queue`         | já declarada | fila (tela)                                             |
| `audit_log`          | já declarada | gravação                                                |
| `login_attempts`     | já declarada | limite `conf2fa`                                        |
| `schema_migrations`  | **nova**     | atualizações de banco (leitura na API; o comando grava) |

`schema_migrations`: `filename VARCHAR(150)` chave primária, `applied_at
DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`, `notes TEXT` (conferido contra o
`information_schema` de `unificar_adm3_espec` no `schema-confere.test.ts`:
colunas, tipos, nulidade, padrões e índices).
`user_module_access` **não** entra (DA3). Toda tabela nova do schema tem
linha em `deploy/vps/mariadb/webapp-privilegios.txt` (`schema_migrations`
com `-` nesta etapa: a API ainda não a lê), como exige o
`usuario-do-banco.test.ts`.

---

## 11. Dependências

| Pacote             | Versão  | Onde       | Por quê                                                                       |
| ------------------ | ------- | ---------- | ----------------------------------------------------------------------------- |
| `qrcode-generator` | `1.4.4` | `apps/web` | o QR do 2FA desenhado no navegador (AD15), o mesmo gerador que o PHP já serve |

Decisão da etapa Web (23/12/2026): o QR do 2FA usa o pacote
`qrcode-generator@1.4.4` do npm, instalado com o pnpm na versão exata. É o
**mesmo arquivo** que o PHP serve em
`assets/core/vendor/qrcode-generator-1.4.4/qrcode.js` (o mesmo sha256), licença
MIT, publicado em 2019 (muito mais de duas semanas), sem dependências; o
desenho em SVG segue o `assets/core/twofa-qr.js` (margem 4, escala para
~180 px, `crispEdges`). Nada sai para outro endereço: o e2e escuta a rede da
página e confere. Copiar o arquivo para dentro de `apps/web` seria o mesmo
código sem a conferência de integridade do lockfile.

Nenhuma outra dependência: o cliente IMAP/POP3 de diagnóstico é próprio
(`node:net`/`node:tls`), pelo mesmo motivo do SMTP (códigos e textos do PHP);
o DNS é o `node:dns` (`Resolver` com `timeout` e `tries`); a conferência de
rede interna usa `node:net` (`BlockList`), como os IPs isentos do login.

---

## 12. Pendências e encaixes

- ~~**Texto que ainda manda ao PHP**: `MENSAGENS_SENHA.administrador`~~ —
  trocado na etapa da API: o mesmo texto de
  `MENSAGENS_ADMINISTRACAO.contaDeAdministrador` (DA2), que manda ao comando
  `unificar-contas` (conferido em `packages/shared/test/administracao.test.ts`).
- **Decisões do dono** (§4): DA1, DA2, DA3, DA4, DA5 e DA6 confirmadas ou
  trocadas; a DA7 (prazos de guarda gravados pelo Node, XA37) pendente,
  logo abaixo; o destaque de PDA1 para o PHP em produção (§6).
- **Ordem com as outras frentes**: a inversão do catálogo (AD119) é o último
  passo da etapa (fechamento), porque as etapas 2, 4 e seguintes podem
  regenerar o `catalogo.gerado.ts` em paralelo; depois dela, quem acrescenta
  permissão edita o `catalogo.ts` e o `module.php` juntos (o conferidor falha
  se divergirem).
- **Prazos de guarda gravados pelo Node (DA7, XA37; revisão da junção,
  rev3-08)** — para o dono decidir. No núcleo (vc-seg-03 da correção das
  correções), o usuário do banco do Node não gravava os prazos da limpeza: as
  visões "vencidas" (auditoria, fila, histórico dos Documentos) enxergavam só
  o que o prazo gravado pelo PHP mandava, e o Node não alargava a própria
  visão. Com a tela de Limpeza do app (etapa 3), a visão de configurações
  passou a aceitar `cleanup.*_days`; o risco é de quem obtém as credenciais
  SQL do Node (um Node invadido): ele liga a limpeza do histórico de
  Documentos (padrão 0, nunca apagar — a prova de quem alterou o documento)
  e encurta a auditoria de 365 para 90 dias, e a limpeza seguinte apaga o que
  passou disso. Nunca abaixo do piso (90 dias na auditoria, 7 na fila, 365 no
  histórico), que fica na visão. As opções: **(a)** manter como está (o
  alcance do administrador na tela, como no PHP); **(b)** restringir: a
  visão aceita do Node só valores que não encurtam a guarda
  (`cleanup.audit_days` 0 ou 365 ou mais; `cleanup.doc_history_days` só 0;
  os outros prazos como hoje), a tela recusa o resto com um aviso e encurtar
  passa a ser feito pelo operador no servidor (SQL como root ou um comando
  novo, como o `unificar-contas` para as contas de administrador). A
  recomendação desta etapa é (b), antes da virada; até a decisão vale (a).
- **Visões e trava de e-mail**: com `MAIL_LOCK=0`, a visão de configurações
  passa a deixar o Node gravar o servidor SMTP (§3.7); um Node invadido poderia
  redirecionar os e-mails (inclusive os de recuperação). A recomendação para
  a produção é `MAIL_LOCK=1` com os `MAIL_*` no `webapp.env`, o que mantém a
  visão sem as chaves do SMTP (fica para o dono junto com DA5).
- **Meu espaço (etapa 8)**: o cliente IMAP completo (`N/ImapCliente.php`)
  reusa a trava de rede (AD87) e o cliente de diagnóstico desta etapa como
  base.
- **Aparência (etapa 4)**: as posições do menu (AD27) e os padrões do
  tradutor (AD120) ficam reservados; a regra de contraste da casca
  (`Tokens::contrastReport`) é a mesma do porte da Aparência — a etapa que
  chegar primeiro a escreve no pacote compartilhado.
- **Etapa 11**: o agendamento diário do `smoke-test --raiz` (o arquivo de
  resultado que o checkup lê e as contas de DDL e das contas de
  administrador foram preparados na publicação, §15); os gabaritos
  congelados destes diferenciais; o conferidor do catálogo congelado.
- ~~**Roteiro dos testadores** (`docs/roteiro-de-testes/administracao.md` e
  `acesso.md`): reescritos para o app no fechamento desta etapa, mantendo os
  códigos.~~ — reescritos e executados na etapa Integrar
  ([`roteiro-administracao.md`](roteiro-administracao.md), §16.3); a troca
  dos arquivos do roteiro do portal é da etapa 11.

---

## 13. Estado no servidor (etapa API, 22/12/2026)

O servidor da etapa 3 está no Node (as telas são da etapa Web). Cada
requisito, com o estado **no servidor** e onde está a prova:

- **feito** — rota, serviço ou comando no Node, com teste;
- **feito, tela** — o servidor entrega os dados; o resto é da etapa Web;
- **só tela** — não há servidor a fazer (texto, navegação, componente);
- **pendente** — o que falta, com a etapa que o faz.

Os testes desta etapa (todos em `apps/api/test/`):

| Arquivo                                     | O que confere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `diferencial/admin-calculos.test.ts`        | `Migrations::split` × `dividirSql` em todo `.sql` do repositório, num corpus de bordas e em 400 scripts sorteados; painéis (`module.php` × `PAINEIS_DOS_MODULOS`); URI e código do 2FA; `Tokens::contrastReport`; a **rotina** `scripts/migrate.php` × `migracoes` em duas cópias do mesmo banco (saída, `schema_migrations`, colunas e conteúdo de cada tabela linha a linha por CRC32, `--status`, `--mark-all`); a **higiene da restauração** (`restaurar-higiene.sql` × `BackupRestore::higieneProducao`) nos três modos da fila, em duas cópias |
| `diferencial/admin-gestos.test.ts`          | O mesmo gesto pela tela do PHP (`php -S`) e pela rota do Node, em registros gêmeos no mesmo banco, comparados linha a linha: criar e editar usuário (corpus de recusas), ficha (diff sobre o efetivo, detalhes e avisos), grupo, módulos, configurações gerais, prazos da limpeza, `mail_save`, perfil, recuperação; **nos dois sentidos**: o token criado pelo Node redefine no PHP e o do formato do PHP no Node, a senha gravada por um entra no outro, o 2FA ativado no Node vale no login do PHP                                                |
| `diferencial/nucleo-tradutor.test.ts`       | Os padrões do AD120 (conta e Administração), nenhum destino fora do domínio, o token de redefinição só no fragmento                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `integracao/administracao.test.ts`          | Matriz de acesso das 45 rotas `/admin/*` (anônimo 401, comum 403 com a mensagem do núcleo, gestor de painel 403, CSRF 403), `/auth/me` (painéis, migrações pendentes), usuários, ficha, grupos (XA12), módulos (XA14), configurações, limpeza (409 sem backup), visão geral, checkup, backup, log sem dado pessoal                                                                                                                                                                                                                                   |
| `integracao/conta-administracao.test.ts`    | Recuperação (mesma resposta, trabalho depois da resposta, limites por IP e por conta, token, redefinição, sessões derrubadas, auditoria), perfil, 2FA (preso à sessão, anti-replay, `conf2fa`), Moodle falso (`MOODLE_DEFAULT_ACCESS`, senha local de conta só do Moodle: XA7), log sem dado pessoal                                                                                                                                                                                                                                                 |
| `integracao/administracao-email.test.ts`    | Configuração (normalização, origens, devolver ao arquivo), trava de rede (com e sem exceção; em produção sempre), teste de entrega pelo SMTP falso (corpo sem IP, auditoria, limite), fila (processar com a trava, reenfileirar, canceladas pela restauração), diagnóstico, layout e prévia (CSP), recebimento contra o `scripts/imap_falso.py` e uma porta que cala                                                                                                                                                                                 |
| `integracao/administracao-comandos.test.ts` | `migracoes` num processo à parte numa cópia do banco (sem a conta de DDL, uso inválido, tolerados, para no erro sem marcar, trava ocupada, `--marcar-todas`, auditoria como o PHP) e `contas` (cada subcomando, último administrador, senha só do terminal, auditoria com a origem, sessões derrubadas, saída sem nome, e-mail nem telefone)                                                                                                                                                                                                         |

| Requisito    | Estado no servidor | Onde (código) / observação                                                                                                                                                                                                                               |
| ------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AD1, AD2     | só tela            | o link e a tela "Recuperar senha" são da etapa Web; o endereço antigo leva a `/esqueci-senha` (AD120)                                                                                                                                                    |
| AD3, AD4     | feito              | `rotas/recuperacao.ts`, `nucleo/recuperacao.ts` (XA1: resposta igual e imediata, e-mail para o e-mail **gravado** da conta — o PHP mandava para o digitado, igual na comparação do banco; pela fila só com o Node como executor, na hora com o PHP: §19) |
| AD5          | feito, tela        | o token vem do fragmento; formato errado responde como expirado                                                                                                                                                                                          |
| AD6          | feito              | `redefinirSenha` (XA4), transação com `password_changed_at` e os outros pedidos invalidados; sessões derrubadas                                                                                                                                          |
| AD7          | feito              | já era do núcleo (alvo `password_resets` da limpeza)                                                                                                                                                                                                     |
| AD8–AD10     | feito              | `rotasDoPerfil` em `rotas/conta.ts`: `GET/PUT /conta/perfil` com "Meus acessos" (XA5, XA6)                                                                                                                                                               |
| AD11, AD12   | feito              | `GET /conta/seguranca`; `POST /auth/senha` com o gravador e a conta só do Moodle conferida no Moodle (XA7)                                                                                                                                               |
| AD13–AD15    | feito, tela        | os três estados saem de `GET /conta/seguranca` e do segredo em configuração                                                                                                                                                                              |
| AD16–AD20    | feito              | `nucleo/doisFatores.ts`: segredo em configuração no Redis preso à sessão (10 min), URI igual à do PHP, `conf2fa`, anti-replay (XA8); segredo em claro (DA6)                                                                                              |
| AD21         | feito              | já portado (entrada)                                                                                                                                                                                                                                     |
| AD22–AD25    | só tela            | já existia no app (`web/src/sessao.ts`)                                                                                                                                                                                                                  |
| AD26         | feito              | `config.perm: ADMIN_GLOBAL` em toda rota `/admin/*` (matriz de acesso)                                                                                                                                                                                   |
| AD27         | só tela            | menu da Administração                                                                                                                                                                                                                                    |
| AD28–AD34    | feito              | `admin/usuarios.ts`, `rotas/admin/contas.ts` (XA9, XA10, XA11; PDA5, PDA6 corrigidos no Node); sessões derrubadas na hora                                                                                                                                |
| AD35         | feito              | `GravadorDeContas` (`nucleo/contas.ts`): pela visão em produção, administrador recusado com a mensagem do comando (DA2)                                                                                                                                  |
| AD36–AD43    | feito              | `admin/fichaPermissoes.ts`: o diff sobre o efetivo de agora, `setUserGrants`, detalhes e avisos iguais aos do PHP (diferencial)                                                                                                                          |
| AD44–AD47    | feito              | `admin/fichaPermissoes.ts` (grupos, XA12, XA13; tetos de 100/255 com as mensagens novas)                                                                                                                                                                 |
| AD48–AD50    | feito              | `admin/modulos.ts` (XA14: o GET não grava; a linha que falta é criada ao salvar)                                                                                                                                                                         |
| AD51–AD53    | feito              | `admin/visaoGeral.ts` (`GET /admin/visao-geral`)                                                                                                                                                                                                         |
| AD54–AD56    | feito              | `admin/paineis.ts`, `PAINEIS_DOS_MODULOS` (shared) conferido contra os `module.php`; `paineis` no `/auth/me`; aba sem permissão declarada só para o admin global, como o PHP                                                                             |
| AD57–AD61    | feito              | `admin/configuracoes.ts`, `rotas/admin/sistema.ts` (XA15; XA16: limpeza com a trava e o backup do dia)                                                                                                                                                   |
| AD62, AD63   | feito, tela        | os cartões de status saem de `GET /admin/configuracoes` (o token do Moodle nunca sai)                                                                                                                                                                    |
| AD64         | feito              | §3.5; as variáveis novas no `config.ts` e no `deploy/vps/webapp/webapp.env.modelo` (`MOODLE_DEFAULT_ACCESS`, `MAIL_DKIM_SELECTOR`, `EMAIL_REDES_PERMITIDAS`, `RECUPERACAO_*`)                                                                            |
| AD65–AD68    | feito              | `admin/email/configuracao.ts` (`MAIL_LOCK` 409, origens, cifra, devolver ao arquivo)                                                                                                                                                                     |
| AD69–AD74    | feito              | `executarTeste`, histórico e expurgo (XA18, XA19; o limite de 12 com `GET_LOCK`, PDA19)                                                                                                                                                                  |
| AD75–AD78    | feito              | `telaDaFila`, processar com a trava da tarefa e teto de 60 s (XA20), reenfileirar; o endereço antigo pelo tradutor                                                                                                                                       |
| AD79–AD83    | feito              | `admin/email/diagnostico.ts` (XA21; DNS e portas com a trava de rede)                                                                                                                                                                                    |
| AD84–AD89    | feito              | `admin/email/caixa.ts` (cliente IMAP/POP3 de linha, XA22; `enabled` sempre "0", PDA17)                                                                                                                                                                   |
| AD87         | feito              | `nucleo/email/redeSegura.ts` (núcleo): ligada sempre em produção; fora dela, só com `EMAIL_TRAVA_REDE=1` (os testes usam SMTP em 127.0.0.1)                                                                                                              |
| AD90–AD92    | feito              | layout, contraste igual ao `Tokens::contrastReport`, prévia com a CSP do XA23                                                                                                                                                                            |
| AD93         | feito              | `GET /admin/migracoes` só lê (XA24)                                                                                                                                                                                                                      |
| AD94–AD99    | feito              | `admin/migracoes.ts` e o comando `migracoes.ts` (diferencial da rotina contra o `migrate.php`)                                                                                                                                                           |
| AD100        | feito              | `migracoesPendentes` no `/auth/me`, só para o admin, guardado 5 min no Redis                                                                                                                                                                             |
| AD101        | feito              | a mesma saída do `scripts/migrate.php` (diferencial)                                                                                                                                                                                                     |
| AD102        | pendente           | `--marcar-todas` existe; o instalador como etapa do `provisionar.sh` e o atalho `unificar-migrar` são da publicação da etapa 3                                                                                                                           |
| AD103, AD104 | feito              | `admin/checkup.ts` (seis grupos; nunca mostra erro cru; lê o resultado do smoke em `SMOKE_ESTADO`)                                                                                                                                                       |
| AD105        | só tela            | não portado (DA1)                                                                                                                                                                                                                                        |
| AD106        | feito              | `admin/backup.ts` lê o `estado.json` de `BACKUP_ESTADO`; **pendente** na publicação: o `backup.sh`, o `--conferir` e o `restaurar-ensaio.sh` gravarem esse arquivo                                                                                       |
| AD107        | parcial            | a higiene é o SQL versionado `deploy/vps/restaurar-higiene.sql` (diferencial contra o PHP, três modos); **pendente** na publicação: o `restaurar.sh` (`unificar-restaurar`: restic, dump de segurança, carga, arquivos, limpeza do Redis, confirmação)   |
| AD108        | só tela            | o texto de como restaurar os pacotes antigos (a época do PHP já derruba as sessões do Node)                                                                                                                                                              |
| AD109, AD110 | feito              | já portados (sessão e limpeza do núcleo)                                                                                                                                                                                                                 |
| AD111        | feito              | a nota de retenção sai da tela de Configurações (nada no servidor)                                                                                                                                                                                       |
| AD112        | feito              | a fila conta as canceladas pela restauração (`canceladasPelaRestauracao`)                                                                                                                                                                                |
| AD113        | feito              | o gravador pela visão recusa conta de administrador; o banco garante (visão intocada)                                                                                                                                                                    |
| AD114        | feito              | o comando `contas.ts` (`dist/contas.js`); **pendente** na publicação: o atalho `unificar-contas`, o `/etc/unificar/contas.env` e a conta do MariaDB dele                                                                                                 |
| AD115, AD116 | feito              | `gravacaoDeAdminBloqueada` no formulário; a lista mostra os administradores                                                                                                                                                                              |
| AD117        | feito              | o `GravadorDeContas` (três modos); a rota da opção (a), `PUT /admin/usuarios/:id/credenciais-de-admin`, **não** está registrada (desligada por padrão, como §3.1)                                                                                        |
| AD118        | feito              | `nucleo/acessosPadrao.ts` e `provisionarDoMoodle` (DA3); conferido pelo Moodle falso; o diferencial com o `migrate_role_grants.php` do PHP ficou pendente                                                                                                |
| AD119        | parcial            | as abas dos painéis já no TypeScript e conferidas contra os `module.php`; a inversão do catálogo (`catalogo.ts` + `pnpm conferir:catalogo`) fica para o fechamento (§12)                                                                                 |
| AD120        | feito              | `mapaDaAdministracao` e os padrões de `m=auth` no `nucleo/tradutor.ts`                                                                                                                                                                                   |
| AD121        | feito              | nenhuma rotina nova; as telas leem o registro das tarefas do núcleo                                                                                                                                                                                      |

**Decisões do dono aplicadas por padrão (§4), como ficaram no código** — cada
uma fácil de trocar, no ponto indicado:

- **DA1** (backup não portado): a tela só lê `BACKUP_ESTADO`; trocar é
  escrever as rotas de backup sobre o restic, sem mexer no resto.
- **DA2** (visão de contas sem administradores): o `GravadorDeContas` da API
  é escolhido por `DB_CONTAS_PELA_VISAO`; a opção (a) é trocar o gravador e
  registrar a rota de §3.1. O texto da recusa manda ao `unificar-contas`.
- **DA3** (acessos padrão do Moodle em micropermissões):
  `MOODLE_DEFAULT_ACCESS` vazio por padrão; o efeito antigo
  (`user_module_access`) não é gravado.
- **DA4** (teto de 12 h): intocado (`SESSION_MAX_SECONDS`).
- **DA5** (bloco do arquivo e `MAIL_LOCK`): `MAIL_*` e `MAIL_LOCK` no
  `webapp.env`; com a trava, a gravação pela tela responde 409.
- **DA6** (segredo do 2FA em claro): `nucleo/doisFatores.ts` e o comando
  `2fa-ligar` gravam em claro, como o PHP lê — formato que vale até a virada;
  depois dela, a cifra do ADR 0002 pode entrar só no Node (revisão de
  23/12/2026).

**Decisões técnicas desta etapa** (além das de §4): a trava de rede (XA17)
fica sempre ligada em produção e, fora dela, só com `EMAIL_TRAVA_REDE=1`; o
teto do nome de grupo (100) e da descrição (255) responde 400 com as
mensagens novas em vez do erro do `sql_mode` estrito; o comando
`migracoes` audita `migrations.apply` como a tela do PHP fazia (o
`scripts/migrate.php` não auditava); a recuperação manda ao e-mail gravado.

**Defeitos do PHP achados nesta etapa:** nenhum novo além de §6. O teste da
higiene da restauração achou um defeito **no SQL novo** (sem `SET NAMES`, o
cliente `mariadb` com o padrão latin1 gravaria o texto da fila em
mojibake), corrigido antes de entrar.

**Pendências desta etapa** (para a publicação da etapa 3 e o fechamento):

- publicação (`deploy/vps`): `restaurar.sh`, o `estado.json` nos scripts de
  backup, os atalhos `unificar-migrar` e `unificar-contas` com as contas do
  MariaDB e os `.env` de root, `MIGRACOES_DIR`/`BACKUP_ESTADO`/`SMOKE_ESTADO`
  no modelo, a saída de rede da API para o SMTP e o IMAP (§3.7) e o
  `usuario-do-banco.test.ts` ampliado com os GRANT e as visões desta etapa;
- diferenciais que ficaram de fora: a lista de usuários do PHP (até 500,
  com busca) × as páginas do Node; a ficha com o gerador sorteado (um
  cenário completo está no `admin-gestos`); o teste de entrega e o de
  recebimento rodados pelo PHP contra o mesmo SMTP falso e o mesmo
  `imap_falso.py`; o `default_access` do PHP com o `migrate_role_grants.php`;
- AD119 no fechamento; a rota da opção (a) do AD117 só se o dono escolher.

---

## 14. Estado na web (etapa Web, 23/12/2026)

As telas da etapa 3 estão no app (`apps/web`), sobre o servidor de §13. Cada
requisito com o estado **na web**:

- **feito** — tela no app, com e2e;
- **feito, servidor** — não há tela (o servidor faz tudo, §13);
- **pendente** — o que falta, com a etapa que o faz.

### 14.1 Telas e onde estão

| Rota (`/app/...`)                              | Arquivo em `apps/web/src/`                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `/esqueci-senha`, `/redefinir-senha#token=…`   | `paginas/conta/Recuperacao.tsx` (fora do shell, `componentes/TelaAvulsa.tsx`)    |
| `/entrar` (link "Esqueci minha senha", avisos) | `paginas/Entrar.tsx`                                                             |
| `/perfil`                                      | `paginas/conta/Perfil.tsx` (com "Meus acessos")                                  |
| `/perfil/seguranca`                            | `paginas/conta/Seguranca.tsx`, QR em `componentes/QrCode.tsx`                    |
| `/admin` (Visão geral)                         | `paginas/admin/VisaoGeral.tsx` (números, alerta da fila, cartões dos painéis)    |
| `/admin/usuarios`, `/novo`, `/:id`             | `paginas/admin/Usuarios.tsx`                                                     |
| `/admin/usuarios/:id/permissoes`               | `paginas/admin/FichaPermissoes.tsx`, árvore em `ArvoreDePermissoes.tsx`          |
| `/admin/grupos`, `/novo`, `/:id`               | `paginas/admin/Grupos.tsx`                                                       |
| `/admin/modulos`                               | `paginas/admin/Modulos.tsx`                                                      |
| `/admin/configuracoes`                         | `paginas/admin/Configuracoes.tsx` (geral, limpeza, status do e-mail e do Moodle) |
| `/admin/atualizacoes`, `/checkup`, `/backup`   | `paginas/admin/Sistema.tsx`                                                      |
| `/admin/email` e as seis abas                  | `paginas/admin/email/` (`rotas.tsx` monta a moldura e as abas)                   |
| `/admin/<slug>/<aba>` (painéis)                | `paginas/admin/paineis.tsx` (moldura genérica; Documentos a usa)                 |
| menu da Administração e do usuário, aviso      | `menus.ts`, `componentes/Shell.tsx`                                              |

O acesso à área do admin global é conferido numa rota-moldura
(`paginas/admin/comum.tsx`, `AreaDoAdmin`): quem não é admin global vê
"Acesso negado" com a mensagem do núcleo antes de qualquer pedido à API, e a
API recusa do mesmo jeito (matriz de §13). Toda tela tem carregando, erro e
vazio (`Carregando`, `FalhaAoCarregar`, as listas vazias com o texto do PHP).

### 14.2 Requisitos

| Requisito    | Na web                                                                                                  | Observação                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| AD1, AD2     | feito                                                                                                   | link no login e tela "Recuperar senha"                                                                                                               |
| AD3, AD4     | feito                                                                                                   | a mesma resposta para quem existe e quem não existe, de volta ao login com o aviso                                                                   |
| AD5, AD6     | feito                                                                                                   | token só no fragmento; divergência na tela; link usado ou vencido volta a "Recuperar senha" com o aviso                                              |
| AD7          | feito, servidor                                                                                         | limpeza do núcleo                                                                                                                                    |
| AD8–AD10     | feito                                                                                                   | perfil com recusa na tela sem perder o digitado; "Meus acessos" por módulo e os grupos                                                               |
| AD11, AD12   | feito                                                                                                   | "Senha atual" sempre pedida fora da troca obrigatória; "(a do Moodle)" na conta só do Moodle (XA7)                                                   |
| AD13–AD20    | feito                                                                                                   | três estados do 2FA; chave e QR desenhados no navegador; código errado; configuração vencida pede de novo                                            |
| AD21–AD25    | feito                                                                                                   | já existiam (entrada, volta ao endereço, sessão)                                                                                                     |
| AD26, AD27   | feito                                                                                                   | área do admin global e menu na ordem do `admin_sidebar` (sem Aparência e Assistente, que são das etapas 4 e 8)                                       |
| AD28–AD35    | feito                                                                                                   | lista paginada com busca no endereço, formulário, desativar com confirmação, a própria conta sem "Desativar", DA2 no formulário                      |
| AD36–AD43    | feito                                                                                                   | ficha: presets, "Marcar tudo", "Limpar", "todas", herdada de grupo, aviso de revogadas; grava só o que a tela mostrou (XA12)                         |
| AD44–AD47    | feito                                                                                                   | grupos com filtro de membros, árvore, excluir com confirmação                                                                                        |
| AD48–AD50    | feito                                                                                                   | módulos: nome no sistema, ícone, ordem, topo, ativo                                                                                                  |
| AD51–AD56    | feito                                                                                                   | visão geral com os números e o alerta da fila; moldura genérica dos painéis (só os que já têm tela no app entram no menu)                            |
| AD57–AD63    | feito                                                                                                   | configurações gerais, prazos, simular, "Limpar agora" (sem o backup do dia, só simula: XA16), status do e-mail e do Moodle                           |
| AD64         | feito, servidor                                                                                         | variáveis do `webapp.env`                                                                                                                            |
| AD65–AD68    | feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)                    | configuração do e-mail com a origem de cada campo, trava `MAIL_LOCK` (DA5), "Devolver ao arquivo"                                                    |
| AD69–AD74    | feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)                    | teste de entrega, detalhe com as etapas e a conversa mascarada, histórico                                                                            |
| AD75–AD78    | feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)                    | fila: números, "Processar agora", "Reenfileirar falhas", canceladas pela restauração                                                                 |
| AD79–AD83    | feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)                    | diagnóstico: este servidor, DNS e portas só sob clique                                                                                               |
| AD84–AD89    | feito; diferencial só do ciclo do AD88 (§18.2), o resto pendente (teste de recebimento pelo PHP, §17.4) | recebimento: caixa, testar (só o total, XA22), ciclo completo, esquecer a senha                                                                      |
| AD90–AD92    | feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)                    | layout com contraste e pré-visualização num quadro com a própria CSP (XA23)                                                                          |
| AD93–AD101   | feito                                                                                                   | atualizações (só leitura, o comando para o servidor) e o aviso do topo para o admin com o comando do servidor e o "Ver atualizações" (web2-02, XA24) |
| AD102        | pendente                                                                                                | publicação (§13)                                                                                                                                     |
| AD103, AD104 | feito                                                                                                   | checkup com o resumo e "Verificar de novo"                                                                                                           |
| AD105        | feito                                                                                                   | não portado (DA1): a tela de Backup explica o caminho pela linha de comando                                                                          |
| AD106        | feito                                                                                                   | status do backup pelo `estado.json`; sem ele, "Nenhum backup registrado neste servidor."                                                             |
| AD107, AD108 | feito                                                                                                   | o texto de como restaurar (`unificar-restaurar`, pacotes antigos pelo PHP); o comando é da publicação                                                |
| AD109–AD112  | feito                                                                                                   | a nota de retenção aponta para a tela de Backup; a fila conta as canceladas                                                                          |
| AD113–AD117  | feito                                                                                                   | formulário com a conta de administrador bloqueada quando o gravador recusa (DA2)                                                                     |
| AD118        | feito, servidor                                                                                         | DA3; sem diferencial com o `migrate_role_grants.php` (pendente, §17.4)                                                                               |
| AD119        | pendente                                                                                                | fechamento (§12)                                                                                                                                     |
| AD120        | feito, servidor                                                                                         | tradutor; o link do e-mail antigo cai em `/redefinir-senha#token=…`                                                                                  |
| AD121        | feito, servidor                                                                                         | nenhuma rotina nova                                                                                                                                  |

### 14.3 Decisões e divergências da web

Todas fáceis de mudar no ponto indicado; as do dono continuam **padrão a
confirmar pelo dono** (§4):

- **DA1–DA6 na tela:** Backup só mostra status e o caminho pela linha de
  comando (DA1); o formulário de usuário bloqueia a conta de administrador e
  a promoção quando o gravador recusa, com o texto que manda ao
  `unificar-contas` (DA2); o status do Moodle mostra os acessos padrão em
  micropermissões (DA3); o teto de 12 h não aparece em tela (DA4); a
  configuração de e-mail fala do `webapp.env` e do `MAIL_LOCK`, não do
  `config.php` (DA5, mensagens `emailTravado` e `emailDevolvido` em
  `packages/shared/src/administracao/mensagens.ts`); o 2FA continua com o
  segredo em claro (DA6, nada na tela).
- **Recusa do servidor fica na tela** com o que foi digitado (o PHP
  redirecionava e perdia o formulário); as senhas são limpas depois da
  recusa, como o PHP.
- **Lista de usuários paginada** com a busca no endereço (`?busca=`), XA9.
- **Painéis:** o menu, os cartões e o `podeAdministrar` contam só os painéis
  que já têm tela no app (`TELAS_DOS_PAINEIS` em `paginas/admin/paineis.tsx`);
  cada porte de módulo acrescenta o seu ali.
- **Menu do admin global:** "Aparência" e "Assistente (IA)" entram nas
  mesmas posições com as etapas 4 e 8.
- **Pré-visualização do layout por GET** (`/admin/email/layout/previa?valores=`,
  servidor em `rotas/admin/email.ts`, teste em
  `administracao-email.test.ts`): um quadro com `srcdoc` herdaria a CSP do
  app e recusaria o estilo do e-mail; o GET devolve a CSP própria do XA23
  sem estado no servidor.
- **QR do 2FA** pelo pacote `qrcode-generator@1.4.4` (§11).
- **Excluir grupo** sai do formulário antes de atualizar a lista (o grupo
  excluído não é buscado de novo).
- **Núcleo, sino pelo teclado** (`componentes/Sino.tsx`): a seta para baixo
  no sino já aberto deixava ligada a marca do "abrir pela seta"; a próxima
  resposta do feed (o pedido da abertura ou o poller) puxava o foco de volta
  ao primeiro item depois que a pessoa já tinha andado pelas setas. Agora a
  marca só vale para o menu que vai abrir. Regressão no
  `nucleo-notificacoes.spec.ts` (teste do teclado, com a resposta do feed
  atrasada de propósito): falha no build anterior e passa no atual.
- **Documentos, foco no estado do envio** (`paginas/documentos/Formulario.tsx`,
  fora do módulo desta etapa, achado pela rodada completa do e2e): o arquivo
  é lido antes de o envio começar (`await`), então o estado do envio entrava
  na tela fora do evento, e o `requestAnimationFrame` que pedia o foco podia
  rodar antes de o React desenhar o `<div>` — o foco ficava no `<body>` e o
  `web-12` caía de vez em quando com a máquina carregada. Agora o estado
  entra com `flushSync` e o foco vai em seguida. Regressão em
  `documentos-correcoes2.spec.ts` (o próximo quadro do navegador roda na hora,
  de propósito): falha no build anterior e passa no atual.

### 14.4 Testes (e2e com Playwright, build de produção)

| Arquivo (`apps/web/e2e/`)        | O que confere                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `administracao-conta.spec.ts`    | "Esqueci minha senha" do login até a redefinição (link lido da fila, recusa de divergência, senha antiga recusada, link usado de novo); perfil e "Meus acessos"; troca de senha; 2FA com QR local, login com o código e desativação (TOTP calculado no teste, nenhum pedido a outro endereço); celular e teclado |
| `administracao-usuarios.spec.ts` | perfis sem acesso (tela e API 403) e gestor de painel; criar conta e cair na ficha, preset, "todas", desmarcar, voltar e reabrir, busca, duplicado mantém o digitado; duas abas na ficha; trocar a senha derruba as sessões, desativar com confirmação; celular e teclado                                        |
| `administracao-sistema.spec.ts`  | grupos (filtro, membro, herdada na ficha, editar, excluir); módulos (o `/me` vê o desativado); configurações e limpeza recusada sem backup; visão geral, aviso de migração pendente e checkup; backup com e sem `estado.json`; celular                                                                           |
| `administracao-email.spec.ts`    | configuração pelo SMTP falso, teste de entrega e histórico, fila (processar e reenfileirar), portas, recebimento pelo `imap_falso.py` (senha colada), layout com a pré-visualização; leitor sem acesso; celular                                                                                                  |
| `apoio/administracao.ts`         | TOTP, IMAP de teste, `estado.json` do backup, cache do aviso de migrações (só a chave do prefixo do e2e), limpeza das contas e grupos criados pela tela, espera do foco no título antes de digitar (`esperarTituloFocado`)                                                                                       |

As contas novas do e2e (`apoio/contas.ts`): `admConta` (recuperação, perfil,
2FA), `admAlvo` (editada pelo admin) e `admGrupo` (o membro do grupo criado
pela tela, para não mexer na `semAcesso` que outros arquivos usam ao mesmo
tempo). A API do e2e recebe `MIGRACOES_DIR`
(as migrações do repositório) e `BACKUP_ESTADO` (um arquivo na pasta
temporária do e2e); o prefixo do Redis da API vai para os testes pela
variável `E2E_REDIS_PREFIX`. Em todos: console sem erro, nenhuma recusa de
CSP, celular de 390 px sem rolagem de lado.

**Testes exclusivos (núcleo do e2e).** A primeira rodada completa com
`--workers=2` desta etapa caiu em quatro testes de outros módulos, por
corrida entre arquivos, não por defeito das telas: o cron do PHP da
interoperação de Documentos notifica todos os gestores enquanto
`documentos-listas` conta as não lidas da Qualidade ("3 não lidas" no lugar
de 2); `intranet-permissoes` desativa a Intranet no meio do
`interoperacao-php` ("Módulo não encontrado ou desativado."); um envio de
outro arquivo cai na pasta que o `web-01` de `documentos-correcoes` conta; e
o sino acima. Os testes que mudam estado global ou contam o que é de todos
levam a tag `@exclusivo` (`apoio/exclusivo.ts`) e rodam no projeto
`exclusivos` do `playwright.config.ts`, depois de todos e um de cada vez:
os três de `administracao-sistema` que mexem em módulos, unidade padrão e
`schema_migrations`, o cron da interoperação, a contagem do sino de
Documentos, o `web-01` e os dois "módulo desativado" (Documentos e
Intranet); na segunda rodada, também os que contam a auditoria de todos (o
`seg-01` de `documentos-correcoes`, os dois `web-07` de
`documentos-correcoes2` e a atividade recente de `nucleo-auditoria`); na
rodada final, também os dois que desligam todos os layouts (o R20 de
`estados` e o `fid-08` de `documentos-correcoes2`), que desabilitavam o
"Escrever no sistema" do operador de `documentos-permissoes` aberto ao lado. O
mesmo par de falhas de Documentos aparece em rodadas de outras etapas sem as
telas desta. Filtrar um arquivo com teste exclusivo roda antes o projeto
`chromium` inteiro (dependência); `--no-deps` roda só o arquivo.

**Limpeza só do que é seu (etapa Deploy).** A rodada completa da etapa
Deploy caiu no teste de grupos de `administracao-sistema` ("Nenhum grupo
criado." na lista, logo depois de o grupo aparecer na ficha do membro): o
`afterAll` de `administracao-email`, que terminou no outro worker naquele
instante, chamava a limpeza geral (`limparAdministracao`), que apaga os
grupos "E2E ..." e as contas `e2e_tela_*` de **outros** arquivos. Agora o
`afterAll` do E-mail apaga só o que ele grava (`limparEmailDaAdministracao`:
`mail.*`, `mail_tests` e a fila das caixas fictícias), e a limpeza geral fica
só no `preparar.ts`, antes de tudo.

**Comparação com o PHP:** cada tela foi aberta lado a lado com o PHP rodando
no mesmo banco (capturas de 1280 px e 390 px); as diferenças que ficaram são
as de §14.3.

**Defeitos do PHP achados nesta etapa:** nenhum novo além de §6.

**Pendências da web:** nenhuma das telas desta etapa; o que falta é da
publicação (§13) e do fechamento (AD119).

---

## 15. Estado na publicação (etapa Deploy, 23/12/2026)

O que a etapa prepara em `deploy/vps/` para publicar a Conta e Administração,
**sem ligar nada em produção**: o executor das rotinas continua `php` (a
etapa não tem rotina própria, AD121: as tarefas são a `fila-email` e a
`limpeza` do núcleo, e os timers só ligam com `TAREFAS_NODE=1`). O passo a
passo do operador está no `deploy/vps/README.md` (§13, "Restaurar o banco de
produção", e §20, "Conta e Administração no servidor").

### 15.1 O que foi feito

| Peça                                | Onde                                                                                                                   | O que faz                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comando de migrações                | `deploy/vps/migrar.sh` → `/usr/local/sbin/unificar-migrar`                                                             | `--status`, `--aplicar` e `--marcar-todas` pelo `dist/migracoes.js` da versão publicada, como o usuário `unificar-cli`, com a conta de DDL (AD94–AD102). Nunca uma rota pública                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Instalador                          | `provisionar.sh --instalar` (etapa `instalar`; `instalar_banco_novo` do `lib/webapp.sh`)                               | O `install.php` do PHP como etapa do provisionamento (AD102): só em banco vazio; `schema.sql`, módulos e todas as migrações marcadas (nota `instalação`); a conta `admin` de exemplo fica sem senha                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Comando das contas de administrador | `deploy/vps/contas.sh` → `/usr/local/sbin/unificar-contas`                                                             | O `dist/contas.js` (AD114) como o `unificar-cli`, com a conta de `mariadb/contas-privilegios.txt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Contas do MariaDB do operador       | `webapp_contas_do_operador` (`lib/webapp.sh`), chamada pelo `provisionar.sh`                                           | `unificar_migracoes` (DDL sem `DROP`) e `unificar_contas` (só a lista dela); as senhas só em `/etc/unificar/migracoes.env` e `contas.env` (root, 0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Execução dos comandos               | `webapp_comando_operador` (`lib/webapp.sh`)                                                                            | Confere a versão (o comando existe no `dist/`), os arquivos (root, 0600) e o usuário; passa ao processo só as chaves que ele lê (banco, Redis, `MIGRACOES_DIR`, `APP_NAME` e a conta do comando); `setpriv --no-new-privs`, sem capacidades, ambiente limpo (montado por `export` num subshell: as senhas nunca vão na linha de comando, que o `ps` mostra)                                                                                                                                                                                                                                                                                                         |
| Estado do backup                    | `escrever_estado_backup` (`lib/comum.sh`), `backup.sh`, `restaurar-ensaio.sh`, `systemd/unificar-restic-check.service` | O `estado.json` da tela de status (AD106): backup, conferência e ensaio, cada um na sua parte, 0644, gravado por troca de nome; só a unit da conferência ganhou a pasta do comprovante para gravar (a do Node, nada)                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Restauração de verdade              | `deploy/vps/restaurar.sh` → `/usr/local/sbin/unificar-restaurar`                                                       | AD107: snapshot conferido, dump de segurança, carga, arquivos, higiene (`restaurar-higiene.sql`, época de sessão), limpeza do Redis do app novo, religar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Resultado do smoke-test             | `smoke-test.sh` (com `--raiz`, como root)                                                                              | O `SMOKE_ESTADO` (`{"fim","ok","falhas","conferencias"}`) que o checkup mostra em "Exposição das pastas" (AD103)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `webapp.env`                        | `deploy/vps/webapp/webapp.env.modelo`                                                                                  | O mapa de cada chave do `config.php` (o `cron_secret` sai); `MIGRACOES_DIR`, `BACKUP_ESTADO`, `SMOKE_ESTADO`; `APP_KEY` próprio só numa instalação sem `config.php`. O `provisionar.sh` lembra as três linhas novas num `webapp.env` antigo                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Migrações na versão                 | `publicar.sh` (passo 2b), `webapp_construir`                                                                           | A `sql/migrations` do mesmo commit vai para `versoes/<commit>/sql/migrations` (o `MIGRACOES_DIR`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Rede da API                         | `webapp_rede_da_api`, `webapp_imap_rede` (`lib/webapp.sh`)                                                             | Sem Moodle, saída negada e liberada só para o SMTP e o IMAP da caixa (§3.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SMTP na própria máquina             | `webapp_smtp_loopback` (`lib/webapp.sh`), `provisionar.sh`                                                             | Lembrete quando o SMTP configurado é `localhost`/`127.0.0.1`: o Node nunca conecta em loopback (XA17), então um Postfix local que serve ao PHP não serve à fila do app novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Visões e privilégios                | `mariadb/webapp-visoes.sql`, `mariadb/webapp-privilegios.txt`, `webapp_visoes_sql`                                     | §15.3; a linha das chaves do SMTP na visão de configurações só com `MAIL_LOCK=0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Ensaio                              | `ensaio/ensaio-local.sh administracao` (também no `tudo-webapp`)                                                       | Contas e usuário do operador; `unificar-migrar` (status, uma migração nova aplicada, `DROP` recusado); instalador num banco vazio (e a recusa num banco com tabelas); `unificar-contas` (listar, senha pelo stdin, a recusa do último administrador, dados); o Node sem alcançar o administrador; entrada pela API com a senha nova; status do backup, checkup e atualizações pela API; a rede da unit; e o `unificar-restaurar` no banco do ensaio (recusa, restauração, época, Redis, sessão derrubada). A `fila-email` do ensaio entrega num SMTP de teste em endereço de rede interna declarado em `EMAIL_REDES_PERMITIDAS` (o caminho do relay da instituição) |

**Correção no núcleo** (achada ao levantar os privilégios): três `DELETE`
de chaves de `settings` iam direto à tabela — "Devolver ao arquivo" e
"Restaurar layout" (`admin/email/configuracao.ts`) e "Esquecer a senha da
caixa" (`admin/email/caixa.ts`) — e falhariam em produção com "command
denied" (o usuário do Node só lê `settings`; grava pela visão). Agora passam
por `apagarConfiguracoes` (`nucleo/settings.ts`), que apaga pela mesma
tabela de gravação (`tabelaDeConfiguracoes`): em produção, a visão, que só
alcança as chaves dela. Coberto pelo `usuario-do-banco.test.ts` (os três
caminhos com o usuário restrito) e pelo e2e das telas de e-mail.

### 15.2 Decisões (padrão a confirmar pelo dono)

- **DA1 (item 5)** — aplicada: a tela de status lê o `estado.json` que o
  `backup.sh` grava; restaurar é o `unificar-restaurar` (linha de comando),
  com a mesma higiene do PHP, a época de sessão e a limpeza do Redis
  (sessões, índice de sessões por conta, login à espera do 2FA,
  anti-repetição do código, 2FA em configuração; os bilhetes do canal de
  denúncias entram com o canal, etapa 6). Os pacotes antigos do PHP
  restauram com o `scripts/restore.php` enquanto o PHP existir (README do
  deploy, §13). Para trocar (portar a tela de backup), o estado e o comando
  continuam sendo a base.
- **DA2 (item 7)** — aplicada: a visão de contas continua sem
  administradores; o `unificar-contas` roda fora do alcance do SQL do Node
  (conta própria, usuário `unificar-cli`). O gancho para trocar está pronto:
  `GravadorDeContas` (`nucleo/contas.ts`) e AD117.
- **DA5 (item 13)** — a visão de configurações segue o `MAIL_LOCK`: com a
  trava (recomendada), o Node não grava o SMTP nem pela visão.
- DA3, DA4 e DA6: nada muda no servidor.

Decisões técnicas desta etapa (registradas; não são do dono):

- Os comandos rodam como `unificar-cli` (sem privilégio), não como root (o
  root não executa o `dist/` que o usuário de deploy escreveu) nem como o
  usuário do Node (que receberia as senhas das contas do operador).
- A conta de DDL **não tem `DROP`**: nenhuma migração de `sql/migrations`
  apaga tabela hoje (o `DROP INDEX` de uma migração é `ALTER`); uma que
  apague falha no `unificar-migrar` e é aplicada à mão, como root, depois de
  um backup.
- **Desvio do pedido** ("o instalador usa o `unificar-migrar`"): numa
  instalação nova o `provisionar.sh` roda antes de qualquer versão do Node
  publicada, então o instalador marca as migrações com o mesmo `INSERT` do
  `--marcar-todas` (mesma nota, mesmo `ON DUPLICATE KEY`), como root; a
  equivalência se confere com `sudo unificar-migrar --status` (todas `[x]`),
  que o lembrete do instalador pede. O ensaio confere que todos os arquivos
  de `sql/migrations` ficam marcados.
- A conta `admin` de exemplo do `schema.sql` (senha conhecida) fica **sem
  senha** na instalação nova: só entra depois do `unificar-contas senha
admin`.
- `modules`: o `INSERT ... ON DUPLICATE KEY UPDATE` que cria a linha de um
  módulo do registro pede UPDATE em **todas** as colunas do INSERT (regra do
  MariaDB, conferida pela sonda), por isso `slug`, `name` e `icon` também
  estão no UPDATE.
- O `estado.json` fica na pasta do comprovante (que o Node já lê para a
  limpeza): nenhum caminho novo gravável na unit da API.

### 15.3 Privilégios (levantados pelo MariaDB)

Como em Documentos (`porte-documentos.md`): os e2e das telas de Conta e
Administração e do núcleo (`administracao-*`, `nucleo-*`, `sessao-e-telas`,
`shell`; 160 testes) rodaram com a API num usuário de banco com tudo, e o
SQL desse usuário foi anotado (19 767 comandos, 297 formas). Cada forma foi
repetida, numa transação desfeita, por um usuário-sonda que começava com a
lista anterior (e as visões) e ganhava só o que o MariaDB recusava; depois
cada coluna ganha foi tirada de novo para ver se fazia falta. Com a lista
final, a sonda repete as 297 formas sem nenhuma recusa de privilégio (as 15
que sobram são de dados: chave duplicada e chave estrangeira do próprio
e2e). O que entrou está no `webapp-privilegios.txt` (comentado linha a
linha) e no README do deploy (§20). O que ficou de fora, de propósito: o
Node não cria nem promove administrador (`is_admin` fora do INSERT e da
visão); nada de `UPDATE` em filiação e permissão (trocar é apagar e
inserir); não reescreve o token nem a validade de um pedido de senha, e só
cria pedido pela visão `unificar_webapp_redefinicoes`, que recusa o pedido
para administrador e a validade além de 30 minutos (carga_deploy2-02, §18); não lê
o `user_id` dos testes de envio; não grava em `schema_migrations`; não apaga
chave de `settings` fora da visão; e, com `MAIL_LOCK=1`, não grava as chaves
do SMTP.

### 15.4 Testes

- `apps/api/test/integracao/usuario-do-banco.test.ts`: a lista nova
  (`users`, visões, grupos, módulos, `mail_tests`, `password_resets`,
  `schema_migrations`), a trava da visão de configurações e o fluxo da etapa
  com o usuário restrito pela API — criar, editar e desativar conta comum,
  ficha de permissões, grupo (criar, editar, apagar), módulos,
  configurações, layout e caixa do e-mail (as chaves apagadas pela visão),
  "Devolver ao arquivo" com a trava, atualizações, checkup, status do
  backup, perfil, 2FA, recuperação e redefinição de senha — e as recusas.
- `apps/api/test/integracao/operador-do-banco.test.ts` (novo): cada
  subcomando do `unificar-contas` com só os GRANT de
  `contas-privilegios.txt` (e as recusas: ler hash ou segredo, criar ou
  apagar conta, ler auditoria, `settings`, DDL); o `unificar-migrar` com o
  GRANT de DDL do `lib/webapp.sh` num banco só do teste (cria, indexa,
  referencia, altera; `DROP` falha; outro banco fora de alcance).
- `apps/api/test/unidade/implantacao.test.ts`: o mapa do `config.php` no
  modelo (sem o `cron_secret`) e os marcadores novos; o `estado.json` que o
  `backup.sh`, o `--conferir` e o `restaurar-ensaio.sh` gravam passa no
  contrato `EstadoBackup` (troca de nome, 0644, as outras partes ficam); o
  resultado do smoke-test no formato que o checkup lê; nenhuma unit do Node
  grava fora dos uploads; a visão segue o `MAIL_LOCK`; os comandos do
  operador recusam versão sem o comando e arquivo de senha aberto, e rodam
  o Node como o usuário sem privilégio, em `/`, com o ambiente limpo e as
  senhas (banco e Redis) só no ambiente, nunca na linha de comando do
  `setpriv` (o teste falha na versão com `env -i ... SENHA=...`); o
  instalador só com `--instalar`; o lembrete do SMTP em loopback.
- Ensaio local (`ensaio-local.sh administracao`): o que está em §15.1.

### 15.5 Pendências

- As decisões do dono DA1, DA2 e DA5 (§4) confirmadas ou trocadas.
- O agendamento diário do `smoke-test --raiz` (o resultado já é lido pelo
  checkup; hoje ele roda a cada publicação e à mão).
- Migrações com `DROP` (nenhuma hoje): aplicar à mão, como root (§15.2).
- Os bilhetes do canal de denúncias na limpeza do Redis do
  `unificar-restaurar` (quando o canal for portado, etapa 6).
- Na virada: se o SMTP de produção for a própria máquina, trocar pelo
  servidor da instituição antes de `TAREFAS_NODE=1` (o `provisionar.sh`
  lembra; XA17).
- Antes da virada, o e2e inteiro no ensaio com o usuário de produção
  (`ensaio-local.sh webapp-testar`): o levantamento desta etapa rodou os e2e
  da etapa e do núcleo; os das outras etapas já tinham a lista conferida.

**Defeitos do PHP achados nesta etapa:** nenhum.

---

## 16. Estado final (etapa Integrar, 23/12/2026)

O fechamento da construção: rodada limpa, as rotinas contra o cron do PHP
num banco semeado, o roteiro dos testadores reescrito e executado no app, o
tradutor, as colunas e o agendador conferidos, as medições com volume
realista e as correções do que apareceu — cada uma com o seu teste de
regressão.

### 16.1 Rodada limpa

Pelo `pesado.sh`, numa cópia sem nada do que existia antes: `node_modules` e
os `dist` apagados, o banco de testes recriado (`scripts/banco-local.php`),
`pnpm install --frozen-lockfile --offline`, `pnpm typecheck`, `pnpm lint`,
`pnpm test`, `pnpm e2e --workers=2` (com o build de produção) e
`pnpm verificar:permkeys`. O resultado da rodada final está no fim desta
seção (§16.10).

### 16.2 Rotinas

O módulo não tem rotina própria (AD121): o que as telas gravam — o pedido de
recuperação de senha (`password_resets` e o e-mail na `mail_queue`) e o teste
de entrega (`mail_tests` e a mensagem de teste na fila) — é tratado pelas
rotinas do núcleo, a fila de e-mail e a limpeza
(`test/diferencial/admin-rotinas-semeado.test.ts`):

- o banco é semeado pelo `scripts/ambiente-testes.php`; os gestos são os de
  quem usa, pelo app: "Esqueci minha senha" de três contas semeadas, de um
  e-mail sem conta e da conta desativada; dois testes de entrega pela fila e
  um direto pelo administrador; parte das linhas envelhecida além do prazo
  (um pedido com 8 dias, um teste com 31);
- duas cópias do mesmo banco: o `php cron.php --module=core` numa e os
  comandos do Node (`tarefas.ts fila-email` e `tarefas.ts limpeza`) na
  outra, com o mesmo SMTP de teste local;
- iguais nos dois lados, por id: as linhas da fila (estado, tentativas,
  envio), as cinco mensagens que chegaram ao servidor (o corpo decodificado
  e a casca, com o link no formato antigo `index.php?m=auth&a=reset&token=…`,
  que o tradutor leva à tela nova), os pedidos de recuperação e os testes que
  ficaram depois da limpeza, nenhuma notificação nova e um `cleanup.run` na
  auditoria; a saída dos comandos (o journal) sem endereço, assunto, nome ou
  token;
- a troca do executor no meio (plano §8.5): com `cron.executor = php` o Node
  não faz nada; o PHP entrega as cinco; trocado para `node`, o Node não
  reenvia nenhuma, entrega a que entra depois, e um cron do PHP esquecido
  ligado também não reenvia — cada mensagem chega uma vez.

Passou com o PHP 8.3 e com o 8.4 (`PHP_BIN=/opt/php84/bin/php`, a versão da
produção).

### 16.3 Roteiro dos testadores no ambiente de testes

Os casos de `docs/roteiro-de-testes/acesso.md` e `administracao.md`
reescritos para o app, com os mesmos códigos e o ACESSO-35 novo, estão em
[`roteiro-administracao.md`](roteiro-administracao.md); os que ficam com
outras etapas (ADM-16/17 da Aparência, os do RH e o do chat) e os que deixaram
de existir (ACESSO-33/34, o app ao lado do portal) estão no começo dele. O
mesmo roteiro, passo a passo, em
`apps/web/e2e-ambiente/administracao.roteiro.ts`, só por HTTP (o mesmo arquivo
serve no VPS de testes), conferindo em cada caso que nenhum pedido sai do
domínio e que o console não tem erro além das recusas que o caso provoca.

Executado contra a API com o build de produção, no banco recém-semeado pelo
`scripts/ambiente-testes.php`, com as visões da produção aplicadas
(`deploy/vps/mariadb/webapp-visoes.sql`, `DB_CONTAS_PELA_VISAO=1`,
`DB_CONFIGURACOES_PELA_VISAO=1`), `LIMPEZA_EXIGE_BACKUP=1` e `LOG_LEVEL=warn`:

| Rodada                                                                     | Resultado                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Moodle desligado (o padrão do ambiente)                                    | 49 casos passaram; ACESSO-29 a 32 pulados (pedem o Moodle ligado)       |
| Moodle falso ligado (`tests/ambiente/moodle-falso.php`, `MOODLE_*` no app) | ACESSO-29, 30 e 31 passaram; ACESSO-28 pulado (pede o Moodle desligado) |
| ACESSO-32                                                                  | com a TI: pede o Moodle de homologação com a conta `teste.qualidade`    |
| Log da API                                                                 | nenhuma linha de aviso ou erro nas duas rodadas                         |

- **ADM-12** roda com o comando das contas de administrador
  (`AMBIENTE_COMANDO_CONTAS`: no VPS, `sudo unificar-contas`; na rodada
  local, `node apps/api/dist/contas.js` com o banco no ambiente): a tela
  mostra a chave "Administrador global" bloqueada com o aviso de DA2; o
  `promover` vale na próxima página do `teste.rh` (Documentos, Intranet e a
  Administração completa) e o `rebaixar` derruba a sessão dele.
- **As esperas de 15 minutos** das travas (o passo final de ACESSO-11, 12 e 31) não são feitas pela execução automática; a trava e a mensagem são.
- **O teto de entradas por minuto** do endereço
  (`RATE_LIMIT_LOGIN_PER_MIN`, 20) recusa com "Muitas requisições. Aguarde
  um minuto e tente novamente." quando o roteiro entra dezenas de vezes em
  poucos minutos: a execução espera a janela e repete, como um testador
  digitando nunca precisaria. A trava da conta ("Muitas tentativas...") é
  outra coisa e não é repetida.
- **O que a execução ajustou no texto do roteiro:** o ACESSO-08 termina em
  `/app/` (o app guarda o último endereço pedido e o abre depois da troca
  obrigatória); no ADM-07 e no ADM-12 a sessão derrubada aparece como
  **Sessão encerrada** na própria tela (o aviso "Sua sessão terminou." guarda
  o que estava nela), não como a tela de entrada; o ADM-14 usa um nome que
  não aparece na descrição do cartão.
- **O que a execução achou no app:** o formulário de Módulos perdia o que
  tinha sido digitado quando a lista chegava de novo em segundo plano —
  corrigido com teste (§16.6, item 2).

### 16.4 Tradutor, colunas e agendador

- **Tradutor (AD120):** os padrões antigos desta etapa — `m=auth` (entrar,
  2FA, recuperar, redefinir com o token só no fragmento, perfil, segurança,
  portal, sair sem destino exato), `m=admin` (visão geral, usuários com a
  busca, formulário, ficha, grupos, módulos, configurações, atualizações,
  checkup, backup, as abas do e-mail e `mailqueue`, `module&slug=S` pelo mapa
  do módulo) e as ações só de POST sem destino — estão em
  `test/diferencial/nucleo-tradutor.test.ts`. A rota `/index.php` do Node que
  usa o tradutor é da etapa 11.
- **Colunas (§8):** conferidas contra o código desta etapa e da correção da
  lista (a carga de uma página inteira lê as mesmas colunas de
  `user_group_members` e `permission_grants`); os testes de privilégio da
  publicação (§15.3, §15.4) rodam as telas com o usuário de produção do banco,
  que só tem essas colunas.
- **Agendador:** nenhum timer novo (AD121); as cadências de que as telas
  dependem (fila a cada 5 minutos, limpeza às 04:20, backup às 02:40) são as
  do núcleo e da publicação, e as duas rotinas que tocam o que esta etapa
  grava estão no diferencial do §16.2.

### 16.5 Medições

`test/integracao/administracao-medicoes.test.ts` (só com
`MEDIR_ADMINISTRACAO=1`), numa cópia do banco de testes com 5 002 contas
(uma em dez desativada), 60 grupos com concessões de verdade do catálogo,
9 500 filiações, 12 351 concessões e negações, 100 000 linhas de auditoria,
20 000 e-mails na fila e 3 000 testes de entrega. O mesmo gesto do
administrador no app (fastify.inject no mesmo processo) e no PHP vivo
(`php -S` com o `memory_limit` e o `max_execution_time` da produção). Tempos
em ms (p50 / p95, 10 pedidos no app, 3 no PHP); consultas ao banco por pedido
no app; a máquina de medição estava carregada (outras frentes rodando), então
os tempos variam de uma rodada para outra — as consultas por pedido, não.

| Gesto                                       | App antes da correção | App depois       | Consultas (antes → depois) | PHP                  |
| ------------------------------------------- | --------------------- | ---------------- | -------------------------- | -------------------- |
| Usuários, 1ª página (o PHP mostra as 5 002) | 219 / 262             | 33 / 52          | 255 → 9                    | 660 / 1 501 (1,9 MB) |
| Usuários, última página                     | 15 / 24               | 47 / 76          | 5 → 8                      | —                    |
| Usuários, busca                             | 155 / 205             | 61 / 85          | 255 → 9                    | 237 / 273            |
| Formulário da conta                         | 4 / 12                | 7 / 95           | 4                          | 15 / 20              |
| Ficha de permissões: abrir                  | 18 / 27               | 25 / 42          | 16                         | 16 / 37              |
| Ficha de permissões: gravar                 | 53 / 56               | 53 / 67          | 66                         | —                    |
| Grupos: lista                               | 8 / 12                | 11 / 24          | 2                          | 22 / 29              |
| Grupo: formulário (todas as contas ativas)  | 31 / 59 (408 KB)      | 43 / 73 (408 KB) | 5                          | 140 / 178 (2,6 MB)   |
| Grupo: gravar (167 membros)                 | 38 / 52               | 70 / 126         | 66                         | —                    |
| Visão geral                                 | 16 / 21               | 27 / 54          | 4                          | 30 / 41              |
| Configurações                               | 8 / 11                | 10 / 27          | 5                          | 13 / 20              |
| Limpeza: simular                            | —                     | 11 / 25          | 14                         | —                    |
| Módulos                                     | —                     | 5 / 9            | 2                          | 16 / 54              |
| E-mail: fila (20 000 linhas)                | —                     | 29 / 151         | 5                          | 23 / 42              |
| E-mail: histórico de testes                 | —                     | 5 / 10           | 2                          | 11 / 27              |
| Atualizações de banco                       | —                     | 5 / 6            | 2                          | 13 / 20              |
| Checkup                                     | —                     | 31 / 34          | 17                         | 28 / 31              |
| Meu perfil (Meus acessos)                   | —                     | 6 / 15           | 3                          | 11 / 16              |
| 10 listas de usuários ao mesmo tempo        | 2 558 no total        | 686 no total     | —                          | —                    |
| 10 formulários de grupo ao mesmo tempo      | 206 no total          | 341 no total     | —                          | —                    |

- **Memória do processo Node:** o pico acima do que estava vivo, durante um
  pedido, ficou abaixo de 8 MB em todos os gestos (o maior, a primeira
  página da lista de usuários: 7,9 MB de heap e 3,4 MB de RSS; o formulário
  do grupo com as 4 500 contas ativas, 6,9 MB de heap); com 10
  pedidos simultâneos, 3,4 MB (listas) e 7,8 MB (formulários de grupo) de
  heap vivo a mais. O processo da API do ambiente de testes ficou em
  119 MB (o número que o checkup mostra). No PHP, o maior pico foi o da lista
  de usuários (11 MB, sem estourar o `memory_limit`).
- **Consultas fixas de cada pedido autenticado:** 5,1 em média (sessão,
  conta, papel e permissões), contadas no `GET /me`.
- **Antes da correção**, a lista de usuários fazia 5 consultas por conta da
  página (as permissões efetivas de cada uma, para os números por módulo):
  255 por página; com 10 listas ao mesmo tempo, 2,6 s. Depois, 9 por página,
  qualquer que seja o número de contas (§16.6, item 1). A última página com
  duas contas passou de 5 para 8 consultas: a carga da página inteira tem um
  custo fixo pequeno.

### 16.6 Correções (cada uma com teste de regressão)

1. **Lista de usuários: 5 consultas por conta** (achado da medição). Os
   números por módulo de cada linha pediam as permissões efetivas conta a
   conta (`Permissoes.efetivas`, que carrega papel, filiações, concessões do
   grupo, concessões individuais e negações do módulo de todos): 255
   consultas por página de 50. O núcleo ganhou `Permissoes.carregarVarias`
   (aditivo: o cache por pedido de sempre, preenchido de uma vez para a
   página, com as mesmas regras de `carregarTudo` — PM1, PM4 a PM6, a
   normalização da chave e o catálogo) e a lista o chama antes de contar.
   Teste: `test/integracao/administracao-lista-consultas.test.ts` — as
   efetivas carregadas em lote iguais às de uma conta por vez, módulo a
   módulo, com concessões em maiúsculas, espaço no fim, curinga, slug em
   maiúsculas, grupo negado, negação individual e negação no módulo de todos;
   e a lista com 61 contas em no máximo 15 consultas, com os mesmos números.
   Sem a chamada nova, o teste falha com 237 consultas.
2. **Formulários refeitos por recarga em segundo plano** (achado do roteiro,
   ADM-14). Cada formulário da Administração é remontado quando a consulta
   que o alimenta chega (para voltar com o que ficou no banco depois de
   gravar). Uma recarga que ninguém pediu — a aba voltando ao foco (Módulos
   recarregava), a rede voltando, a tela reaberta com a cópia em cache (todas
   as telas) — remontava o formulário e apagava, sem aviso, o que tinha sido
   digitado. As consultas dos formulários (Módulos, com consulta própria;
   ficha de permissões; grupo; Configurações; e-mail: configuração, layout e
   recebimento) passaram a usar `OPCOES_DE_FORMULARIO`
   (`apps/web/src/paginas/admin/comum.tsx`): sem recarga sozinha, cópia
   descartada ao sair da tela — o mesmo cuidado do editor da Intranet.
   Gravar continua invalidando a consulta. Teste:
   `apps/web/e2e/administracao-formularios.spec.ts` (o nome digitado em
   Módulos sobrevive à aba voltando ao foco e à volta à tela com a resposta
   segurada; o das Configurações, à volta à tela) — falhou nos dois casos
   antes da correção.

### 16.7 Estado final dos requisitos

Estado ao fim da etapa Integrar. O fechamento (24/12/2026) mudou três linhas:
AD65–AD92 e AD118 ganharam diferencial e AD119 foi feito; o estado final
atualizado está no §20.3.

| Requisito    | Estado                                                                                                                               | Onde                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| AD1–AD7      | feito                                                                                                                                | recuperação de senha (§13, §14.2); rotinas no §16.2                                                                 |
| AD8–AD10     | feito                                                                                                                                | perfil e Meus acessos; ACESSO-19                                                                                    |
| AD11–AD20    | feito                                                                                                                                | senha e 2FA; ACESSO-20 a 22                                                                                         |
| AD21–AD25    | feito                                                                                                                                | entrada, volta ao endereço, sessão; ACESSO-01 a 17 e 35                                                             |
| AD26, AD27   | feito                                                                                                                                | área do admin global e menu; ADM-01, ADM-26, ADM-28                                                                 |
| AD28–AD35    | feito                                                                                                                                | usuários; lista em 9 consultas por página (§16.6); ADM-02 a 07                                                      |
| AD36–AD43    | feito                                                                                                                                | ficha; ADM-09 a 11 e 13                                                                                             |
| AD44–AD47    | feito                                                                                                                                | grupos; ADM-08 e 09                                                                                                 |
| AD48–AD50    | feito                                                                                                                                | módulos; o formulário não perde o digitado (§16.6); ADM-14                                                          |
| AD51–AD56    | feito                                                                                                                                | visão geral e painéis; ADM-01 e 29                                                                                  |
| AD57–AD64    | feito                                                                                                                                | configurações e limpeza; ADM-15                                                                                     |
| AD65–AD92    | feito, sem diferencial (pendente: teste de entrega e de recebimento rodados pelo PHP contra o SMTP falso e o `imap_falso.py`, §17.4) | e-mail (configuração, teste, fila, diagnóstico, recebimento, layout); ADM-21; fila no §16.2; revisão rodada 1 (§17) |
| AD93–AD101   | feito                                                                                                                                | atualizações de banco e o aviso do topo; ADM-18                                                                     |
| AD102        | feito                                                                                                                                | na publicação (§15.1: `unificar-migrar` e o instalador no `provisionar.sh`)                                         |
| AD103, AD104 | feito                                                                                                                                | checkup; ADM-19                                                                                                     |
| AD105–AD112  | feito                                                                                                                                | backup só como status e o restaurar pela linha de comando (DA1); ADM-20                                             |
| AD113–AD117  | feito                                                                                                                                | contas de administrador pelo `unificar-contas` (DA2); ADM-06 e 12                                                   |
| AD118        | feito, sem diferencial (pendente: o `default_access` do PHP com o `migrate_role_grants.php`, §17.4)                                  | acessos padrão do Moodle (DA3); ACESSO-30                                                                           |
| AD119        | pendente                                                                                                                             | a inversão do catálogo é o último passo, no fechamento (§12)                                                        |
| AD120        | feito                                                                                                                                | tradutor (§16.4)                                                                                                    |
| AD121        | feito                                                                                                                                | nenhuma rotina própria; as do núcleo conferidas no §16.2                                                            |

### 16.8 Decisões do dono

Continuam como padrão a confirmar pelo dono (§4, §15.2): DA1 (backup só como
tela de status e restauração pela linha de comando), DA2 (senha e papel de
administrador pelo comando `unificar-contas`), DA3 (acesso padrão do Moodle
como micropermissões), DA4 (teto de 12 horas da sessão), DA5 (bloco de e-mail
no `webapp.env` e `MAIL_LOCK`) e DA6 (segredo do 2FA sem cifra). Nenhuma foi
mudada nesta etapa.

### 16.9 Pendências

- AD119, no fechamento (§12).
- Os diferenciais prometidos no §7.1 que ficaram de fora (§13) — a lista de
  usuários do PHP (até 500, com busca) × as páginas do Node; a ficha com
  gerador; o teste de entrega e o de recebimento rodados pelo PHP contra o
  mesmo SMTP falso e o mesmo `imap_falso.py`; o `default_access` do PHP com o
  `migrate_role_grants.php` (AD118). Detalhe e risco no §17.4.
- As decisões DA1 a DA6 (§16.8) e o destaque de PDA1 para o PHP em produção
  (§6).
- ACESSO-32, com o Moodle de homologação, e as esperas de 15 minutos das
  travas, à mão (§16.3).
- Etapa 11: a rota `/index.php` com o tradutor e a troca dos arquivos do
  roteiro do portal pelo `roteiro-administracao.md`.
- O mesmo cuidado do §16.6, item 2, na tela "Usuários do setor" de Documentos
  (`apps/web/src/paginas/admin/documentos/UsuariosDoSetor.tsx`, da etapa de
  Documentos): ela já não recarrega com o foco, mas ainda pode ser refeita
  quando é reaberta sobre uma cópia em cache.

**Defeitos do PHP achados nesta etapa:** nenhum novo (o PDA1, da
especificação, continua no §6).

### 16.10 Resultado da rodada final

Em 23/12/2026, no worktree desta etapa, pelo `pesado.sh`, com tudo verde:

| Passo                                      | Resultado                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile --offline` | ok, sem `node_modules` nem `dist` antes                                                                               |
| bancos de teste recriados                  | ok (`scripts/banco-local.php --recriar`)                                                                              |
| `pnpm typecheck`                           | ok                                                                                                                    |
| `pnpm lint`                                | ok (ESLint e Prettier)                                                                                                |
| `pnpm verificar:permkeys`                  | ok                                                                                                                    |
| `pnpm test`                                | shared 494, db 78, documentos 82; API 1 279 testes em 101 arquivos (2 arquivos de medição pulados, só com a variável) |
| `pnpm e2e --workers=2`                     | 172 testes, build de produção (os dois de §16.6 incluídos)                                                            |

---

## 17. Revisão, rodada 1 (23/12/2026)

Os achados confirmados pela verificação independente das quatro lentes
(segurança, fidelidade, web, carga e publicação), cada um corrigido com um
teste de regressão que falhava antes (o defeito foi reintroduzido para
provar que o teste o pega, e desfeito). Três achados mexem no **núcleo**
(etapa 1): a fila de e-mail (carga1-01/02) e o código de falha novo
`REDEFINICAO_VENCIDA` (seg1-02) — marcados "núcleo" no commit.

### 17.1 Correções, por achado

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Teste que cobre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01   | `invalidarPedidosDeRedefinicao(db, userId)` (`nucleo/contas.ts`) chamada em todo ponto que muda a credencial, o canal de recuperação ou a ativação: `POST /auth/senha`, `gravarUsuario` (senha nova, e-mail novo ou mudança de ativação, na mesma transação), `desativarUsuario` (agora numa transação), a redefinição pelo link e os subcomandos `senha`, `dados --email`, `ativar` e `desativar` do `unificar-contas`. A conta do MariaDB do comando ganhou `password_resets SELECT(user_id,used_at),UPDATE(used_at)` (`mariadb/contas-privilegios.txt`). Mudar só o nome não derruba o link                                                                                                                                                                                                                                                                                                               | `integracao/conta-administracao.test.ts` ("seg1-01": troca pela dona, senha com troca obrigatória, só o e-mail, desativar e reativar, reativar pelo formulário — todos 400 `link_invalido`; o controle com só o nome continua valendo); `integracao/administracao-comandos.test.ts` ("seg1-01" dos subcomandos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| seg1-02   | Com o Node como executor da fila (`cron.executor` = `node`), a fila guarda `corpoGuardadoDaRedefinicao`: o marcador `{{link_redefinicao}}` no lugar do link e o token cifrado com a `APP_KEY` num comentário (`nucleo/linkDeRedefinicao.ts`, `corpoDaRedefinicaoParaAFila`); `processarFila` confere o pedido (`used_at IS NULL AND expires_at > NOW()`), abre o token e monta o link do `APP_URL` só para o envio; vencido, usado ou ilegível → `failed`/`REDEFINICAO_VENCIDA` (código novo do núcleo, com a mensagem `redefinicaoVencida`). Com o PHP como executor, o corpo de sempre, com o link pronto (o cron do PHP o manda como está, e o Node também). A rodada passou a ler `ref_type` e `ref_id` de `mail_queue`: o privilégio por coluna do Node ganhou os dois (`webapp-privilegios.txt`). XA30. **Revisto no §19**: com o PHP como executor, o e-mail sai na hora e o link não vai para a fila | `integracao/fila-envio-por-linha.test.ts` (o link sai no SMTP falso; nenhum hexadecimal de 64 na fila; vencido e usado não saem; o corpo com o link pronto sai como está, mesmo com o pedido vencido); `integracao/conta-administracao.test.ts` (com o Node, o corpo na fila sem o token, aberto com a chave certa e nulo com outra; com o PHP ausente ou `php`, o link pronto); `diferencial/admin-rotinas-semeado.test.ts` (o cron do PHP e as tarefas do Node mandam a mesma mensagem enfileirada com o PHP como executor; depois da troca, o pedido novo vai guardado e o Node o entrega uma vez); `integracao/usuario-do-banco.test.ts` (a `fila-email` com só os privilégios da lista); `diferencial/admin-gestos.test.ts` e o e2e `administracao-conta.spec.ts` abrem o corpo como a rodada faria |
| seg1-03   | `redefinirSenha` calcula o bcrypt antes e reserva o pedido na transação com `UPDATE password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL AND expires_at > NOW()`; sem exatamente uma linha afetada, "Link inválido ou expirado." e nada muda                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `integracao/conta-administracao.test.ts` ("seg1-03": três pedidos simultâneos → `[200, 400, 400]`, uma auditoria `password.reset`, a senha que ficou é a do vencedor)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| seg1-04   | `GET /admin/email/layout/previa` com `valores` só com `Sec-Fetch-Site: same-origin` (ou sem o cabeçalho); `cross-site`, `same-site` e `none` → 403 `origem`; sem `valores`, a prévia do que está salvo. XA31. **Revisto no §19**: sem o cabeçalho, `Origin`/`Referer` decidem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `integracao/administracao-email.test.ts` (GET da prévia: os três sites recusados sem o link do atacante no corpo; sem valores 200; do quadro 200)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| seg1-05   | `unificar-contas 2fa-ligar` monta a URI com o rótulo `conta-<id>` (nada de e-mail nem usuário na saída); a chave continua na tela (inevitável para o operador)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `integracao/administracao-comandos.test.ts` (a guarda procura também o e-mail codificado com `encodeURIComponent` e o usuário; a URI com `conta-<id>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| fid1-01   | `Administracao.ordemNatural` é o `strnatcmp_ex` do PHP portado byte a byte; `ordenarComoNatsort` tira os nomes com ponto na frente, ordena como o `glob` (bytes) e depois, estável, na ordem natural; `arquivosDeMigracao` (tela, checkup e `unificar-migrar`) usa os dois                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `diferencial/admin-revisao1.test.ts` (corpus de bordas com maiúsculas, `-`, `_`, `.`, espaço, zeros à esquerda, números de 20 dígitos, acento e ocultos, e 4 × 150 nomes aleatórios, contra o PHP 8.3 e o 8.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| fid1-02   | `normalizarGeral` grava `min(4294967295, max(1, inteiro))` — o maior id de `doc_hospitals.id`. XA33                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `diferencial/admin-revisao1.test.ts` (igual ao PHP 8.3 e 8.4 de 1 ao teto, com bordas de texto; acima, o teto exato; `1e400` igual)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| fid1-03   | `previaDoLayout` não força mais `enabled = '1'`: desligado (no formulário ou salvo), o corpo sai cru. XA34                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `integracao/administracao-email.test.ts` ("fid1-03": GET com `{"enabled":"0"}`, salvo desligado no GET e no POST, e ligado no formulário sobre o salvo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| fid1-04   | Os diferenciais do §7.1 que ficaram de fora não foram feitos nesta rodada (§17.4, o porquê); o estado de AD65–AD92 e de AD118 passou a "feito, sem diferencial (pendente: …)" no §14.2 e no §16.7, e os itens foram para o §16.9 com o risco                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | — (documentação)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| web1-01   | `FormularioUsuario` com `OPCOES_DE_FORMULARIO` (sem cópia em cache ao reabrir) e `key` com `dataUpdatedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `e2e/administracao-revisao1.spec.ts` ("web1-01": grupo incluído pela tela de Grupos, conta reaberta com a caixa marcada, salvar só o nome mantém a filiação e a auditoria sem "saiu")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| web1-02   | A mesma correção (a reabertura vem do banco)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `e2e/administracao-revisao1.spec.ts` ("web1-02": desativada noutra aba, reaberta com "Ativo" desligado; salvar o e-mail não reativa)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| web1-03   | "Meu perfil" copia nome e telefone para os campos só na carga e depois de salvar; "Meus acessos" e os grupos continuam atualizando ao voltar à aba                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `e2e/administracao-revisao1.spec.ts` ("web1-03": telefone digitado e nome intactos depois da volta à aba, com o perfil salvo noutra aba)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| web1-04   | No celular, as colunas de módulo somem e entra uma célula "Acessos" com um selo por módulo em que a conta tem permissão ("RH 91"); a célula de grupos vazia não mostra o rótulo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `e2e/administracao-revisao1.spec.ts` ("web1-04": média por conta abaixo de 260 px a 390 px de largura, no máximo 5 células visíveis por linha); o e2e de celular de `administracao-usuarios.spec.ts` passou a conferir a célula "Acessos" (a primeira célula com rótulo agora pode ser a de grupos vazia, escondida)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| web1-05   | "Anterior"/"Próxima" com `aria-disabled` e o clique ignorado (o foco não cai no body); "Página N de M" numa região viva; `?pagina=` além do total troca o endereço pela última página                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `e2e/administracao-revisao1.spec.ts` ("web1-05", exclusivo: 55 contas, Enter em "Próxima", o foco no botão, o anúncio, `pagina=99` → `pagina=2` com as 5 linhas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| web1-06   | Depois de "Configurar 2FA", o foco vai para o parágrafo do passo 1 (`tabIndex=-1`). A caixa da chave segue sem rótulo, como no PHP (paridade)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `e2e/administracao-revisao1.spec.ts` ("web1-06")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| carga1-01 | O "Processar agora" usa a mesma `processarFila`: corpo lido uma linha por vez e o teto de bytes da rodada (abaixo). XA32                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `integracao/fila-envio-por-linha.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| carga1-02 | **Núcleo.** `processarFila` reserva o lote, lê só os metadados (com `LENGTH(body_html)`), busca o corpo de uma linha na hora de enviar e, no "Processar agora", para em `FILA_EMAIL.bytesPorRodada` (48 MiB), soltando a reserva do resto; a primeira mensagem da rodada sai sempre (a tarefa manda o lote inteiro: rev3-03 da junção). A afirmação do `porte-nucleo.md` §15.5 sobre o pico de memória foi corrigida                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `integracao/fila-envio-por-linha.test.ts` (controle: ler os 100 corpos de 1 MB de uma vez estoura 64 MB de heap; com 64 MB, rodadas de 40 mandam as 101, inclusive a pequena que chegou depois; o teto de 5 MB encerra a rodada e solta as reservas). Com o defeito reintroduzido, o filho morre com "Reached heap limit"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| carga1-03 | `comparar_migracoes BANCO PASTA` (`deploy/vps/lib/comum.sh`), chamada pelo `unificar-restaurar` depois da higiene: avisa "faltam N" (rode `sudo unificar-migrar --aplicar` antes de liberar o uso) e "traz N que não existem nesta versão", só com contagens; README do deploy e AD107                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `integracao/administracao-comandos.test.ts` ("restauração": igual, falta uma e sobra uma, oculto ignorado, pasta ausente; e a ordem da chamada no `restaurar.sh`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| carga1-04 | `unificar-migrar --aplicar` e `--marcar-todas` apagam `<REDIS_PREFIX>migracoes:pendentes` quando recebem `REDIS_URL` e `REDIS_PREFIX` (o `webapp_comando_operador` já os passa); Redis fora do ar → só um aviso. `REDIS_RESTAURACAO` do `restaurar.sh` ganhou `migracoes:pendentes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `integracao/administracao-comandos.test.ts` ("carga1-04": a chave some depois dos dois; com o Redis fora, saída 0 e o aviso)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### 17.2 Estado final dos requisitos afetados

| Requisito   | Estado                 | Observação                                                                                                                                                                                                                                           |
| ----------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AD3–AD7     | feito                  | o link pendente cai em todo caminho que muda credencial, canal ou ativação; uso único atômico; com o Node como executor da fila, o token não fica em claro nela; com o PHP, o e-mail sai na hora, sem passar pela fila (§19) (XA4 complemento, XA30) |
| AD20, AD114 | feito                  | `2fa-ligar` sem dado pessoal na saída                                                                                                                                                                                                                |
| AD28–AD35   | feito                  | formulário sempre do banco ao reabrir; lista no celular em selos; paginação acessível                                                                                                                                                                |
| AD8–AD10    | feito                  | o digitado no perfil não some ao voltar à aba                                                                                                                                                                                                        |
| AD16–AD19   | feito                  | foco no passo 1 depois de "Configurar 2FA"                                                                                                                                                                                                           |
| AD58        | feito                  | unidade padrão com o teto da coluna (XA33)                                                                                                                                                                                                           |
| AD75–AD78   | feito                  | "Processar agora" com corpo por linha e teto de bytes (XA32)                                                                                                                                                                                         |
| AD90–AD92   | feito                  | prévia respeita o "Aplicar este layout" (XA34) e recusa valores de fora (XA31)                                                                                                                                                                       |
| AD94        | feito                  | ordem do `natsort` do PHP, sem ocultos                                                                                                                                                                                                               |
| AD100       | feito                  | o comando apaga o número guardado; a restauração também                                                                                                                                                                                              |
| AD107       | feito                  | a restauração compara as migrações e avisa                                                                                                                                                                                                           |
| AD65–AD92   | feito, sem diferencial | pendente: entrega e recebimento rodados pelo PHP (§17.4)                                                                                                                                                                                             |
| AD118       | feito, sem diferencial | pendente: `migrate_role_grants.php` (§17.4)                                                                                                                                                                                                          |

### 17.3 Defeitos do PHP achados nesta rodada

PDA20 (troca de senha, de e-mail e reativação não derrubam os links de
redefinição pendentes) e PDA21 (o mesmo token vale várias vezes em pedidos
simultâneos), reproduzidos pela lente de segurança no PHP 8.4 (§6). Nenhum
foi corrigido no PHP; o app nasce corrigido (complemento da XA4). Nenhum é
urgente para a produção do PHP: os dois exigem um link vivo (30 minutos) nas
mãos de outra pessoa.

### 17.4 O que não foi feito nesta rodada, e por quê

**fid1-04 — os diferenciais prometidos no §7.1.** A correção sugerida
preferia fazê-los (no mínimo o do AD118 e o teste de entrega e de
recebimento do PHP contra o SMTP falso e o `imap_falso.py`). Cada um pede um
harness próprio: o `MailTester` e o `MailInbox::test` do PHP precisam do
`MailConfig` com o SMTP falso no `settings`, do certificado aceito pelo
`openssl.cafile` e, no recebimento, do mesmo `imap_falso.py` atendendo os
dois lados com a mesma caixa; o `migrate_role_grants.php` precisa de uma
cópia do banco com contas do Moodle nos dois formatos. Isso não cabia nesta
rodada sem atrasar as correções de comportamento, e a própria correção
aceita a alternativa: o estado passou a "feito, sem diferencial" e os itens
estão no §16.9. **Risco:** uma diferença de comportamento nessas telas só
apareceria no roteiro dos testadores (ADM-21, ACESSO-30) — hoje elas são
conferidas pelos testes de integração contra o SMTP falso e o
`imap_falso.py`, e pelo Moodle falso, não contra a resposta do PHP.

**web1-02, duas abas abertas ao mesmo tempo.** A reabertura vem sempre do
banco (corrigido). Com o formulário aberto nas duas abas ao mesmo tempo,
quem salva por último sobrescreve — igual ao PHP; mandar só os campos
alterados ou conferir `updated_at` fica como melhoria (opcional na correção
sugerida).

### 17.5 Verificações finais da rodada

Em 23/12/2026, no worktree desta etapa, pelo `pesado.sh`, com o banco de
teste recriado (`scripts/banco-local.php --recriar`) antes do `pnpm test` e
de novo antes do e2e:

| Passo                                           | Resultado                                                                                                                                                                                          |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`                   | ok (ESLint e Prettier)                                                                                                                                                                             |
| `pnpm verificar:permkeys`                       | ok (8 módulos, 248 permissões)                                                                                                                                                                     |
| `pnpm test`                                     | shared 494, db 78, documentos 82; API 1 298 testes em 103 arquivos (2 arquivos de medição pulados, só com a variável)                                                                              |
| `pnpm e2e --workers=2`                          | 178 testes, build de produção (os de §17.1 incluídos)                                                                                                                                              |
| `tests/caracterizacao/verificar.php`            | OK: 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                                                                                                                    |
| `bash -n` e `shellcheck -x`                     | ok em `lib/comum.sh` e `restaurar.sh` (os dois mexidos nesta rodada); o passo `validar` do ensaio passa o shellcheck em todos os `.sh`                                                             |
| ensaio local (`ensaio.sh`, roteiro desta etapa) | rc 0 em `copiar`, `subir`, `validar`, `webapp`, `backup` (143 tabelas idênticas), `administracao` (22 de 22 migrações; a restauração confere a lista com `comparar_migracoes`), `parar` e `limpar` |

O ensaio roda como o usuário `deploy`, que não entra na pasta de trabalho
desta etapa: rodou de uma cópia do worktree em `/srv`, apagada no fim, como
nas etapas anteriores.

**O que a rodada final pegou** (corrigido antes do commit, com os testes
acima passando):

- O diferencial `admin-rotinas-semeado` mostrou que o corpo guardado da
  redefinição (seg1-02), se enfileirado com o PHP ainda como executor, sairia
  pelo cron do PHP com o marcador no lugar do link. A forma do corpo passou a
  depender do executor (`corpoDaRedefinicaoParaAFila`, §17.1 e XA30), e o
  Node manda como está o corpo com o link pronto. (Revisto no §19: com o PHP
  como executor, o e-mail sai na hora e nada da redefinição vai para a fila;
  `corpoDaRedefinicaoParaAFila` saiu.)
- O `usuario-do-banco` mostrou que a `fila-email`, com só os privilégios da
  lista, não lia `ref_type` e `ref_id` de `mail_queue` (a rodada passou a
  ler os dois para achar o pedido de redefinição): acrescentados em
  `webapp-privilegios.txt`.
- O `operador-do-banco` esperava `password_resets` só com SELECT para o
  `unificar-contas`; o teste passou a esperar o privilégio novo do seg1-01.
- O e2e de celular de `administracao-usuarios` procurava a primeira célula
  com rótulo, que agora pode ser a de grupos vazia e escondida (web1-05);
  passou a procurar a célula de acessos.
- Ambiente: o `medir-documentos` recusa banco sem um segmento de teste no
  nome; a rodada usou um banco `…_teste`.

---

## 18. Revisão, rodada 2 (23/12/2026)

Os onze achados confirmados pela verificação independente da rodada 2 (as
quatro lentes), cada um corrigido com um teste de regressão que falhava antes
(o defeito foi reintroduzido para provar que o teste o pega, e desfeito). Dois
mexem no **núcleo** (etapa 1): o tradutor dos endereços antigos (fid2-03,
fid2-04) — marcados "núcleo" no commit.

### 18.1 Correções, por achado

| Id               | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Teste que cobre (e a prova)                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg2-01          | `ipPassouDoLimite` (`nucleo/recuperacao.ts`) recebe a lista de `LOGIN_IP_EXEMPT` (`listaDeIpsIsentos`, a mesma do login): o IP isento (o de saída do hospital atrás do NAT) não conta nem cai no teto do IP; o teto por conta continua valendo para ele. O comentário do `RECUPERACAO_POR_IP` no `webapp.env.modelo` explica                                                                                                                                                                                 | `integracao/conta-administracao.test.ts` ("seg2-01: IP de LOGIN_IP_EXEMPT…"): seis pedidos do IP isento, todos 200, e só a chave `recuperar:ip:*` do outro IP (429 no 5º). Com o defeito, o IP isento levava 429 no 5º                                                                                                                                 |
| fid2-01          | O ciclo completo do recebimento ("Enviar e testar") respeita "Enviar e-mails": desligado, nada sai, nenhuma linha em `mail_tests`, e a tela mostra a etapa ENVIO com o texto do núcleo (o `Mailer::sendDetailed` do PHP recusa do mesmo jeito)                                                                                                                                                                                                                                                               | `diferencial/admin-email-ciclo.test.ts` ("fid2-01…"): PHP × app com o SMTP falso, nenhuma mensagem nos dois lados, o mesmo código e o mesmo texto. Com o defeito, o app enviava                                                                                                                                                                        |
| fid2-02          | O ciclo envia como o `Mailer` do PHP: com a casca do portal (`MailLayout::wrap`) e sem as trocas do teste de entrega (`enabled`, `host`); remetente inválido → `ENDERECO_INVALIDO`                                                                                                                                                                                                                                                                                                                           | o mesmo arquivo ("fid2-02…"): uma mensagem de cada lado, iguais depois de normalizar o código `PORTAL-XXXXXX`, com `<!DOCTYPE html>` e o título. Com o defeito, o corpo saía cru                                                                                                                                                                       |
| fid2-03          | **Núcleo.** Tradutor de `index.php?m=auth&a=…`: `a` vazio → `/`; `a` desconhecido → sem destino (o PHP responde 404, `index.php:55`); `forgot`, `reset&token=…`, `profile`, `security`, `notifications` e `portal` traduzidos                                                                                                                                                                                                                                                                                | `diferencial/nucleo-tradutor.test.ts` (casos novos de `m=auth`): 13 casos falhavam com o tradutor da HEAD                                                                                                                                                                                                                                              |
| fid2-04          | **Núcleo.** E-mail `tab=`: só os sete nomes do PHP, em minúsculas e exatos (`ABAS_DO_EMAIL`, um `Map`: `LOG`, `Queue`, `constructor`, `__proto__`, `toString` e `hasOwnProperty` caem na aba Configuração, com `exato: false`)                                                                                                                                                                                                                                                                               | o mesmo arquivo (casos de `tab=`)                                                                                                                                                                                                                                                                                                                      |
| fid2-05          | A coluna "Teste que prova" de §5 e a lista de §7.2 citam os arquivos reais e o caso, e dizem quando a prova é só de integração; nota no começo de §7 com o que ficou fora dos diferenciais (AD8–AD10 "feito, sem diferencial"); XA21 ganhou caso próprio; o `unidade/docs-ancoras.test.ts` passou a conferir todo caminho de teste entre crases em todos os documentos                                                                                                                                       | `unidade/docs-ancoras.test.ts` ("cada teste citado entre crases existe": falha com o porte-administracao.md da HEAD, 17 arquivos); `integracao/administracao-email.test.ts` ("XA21: os itens do Node…", falha com o item do Node trocado)                                                                                                              |
| web2-01          | `GET /conta/perfil` traz `gravacaoBloqueada` (o gravador não alcança a conta: administrador com `DB_CONTAS_PELA_VISAO=1`, DA2/XA27). "Meu perfil" mostra o aviso de conta de administrador (o mesmo da "Senha e 2FA"), Nome e Telefone só leitura e "Salvar" desligado, em vez de deixar digitar e recusar no envio                                                                                                                                                                                          | `integracao/usuario-do-banco.test.ts` (pdf2-04: `true` para o administrador, `false` para a conta comum) e `e2e/administracao-conta.spec.ts` ("web2-01…": aviso, campos só leitura, "Salvar" desligado). Os dois falhavam antes                                                                                                                        |
| web2-02          | O aviso de migrações pendentes no topo não oferece mais "Aplicar agora" (a tela de Atualizações só lê, XA24): diz que a aplicação é feita no servidor, pelo responsável, com `sudo unificar-migrar --aplicar`, e o botão passou a "Ver atualizações"                                                                                                                                                                                                                                                         | `e2e/administracao-sistema.spec.ts` ("visão geral com os números; aviso de migração pendente…"): falhava com "Aplicar agora" no aviso                                                                                                                                                                                                                  |
| carga_deploy2-01 | "Testar entrega": a trava (`GET_LOCK('unificar:email-teste:<md5 do banco, 7>', 5)`; o banco no nome desde a junção da etapa 6b), a contagem da hora e o INSERT em `mail_tests` na mesma conexão dedicada. Antes, a trava ficava numa conexão e a contagem pedia outra do mesmo pool (10): dez testes simultâneos seguravam as dez esperando a trava, o dono dela não conseguia a segunda e a API inteira parava. Sem a trava em 5 s, o código novo `OCUPADO` ("Outros testes de e-mail estão em andamento…") | `integracao/administracao-email.test.ts` ("carga_deploy2-01…"): 20 testes juntos com o pool padrão, todos respondem, 12 gravados e o `/auth/me` responde em menos de 2 s. Com o defeito, o prazo de 15 s estourava                                                                                                                                     |
| carga_deploy2-02 | Visão `unificar_webapp_redefinicoes` (`mariadb/webapp-visoes.sql`): só conta que não é administradora e validade de até 30 minutos depois do `created_at`, com `CHECK OPTION`. O INSERT do pedido vai só por ela em produção (`tabelaDeRedefinicoes`, `nucleo/recuperacao.ts`); `password_resets` perdeu o INSERT na lista (`webapp-privilegios.txt`); o ensaio local confere como o usuário do Node; README do deploy (§20)                                                                                 | `integracao/usuario-do-banco.test.ts` (INSERT direto recusado, 1142; pedido para o administrador pela visão, 1369; validade de 2099 pela visão, 1369; a recuperação de uma conta comum grava pela visão) e `unidade/implantacao.test.ts` ("carga_deploy2-02…"). Com a lista e o código da HEAD, três falhas — o pedido para o administrador era aceito |
| carga_deploy2-03 | A auditoria `perms.group_save` leva no máximo 1 000 ids em `membros.entrou` e `membros.saiu`, com `totalEntrou` e `totalSaiu` quando corta (`membrosParaAuditoria`). Antes, um grupo com cerca de 11 mil membros novos estourava o TEXT de `audit_log.details` (64 KiB) e não sobrava nenhuma linha de auditoria                                                                                                                                                                                             | `integracao/administracao.test.ts` ("carga_deploy2-03…": 12 000 membros num gesto, a linha existe e tem menos de 64 KiB). Com o defeito, nenhuma linha                                                                                                                                                                                                 |

### 18.2 Estado final dos requisitos afetados

| Requisito    | Estado                 | Observação                                                                                                                            |
| ------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| AD3–AD7      | feito                  | o IP do NAT (`LOGIN_IP_EXEMPT`) sem o teto do IP (XA1); em produção, o pedido só pela visão de redefinições, que recusa administrador |
| AD8–AD10     | feito, sem diferencial | "Meu perfil" já chega bloqueado para a conta fora do alcance do gravador; "Meus acessos" provado só na integração (§7)                |
| AD44–AD47    | feito                  | auditoria do grupo com teto de ids e os totais (XA12)                                                                                 |
| AD69–AD74    | feito, sem diferencial | testes simultâneos não prendem o pool; `OCUPADO` quando a trava não vem em 5 s                                                        |
| AD79–AD83    | feito, sem diferencial | XA21 com caso de integração; o tempo limite do DNS sem caso próprio                                                                   |
| AD84–AD89    | feito                  | o ciclo do recebimento (AD88) com diferencial contra o PHP (XA22): respeita "Enviar e-mails" e sai com a casca                        |
| AD100        | feito                  | o aviso do topo manda ao comando do servidor, sem "Aplicar agora" (XA24)                                                              |
| AD120 (NC63) | feito                  | `m=auth` com os padrões do `auth.php` e `a` desconhecido sem destino; `tab=` do E-mail exato, como o PHP                              |
| §15.3        | atualizado             | o Node só cria pedido de senha pela visão de redefinições                                                                             |

### 18.3 Divergências novas ou alteradas

- **XA1 (complemento).** Os IPs e redes de `LOGIN_IP_EXEMPT` ficam sem o teto
  da recuperação por IP, como no login; o teto por conta continua. O PHP não
  tem teto nenhum (PDA1).
- **XA22 (alterada).** O ciclo do recebimento envia como o PHP: só com
  "Enviar e-mails" ligado, com a casca e o remetente da configuração.
  Desligado, nada sai e nada é gravado (o PHP também não grava: o ciclo dele
  não passa pelo `MailTester`). Quando envia, continua contando no limite de
  12 por hora com a linha de caminho `smtp` em `mail_tests`.
- **Teste de entrega com `OCUPADO`.** Código novo, sem par no PHP, que não tem
  trava nenhuma (PDA19).
- **Aviso de migrações pendentes.** O PHP oferece "Aplicar agora"; o app manda
  ao comando do servidor, porque a tela só lê (XA24).
- **Auditoria do grupo.** O PHP audita só `{name}`; o app acrescenta as
  concessões e os membros (XA12) e, com mais de 1 000 ids de um lado, corta a
  lista e guarda o total.
- **Auditoria do teste de recebimento.** O app grava `mail.inbox.test`; o PHP
  falha antes de gravar (PDA22).
- **Pedido de senha para administrador.** O app nunca o cria (o gravador não
  alcança a conta, XA3), e agora o banco também recusa (carga_deploy2-02).
  Até a virada, o PHP continua aceitando o pedido feito pela tela dele.

### 18.4 Defeitos do PHP achados nesta rodada

PDA22 (o teste de recebimento termina em "Erro interno" depois de enviar, e
sem auditoria), achado pelo diferencial do ciclo no PHP 8.4 (§6). Não foi
corrigido no PHP. Não é urgente para a produção: não é de segurança, não
expõe dado e não perde dado (o resultado do teste está na sessão e aparece ao
abrir a aba de novo); perde-se só a linha de auditoria do teste.

### 18.5 O que não foi feito nesta rodada, e por quê

- **O diferencial do "Meus acessos"** (HTML do PHP × `GET /conta/perfil`):
  a correção sugerida aceitava marcar AD8–AD10 como "feito, sem diferencial",
  e foi o que se fez. O cálculo do efetivo é o mesmo da ficha, que tem
  diferencial (`diferencial/admin-gestos.test.ts`); o risco é de
  apresentação.
- **XA16 e XA21, em parte.** A trava compartilhada da limpeza e o tempo limite
  do DNS do diagnóstico continuam sem caso próprio (a coluna de §5 diz isso).
- **Passo novo na contingência** (`migracao-total.md` §8.12) para apagar
  `password_resets`: com a visão, o Node não cria pedido para administrador, e
  o pedido de uma conta comum vence em 30 minutos. (Revisto em 23/12/2026: o
  antigo R1 deixou de existir; o R2 volta ao retrato da virada, de antes de
  qualquer pedido gravado pelo Node.)

### 18.6 Verificações finais da rodada

Em 23/12/2026, no worktree desta etapa, pelo `pesado.sh`, com o banco de
teste recriado (`scripts/banco-local.php --recriar`) antes do `pnpm test` e
de novo antes do e2e:

| Passo                                           | Resultado                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`                   | ok (ESLint e Prettier)                                                                                                                                                                                                                                                                                    |
| `pnpm verificar:permkeys`                       | ok (8 módulos, 248 permissões)                                                                                                                                                                                                                                                                            |
| `pnpm test`                                     | shared 494, db 78, documentos 82; API 1 358 testes em 104 arquivos (2 arquivos de medição pulados, só com a variável; 13 casos pulados no total)                                                                                                                                                          |
| `pnpm e2e --workers=2`                          | 179 testes, build de produção (os de §18.1 incluídos), na segunda execução; a primeira teve 1 falha de corrida em Documentos (abaixo)                                                                                                                                                                     |
| `tests/caracterizacao/verificar.php`            | OK: 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                                                                                                                                                                                                                           |
| `bash -n` e `shellcheck -x`                     | ok em `ensaio/ensaio-local.sh` (o único `.sh` mexido nesta rodada); o passo `validar` do ensaio passa o shellcheck em todos os `.sh`                                                                                                                                                                      |
| ensaio local (`ensaio.sh`, roteiro desta etapa) | rc 0 em `subir`, `validar`, `webapp`, `backup` (143 tabelas idênticas), `administracao` (22 de 22 migrações; as duas recusas novas do carga_deploy2-02: INSERT direto em `password_resets` com 1142 e pedido para o administrador pela visão `unificar_webapp_redefinicoes` com 1369), `parar` e `limpar` |

O ensaio roda como o usuário `deploy`, que não entra na pasta de trabalho
desta etapa: rodou de uma cópia do worktree em `/srv` (clone mais os
arquivos da árvore de trabalho), apagada no fim, como nas rodadas
anteriores.

**O que a rodada final pegou** (corrigido antes do commit, com os testes
acima passando):

- O `administracao.test.ts` deixava o módulo Intranet com
  `show_in_topbar = 0` ao terminar; no mesmo banco, o e2e do shell (que
  espera a Intranet no topo) falhava depois dele. O `afterAll` passou a
  devolver o módulo ao estado da instalação.
- Ambiente: um IMAP falso órfão, de uma execução interrompida desta
  rodada, segurava a porta e fazia o `administracao-email` pular os casos
  (o teste pula quando o falso não sobe). Parado pelo PID; a rodada final
  rodou sem ele.
- Ambiente: o `medir-documentos` recusa banco sem um segmento de teste no
  nome; a rodada usou um banco `…_teste`, como na rodada 1.
- A primeira execução do e2e com `--workers=2` falhou no web-04 de
  `documentos-correcoes.spec.ts` (contador de usuários da Enfermagem em
  "3" no lugar de "2"; os outros 15 testes, os exclusivos, não chegaram a
  rodar). O DOC-29 (`documentos-configuracao.spec.ts`) e o web-09
  (`documentos-correcoes2.spec.ts`) incluem a Rita nos usuários da
  Enfermagem e a tiram no fim, e podiam rodar ao lado do web-04 e do DOC-28,
  que leem esse contador. Os dois passaram a ser exclusivos
  (`EXCLUSIVO_TAG`, a convenção de `e2e/apoio/exclusivo.ts`: rodam um de
  cada vez, depois dos outros). A corrida não é desta rodada (os quatro
  testes são de Documentos) e depende de quais arquivos o Playwright põe
  lado a lado; a segunda execução, já com a marca, passou inteira.

---

## 19. Revisão: correção das correções (23/12/2026)

A verificação independente das correções das rodadas 1 e 2 achou quatro
itens: duas correções de segurança que resolviam pela metade (seg1-02,
seg1-04) e duas contradições de rastreabilidade neste documento (fid1-04,
fid3-01). Cada correção de código tem um teste que falhava antes: o defeito
foi reintroduzido (o código da rodada 2, como mutante) para provar que o
teste o pega, e desfeito. Nenhum item mexe no núcleo além do comentário da
fila (`nucleo/email/fila.ts`) e do serviço da recuperação, que é do módulo.
Os itens de documentação ganharam teste também: o `unidade/docs-ancoras.test.ts`
confere o estado dos requisitos entre o §14.2 e o §16.7 e o que o §14 diz da
tela, e falha com o documento da rodada 2.

### 19.1 Correções, por achado

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Teste que prova (e o mutante que ele pega)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-02 | Com o PHP como executor da fila (`cron.executor` = `php` ou ausente, o padrão até a virada), o pedido de recuperação não grava mais nada na fila: o e-mail sai NA HORA pelo envio do núcleo (`enviarEmail`, com a trava de rede `conferidorDeDestino`), como o `forgot_send` do PHP, e o link fica só na memória do pedido e na conversa com o SMTP (`nucleo/recuperacao.ts`, `processarPedido`; desfechos novos `enviado` e `envio_falhou`). Falha do envio não é refeita, como no PHP; o log leva só o id da conta e o código. Com o Node como executor, a fila com o corpo guardado, como na rodada 1. `corpoDaRedefinicaoParaAFila` saiu de `nucleo/linkDeRedefinicao.ts` (entraram `executorDaFilaEhNode` e `corpoProntoDaRedefinicao`, este só para o envio na hora). O e2e de "Esqueci minha senha" passou a rodar com o Node como executor (o estado depois da virada) e lê o corpo guardado. O envio na hora roda depois da resposta, dentro do processo da API: ganhou teto por processo (`LIMITES_RECUPERACAO.enviosNaHora` = 4, em `packages/shared`), conferido e reservado sem `await` no meio; no teto, o pedido não grava link nem manda e-mail, e o log leva só o id e `ENVIOS_SIMULTANEOS` (desfecho `envio_ocupado`) | `integracao/conta-administracao.test.ts` ("seg1-02: com o PHP como executor…": para executor ausente, `php` e `PHP`, o e-mail chega ao SMTP falso sem rodada de fila, o link é o do pedido gravado, nenhuma linha de `mail_queue` com `token=` de 64 hexadecimais; SMTP fora do ar, o pedido gravado, nada na fila, o log com `CONEXAO` e o id). Mutante 1 (o código da rodada 2: o link pronto na fila) → "tempo esgotado esperando" (nada chega ao SMTP); mutante 2 (envia na hora E guarda o link na fila) → a fila não está vazia. `diferencial/admin-gestos.test.ts` ("seg1-02: … o mesmo e-mail do forgot_send do PHP": o mesmo gesto nos dois lados, a mesma mensagem fora destino e token, nada na fila; mutante 1 → "o app mandou na hora: expected undefined"). `diferencial/admin-rotinas-semeado.test.ts` (banco semeado: os três e-mails chegam na hora, nenhuma linha da fila com o link; o cron do PHP e as tarefas do Node entregam só os testes de entrega; mutante 1 → "expected +0 to be 3"). Teto dos envios na hora (`LIMITES_RECUPERACAO.enviosNaHora`): `integracao/conta-administracao.test.ts` ("seg1-02: os envios na hora têm teto…": seis pedidos do NAT do hospital com o SMTP demorando, quatro enviados, dois recusados com `ENVIOS_SIMULTANEOS` sem link no banco, a vaga volta; mutante sem teto → "tempo esgotado esperando") |
| seg1-04 | `procedenciaDoPedido` (`contextos/origem.ts`): com `Sec-Fetch-Site`, só `same-origin` é do app; sem ele, o `Origin`, se veio, tem de ser o do app, senão o `Referer`, se veio, tem de ser da origem do app; de fora ou ilegível é de fora. `GET /admin/email/layout/previa` usa os valores do endereço só com procedência do app; de fora → 403 `origem`; sem prova nenhuma → os valores são ignorados e sai a prévia do que está salvo. O quadro da tela (`Layout.tsx`) ganhou `referrerPolicy="same-origin"`: a página do app é `no-referrer` (helmet), e sem isso um navegador sem Fetch Metadata nunca provaria a procedência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `integracao/administracao-email.test.ts` ("GET da prévia…": sem `Sec-Fetch-Site`, `Referer` de fora, com a origem do app só na consulta, de um domínio que começa com a origem do app, ilegível, `Origin` de fora e `Origin: null` com `Referer` do app → 403 sem o link do atacante no corpo; sem prova → os salvos; `Referer` e `Origin` do app → os valores). Mutante (a condição da rodada 2, só `Sec-Fetch-Site`) → `{"referer":"https://atacante.example/"}: expected '<!DOCTYPE html>…' not to contain 'atacante.example/entrar'`. E2e `administracao-email.spec.ts` (o quadro com `referrerpolicy="same-origin"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| fid1-04 | As linhas AD65–AD92 do §14.2 passaram a "feito, sem diferencial (pendente: teste de entrega e de recebimento pelo PHP, §17.4)", como no §16.7 (a de AD84–AD89 diz que o ciclo do AD88 tem diferencial desde o §18.2); o §17.1 agora descreve o que está no documento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `unidade/docs-ancoras.test.ts` ("o §14.2 (a web) não dá como só "feito" o que o §16.7 dá como "sem diferencial"": com o documento da rodada 2 acusa AD65–AD68, AD69–AD74, AD75–AD78, AD79–AD83, AD84–AD89 e AD90–AD92)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| fid3-01 | A linha AD93–AD101 do §14.2 descreve o aviso do topo "com o comando do servidor e o 'Ver atualizações' (web2-02, XA24)"; "Aplicar agora" só aparece onde descreve o PHP (AD100) e as divergências                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `unidade/docs-ancoras.test.ts` ("o §14 (a web) não descreve o "Aplicar agora"…": falha com o documento da rodada 2); e2e `administracao-sistema.spec.ts` (o aviso sem "Aplicar agora", com o comando e "Ver atualizações")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Além dos quatro itens, a rodada completa desta correção mostrou dois testes
da etapa que falhavam por acaso, sem defeito no código; cada um foi
estabilizado e a falha foi reproduzida de propósito:

- `diferencial/admin-calculos.test.ts` (higiene da restauração, modos
  `apagar` e `manter`): sem uma época válida antes, a nova é o relógio de
  cada lado (`time()` no PHP, `UNIX_TIMESTAMP()` no SQL), que rodam um depois
  do outro; o segundo virou entre os dois (1798068131 × 1798068132). A época
  passou a ser comparada com folga de 5 s (o resto, inteiro); no modo
  `cancelar` (época no futuro) continua exata. Prova: com uma espera de
  1,1 s entre os dois lados, a comparação antiga falha nos dois modos e a
  nova passa.
- `diferencial/admin-rotinas-semeado.test.ts`: "já há uma execução de
  fila-email em andamento". A trava das tarefas (`GET_LOCK('unificar:tarefa:<nome>')`)
  é do servidor MariaDB, não do banco, e outra frente da máquina compartilhada
  rodava ao mesmo tempo o `nucleo-tarefas.test.ts`, que segura a trava de
  propósito. As execuções do Node no teste esperam a vez (até 30 tentativas,
  1 s entre elas) quando a saída diz que a trava está com outro; uma trava
  presa pelo próprio teste continuaria falhando. Não reproduzido de propósito:
  tomar a trava do servidor derrubaria os testes das outras frentes.

### 19.2 Estado final dos requisitos afetados

| Requisito  | Estado                 | Observação                                                                                                                                                                                       |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AD3–AD7    | feito                  | o link de redefinição nunca fica em claro no banco: pela fila, guardado (executor Node); na hora, sem fila e com teto por processo (executor PHP), com diferencial contra o `forgot_send` (XA30) |
| AD65–AD89  | feito, sem diferencial | pendente: entrega e recebimento rodados pelo PHP (§17.4), menos o ciclo do recebimento (AD88), que tem diferencial (§18.2); §14.2 alinhado com o §16.7 e o §18.2                                 |
| AD90–AD92  | feito, sem diferencial | a prévia por GET só usa valores com procedência do app; sem prova, os salvos (XA31)                                                                                                              |
| AD93–AD101 | feito                  | §14.2 descreve o aviso como está (comando do servidor e "Ver atualizações")                                                                                                                      |

### 19.3 Divergências alteradas

- **XA1.** O e-mail da recuperação vai pela fila só com o Node como executor;
  com o PHP como executor, sai na hora (depois da resposta, como antes).
- **XA30.** Reescrita: o link pronto nunca é gravado; com o PHP como
  executor, envio na hora, sem fila, como o PHP. Fica igual ao PHP também
  que a falha desse envio não é refeita.
- **XA31.** Reescrita: sem `Sec-Fetch-Site`, o `Origin` ou o `Referer`
  decidem; sem prova nenhuma, os valores do endereço são ignorados.

### 19.4 Decisões desta rodada

- **Envio na hora em vez de "enfileirar só na falha"** (a correção sugerida
  dava as duas saídas). Uma mensagem enfileirada já no formato guardado
  sairia pelo cron do PHP com o marcador no lugar do link — um e-mail
  quebrado —, e enfileirar com o link pronto é o defeito. Sem fila, o
  comportamento é o do PHP: o `forgot_send` também não refaz o envio.
- **Sem prova de procedência, a prévia do que está salvo** (e não 403): é o
  que o GET do PHP mostra sem valores, e um navegador sem Fetch Metadata que
  cortou o `Referer` ainda vê a prévia (só não a dos valores não salvos).
- **O e2e de "Esqueci minha senha" com o Node como executor** durante o
  teste (o banco do e2e não define `cron.executor`): o SMTP de teste do e2e
  é do arquivo do E-mail, que roda ao lado e apaga `mail.*` no fim; o envio
  na hora está provado na integração e no diferencial.
- **Teto de 4 envios na hora por processo da API** (`LIMITES_RECUPERACAO.enviosNaHora`,
  em `packages/shared`, fácil de trocar). No PHP, o envio acontece dentro do
  pedido e o pool do PHP-FPM limita quantos acontecem juntos; no Node ele
  roda depois da resposta, e sem teto um surto de pedidos (do NAT do hospital,
  sem o teto do IP) abriria uma conversa SMTP por pedido. No teto, o pedido é
  descartado antes de gravar o link (a pessoa pede outro, como num PHP
  sobrecarregado) e não conta no limite da conta. Só vale com o PHP como
  executor; com o Node, a fila já serializa.

### 19.5 Defeitos do PHP achados nesta rodada

Nenhum.

### 19.6 O que não foi feito nesta rodada, e por quê

- Os diferenciais de AD65–AD92 (teste de entrega e de recebimento rodados
  pelo PHP) continuam pendentes, pelo motivo do §17.4; esta rodada só alinhou
  o estado no §14.2.
- **Núcleo, só relatado:** a trava das tarefas agendadas
  (`GET_LOCK('unificar:tarefa:<nome>')`, `nucleo/tarefas/executor.ts`) é do
  servidor MariaDB inteiro. Com um banco por servidor (a produção) não muda
  nada; dois bancos do mesmo servidor (uma instância de testes ao lado da de
  produção, ou as frentes desta máquina) bloqueiam a tarefa um do outro, que
  sai com "já há uma execução … em andamento" e código 0. Não bloqueia esta
  etapa; a revisão do núcleo decide se o nome passa a levar o banco.

### 19.7 Verificações finais da rodada

Entre 23 e 24/12/2026, no worktree desta etapa, pelo `pesado.sh`, com o banco
de teste recriado (`scripts/banco-local.php --recriar`, num banco `…_teste`,
que o `medir-documentos` exige) antes do `pnpm test` e de novo antes do e2e:

| Passo                                | Resultado                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm typecheck`, `pnpm lint`        | ok (ESLint e Prettier)                                                                                                                           |
| `pnpm verificar:permkeys`            | ok (8 módulos, 248 permissões)                                                                                                                   |
| `pnpm test`                          | shared 494, db 78, documentos 82; API 1 364 testes em 104 arquivos (2 arquivos de medição pulados, só com a variável; 13 casos pulados no total) |
| `pnpm e2e --workers=2`               | 179 testes, build de produção, na primeira execução                                                                                              |
| `tests/caracterizacao/verificar.php` | OK: 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                                                                  |
| ensaio local                         | não rodado: nada em `deploy/vps/` nem nos privilégios mudou nesta rodada                                                                         |

---

## 20. Fechamento (24/12/2026)

Conferência final da etapa 3: a crítica de completude (o PHP × AD1–AD121 ×
o código × os testes × os documentos), as correções com teste, a rodada limpa
numa cópia limpa do ramo e a medida da velocidade (§21).

### 20.1 Crítica de completude

| Frente                                               | O que se conferiu                                                                                                                                                                                                                                                                                 | Achado                                                                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requisitos AD1–AD121                                 | cada requisito do §2 contra o código, as telas e o teste citado nos estados (§16.7, §17.2, §18.2, §19.2)                                                                                                                                                                                          | AD119 pendente (a inversão do catálogo); AD65–AD92 e AD118 sem diferencial; a lista de usuários, a ficha com gerador e o "Meus acessos" sem diferencial próprio (§20.4) |
| Divergências XA1–XA34                                | cada linha do §5 e o teste citado (o `docs-ancoras` confere que o arquivo existe)                                                                                                                                                                                                                 | nenhuma sem teste; a XA35 é nova (§20.2)                                                                                                                                |
| Defeitos PDA1–PDA22                                  | a reprodução de cada um                                                                                                                                                                                                                                                                           | o PDA23 é novo, achado pelo diferencial novo do AD118                                                                                                                   |
| Item de fechamento do plano (`migracao-total.md` §5) | tradutor (AD120, `diferencial/nucleo-tradutor.test.ts`); roteiro ([`roteiro-administracao.md`](roteiro-administracao.md), executado no §16.3); colunas lidas e gravadas (§8, `integracao/usuario-do-banco.test.ts`); rotinas com diferencial (§16.2, `diferencial/admin-rotinas-semeado.test.ts`) | completo                                                                                                                                                                |
| Documentos                                           | este arquivo, `migracao-total.md`, `README.md`, `arquitetura.md` e `deploy/vps/README.md`                                                                                                                                                                                                         | o sumário sem os §§19–21; o `README.md` e o `arquitetura.md` ainda descreviam o catálogo gerado e o `gerar:permkeys`; o item 20 do §6 do plano sem a nota da etapa      |

### 20.2 Correções (cada uma com teste)

1. **AD119, a inversão do catálogo.** O `catalogo.gerado.ts` virou
   `packages/shared/src/permissoes/catalogo.ts`, escrito à mão (o conteúdo é o
   mesmo; só o cabeçalho mudou). O gerador `scripts/gerar-permkeys.mjs` virou
   o **conferidor** `scripts/conferir-catalogo.mjs` (`pnpm conferir:catalogo`;
   `pnpm verificar:permkeys` continua como nome antigo do mesmo comando): roda
   o `scripts/exportar-manifestos.php` e falha, dizendo a chave, se o
   `CATALOGO`, os `SLUGS`, os `PERM_KEYS` (inclusive a ordem) ou as abas dos
   painéis (`PAINEIS_DOS_MODULOS`) divergirem dos `module.php`; com
   `--mostrar` imprime o `catalogo.ts` que os `module.php` dão, para colar ao
   portar uma mudança do PHP. Enquanto o PHP existir, quem muda um muda o
   outro. No TypeScript, o tipo `PermKeyConfereComOCatalogo` obriga a lista
   literal do `PermKey` a ser a mesma que o `CATALOGO` dá (uma ação nova só de
   um lado não compila). Testes: `diferencial/menu-e-marca.test.ts` ("catálogo
   escrito à mão (AD119)": o conferidor passa; com uma cópia dos `module.php`
   com um recurso novo na Intranet ou uma aba escondida em Documentos, falha
   com a chave na mensagem) e `packages/shared/test/permissoes.test.ts`
   (`PERM_KEYS` igual à lista derivada do `CATALOGO`, `SLUGS`, presets que
   casam com alguma chave, `PermKey` inválido não compila). O exportador
   (`exportar-manifestos.php`) fica até o PHP sair (etapa 11), como lado PHP
   do conferidor; ele passou a exportar também as abas dos painéis.
2. **AD118, o acesso padrão do Moodle num módulo `'todos'`** (achado pelo
   diferencial novo). O Node gravava uma concessão `allowed=1` para cada
   chave do preset; o PHP, com o `Access::set` e o `migrate_role_grants.php`
   (`Perms::setUserGrants`), grava só o que difere da herança: num módulo
   `'todos'` (o "Meu espaço"), nada para o preset completo e negações
   (`allowed=0`) para um preset menor. `nucleo/acessosPadrao.ts`
   (`registrosDoAcessoPadrao`) passou a fazer a mesma conta. Teste:
   `diferencial/admin-acessos-padrao.test.ts` (contas gêmeas para cada preset
   de cada módulo e uma combinada: as mesmas linhas em `permission_grants`
   nos dois lados).
3. **Diferenciais que faltavam (§17.4).**
   `diferencial/admin-acessos-padrao.test.ts` (AD118: o laço do `Auth` com o
   `Access::set` e o `migrate_role_grants.php` numa cópia × o
   `acessosPadraoDoMoodle` do Node noutra; o PDA23 no primeiro caso) e
   `diferencial/admin-email-entrega.test.ts` (AD69–AD74 e AD84–AD89: o teste de
   entrega pelo SMTP direto e pela fila, o destino inválido e o teste de
   recebimento contra o mesmo `imap_falso.py`, com a senha certa, a errada e
   POP3; mesmas mensagens no SMTP falso, mesmas linhas de `mail_tests`,
   `mail_queue` e auditoria, menos o que a XA18 e a XA19 mudam). Rodam no PHP
   8.3 e no 8.4.
4. **Documentos.** O sumário, a XA28, a XA35 e o PDA23; o `README.md` e o
   `arquitetura.md` (§6, §7 e a árvore) com o catálogo escrito à mão e o
   conferidor; a nota da etapa 3 no item 20 do §6 de `migracao-total.md` e a
   medida da etapa no §11.7.
5. **O diferencial do XA35, independente da ordem** (achado pela rodada
   limpa, §20.5). O caso dependia de o banco de testes ainda estar sem a
   linha de `enfermagem` em `modules`; outro arquivo da mesma execução abre
   Administração > Módulos no PHP (AD49), que insere as linhas que faltam,
   antes da cópia. O teste agora apaga a linha do módulo escolhido na própria
   cópia, como no banco instalado; provado com todas as linhas presentes e
   com o banco recém-criado, no PHP 8.3 e no 8.4.

### 20.3 Estado final dos requisitos

Igual ao §16.7, com as correções das rodadas (§17.2, §18.2, §19.2), menos
estas linhas:

| Requisito | Estado                                                                                       | Onde                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| AD8–AD10  | feito, sem diferencial (o cálculo é o da ficha, que tem; §18.5)                              | perfil e "Meus acessos"                                                                                                                       |
| AD28–AD35 | feito; diferencial dos gestos de gravação (`diferencial/admin-gestos.test.ts`), não da lista | a lista de até 500 do PHP × as páginas do Node ficou sem diferencial (§20.4)                                                                  |
| AD36–AD43 | feito; diferencial dos cenários escritos à mão (`diferencial/admin-gestos.test.ts`)          | o gerador com semente fixa ficou de fora (§20.4)                                                                                              |
| AD65–AD92 | feito, com diferencial                                                                       | `diferencial/admin-email-entrega.test.ts` (entrega e recebimento), `diferencial/admin-email-ciclo.test.ts` (o ciclo pela tela) e os do núcleo |
| AD118     | feito, com diferencial                                                                       | `diferencial/admin-acessos-padrao.test.ts`; XA35 e PDA23                                                                                      |
| AD119     | feito                                                                                        | `catalogo.ts` escrito à mão e `pnpm conferir:catalogo` (§20.2)                                                                                |

### 20.4 O que fica

- **Diferenciais que ficam de fora**, com o risco: a lista de usuários do
  PHP (até 500, com busca) × as páginas do Node concatenadas, e a ficha com
  gerador de semente fixa. Os gestos que gravam já são comparados com o PHP
  (`diferencial/admin-gestos.test.ts`) e a lista tem integração e medição
  (§16.5); uma diferença de ordem ou de contagem por módulo só apareceria no
  roteiro (ADM-02 a 07).
- **Decisões do dono**, ainda como padrão a confirmar (§16.8): DA1 a DA6.
- **PDA1** no PHP em produção (§6), e o PDA23, que não é urgente.
- **ACESSO-32**, com o Moodle de homologação, e as esperas de 15 minutos das
  travas, à mão (§16.3).
- **Etapa 11**: a rota `/index.php` com o tradutor; a troca dos arquivos do
  roteiro do portal pelo `roteiro-administracao.md`; e, quando o PHP sair, o
  `exportar-manifestos.php` e o conferidor (o `catalogo.ts` fica como fonte).
- **Núcleo, só relatado** (§19.6): a trava das tarefas é do servidor MariaDB
  inteiro.

### 20.5 Rodada limpa final

Em 24/12/2026, numa cópia limpa do ramo (`git clone` do worktree, sem
`node_modules` nem `dist`, com o `config/config.php` da máquina copiado), pelo
`pesado.sh`, no commit `58f4e14`, com o banco de teste recriado
(`scripts/banco-local.php --recriar`, num banco `…_teste`) antes do
`pnpm test`, do e2e e dos diferenciais:

| Passo                                         | Resultado                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline`    | ok                                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm typecheck`, `pnpm lint`                 | ok (ESLint e Prettier)                                                                                                                                                                                                                                                                                                                                                               |
| `pnpm verificar:permkeys`                     | ok: "catálogo do TypeScript igual ao dos module.php (8 módulos, 248 permissões, 4 painéis)."                                                                                                                                                                                                                                                                                         |
| `pnpm test`                                   | shared 498, db 78, documentos 82; API 1 370 de 1 384 (13 pulados) e 1 falha do ambiente da rodada: o caso de `implantacao` que roda o comando do operador com outro usuário não atravessa a pasta temporária que a rodada apontou para o rascunho (`TMPDIR`); com o temporário padrão, o arquivo passa inteiro (56 de 56)                                                            |
| `pnpm e2e --workers=2`                        | 179 testes, build de produção                                                                                                                                                                                                                                                                                                                                                        |
| diferenciais do módulo no PHP 8.4 (`PHP_BIN`) | 190 de 191: o caso XA35/PDA23 dependia de o banco de testes ainda estar sem a linha de `enfermagem` em `modules`, e outro arquivo da mesma execução abre Administração > Módulos no PHP (AD49), que a insere; corrigido (§20.2, item 5)                                                                                                                                              |
| segunda passada, no commit `7d911d7`          | API (`pnpm --filter @unificar/api test`, temporário padrão): 1 370 de 1 384 (13 pulados), `implantacao` inteiro; 1 falha fora do módulo, `intranet-pdf` ("rede bloqueada", do piloto, sem mudança nesta etapa), que recebeu acertos na isca sob a carga da máquina — passou na primeira passada e 3 vezes seguidas sozinha (15 de 15); diferenciais do módulo no PHP 8.4: 191 de 191 |
| `tests/caracterizacao/verificar.php` (8.3)    | OK: 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                                                                                                                                                                                                                                                                                                      |
| `tests/ambiente/testar.php`                   | PASSOU: 199 ok, 0 falha (bancos e porta da etapa)                                                                                                                                                                                                                                                                                                                                    |
| ensaio local                                  | não rodado: o fechamento não mudou nada em `deploy/vps/` nem nos privilégios                                                                                                                                                                                                                                                                                                         |

---

## 21. Velocidade do porte

Números da etapa 3 inteira, para comparar com a etapa 1 (`porte-nucleo.md`
§20), a parte 1 de Documentos (`porte-documentos.md` §20) e o piloto
(`piloto-intranet.md` §13), e para conferir a estimativa do plano
(`migracao-total.md` §5 e §11). Mesmo critério dos portes anteriores: linhas
totais e "de código" (sem linha em branco nem linha só de comentário).
Contados no fechamento (24/12/2026).

### 21.1 O que foi portado (PHP)

Arquivos inteiros onde a etapa portou o arquivo; só os trechos usados onde
portou uma parte (os números de linha do §1.1). Contagem com um script de
rascunho que soma as linhas dos arquivos e trechos abaixo:

| Parte                 | Arquivos e trechos                                                                        |    Linhas | De código |
| --------------------- | ----------------------------------------------------------------------------------------- | --------: | --------: |
| Conta                 | `C/auth.php` 154–333, 414–475, 577–774 e 814–826                                          |       453 |       411 |
| Administração         | `C/admin.php` inteiro, menos o que a etapa 1 portou (29–52, 74, 241–311 e 1396–1700)      |     1 299 |     1 163 |
| Permissões e módulos  | `N/Perms.php`, `N/Access.php`, `N/Modules.php`, `N/AdminPanel.php`                        |       837 |       535 |
| Telas do e-mail       | `C/admin_mail.php`, `N/MailTester.php`, `N/MailDiagnostics.php`, `N/MailInbox.php`        |     2 380 |     1 989 |
| Atualizações de banco | `N/Migrations.php`, `install.php`, `scripts/migrate.php`, `core/views/layout.php` 215–224 |       683 |       480 |
| Checkup (reescrito)   | `N/HealthCheck.php`                                                                       |       905 |       659 |
| **Total**             |                                                                                           | **6 557** | **5 237** |

Fora da conta: o backup (`admin_backup.php`, `N/Backup*.php`, 6 023 linhas),
lido só para a decisão DA1 e trocado pela tela de status e pelo
`unificar-restaurar`; a sonda de exposição (`N/Exposicao.php`, 665), que vira
o `smoke-test.sh --raiz`; o cliente IMAP do Meu espaço (`N/ImapCliente.php`,
402), da etapa 8; e o que o app já tinha antes desta etapa (entrada, troca de
senha, `Totp`, sessão, auditoria, os serviços de e-mail e a fila da etapa 1).

### 21.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `9ec2aea` (o commit anterior à
etapa) até a árvore do fechamento, sem o `pnpm-lock.yaml`: linhas
acrescentadas (arquivos novos inteiros) e removidas.

| Código                                                                                                                                                                                                                                    | Linhas (+) | De código (+) | Removidas |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: | --------: |
| API (`apps/api/src`: e-mail da administração 1 451, rotas da administração 772, checkup 525, ficha 393, comando `unificar-contas` 376, usuários 366, recuperação 285, comando e tela das migrações 417, rota da conta 249, o resto 1 604) |      6 438 |         5 260 |        70 |
| Telas (`apps/web/src`: Administração 4 576, Conta 696, o resto 347)                                                                                                                                                                       |      5 619 |         5 077 |       167 |
| Contratos e mensagens (`packages/shared/src`, quase tudo em `administracao/`)                                                                                                                                                             |      2 027 |         1 430 |         8 |
| Schema (`packages/db`) e scripts (`scripts/`: o conferidor do catálogo e o exportador)                                                                                                                                                    |        282 |           201 |       126 |
| **Total do código**                                                                                                                                                                                                                       | **14 366** |    **11 968** |   **371** |

| Testes                                                                                        |  Linhas (+) | De código (+) |
| --------------------------------------------------------------------------------------------- | ----------: | ------------: |
| Diferenciais contra o PHP (7 arquivos novos, 2 ampliados) e o harness `administracao.php`     |       2 822 |         2 372 |
| Integração (8 arquivos novos e os casos novos em `usuario-do-banco`)                          |       4 305 |         3 846 |
| Unidade da API (casos novos em `implantacao` e `docs-ancoras`) e dos pacotes (`shared`, `db`) | 416 + 1 078 |   347 + 1 001 |
| Apoio da API                                                                                  |         121 |            93 |
| E2E (6 specs novos, 11 ajustados; −591 linhas reescritas)                                     |       2 544 |         2 085 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente`)                       |       1 338 |         1 136 |
| **Total dos testes**                                                                          |  **12 624** |    **10 880** |

Publicação (`deploy/vps`): +1 697 linhas (1 134 de código), −90. Documentos:
esta especificação (~3 160 linhas) e o roteiro `roteiro-administracao.md`
(1 337).

**Proporções** (linhas de código): **2,3 linhas de TypeScript por linha de
PHP portada** (etapa 1: 1,8; Documentos parte 1: 1,7; piloto: 2,9); **2,1 de
testes** (etapa 1: 3,0; Documentos: 1,8; piloto: 3,7); **4,4 no total**
(etapa 1: 4,8; Documentos: 3,5; piloto: 6,6). O código pesa mais que na
etapa 1 porque esta etapa é quase toda tela (§14.1): formulários, ficha de
permissões, as sete abas do e-mail, celular e acessibilidade, e o PHP mistura a
marcação nos controllers (as views estão dentro de `admin.php` e
`admin_mail.php`), contadas uma vez só do lado do PHP.

### 21.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); os gerados por laço ou por
tabela (os presets do AD118, os destinos do tradutor) só aparecem na
execução:

| Tipo                     | Arquivos                                                                                                                                                                                                                               | Casos escritos |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao` e `docs-ancoras` (15); pacotes: `shared` (`administracao.test.ts`, com o gabarito tirado do PHP, `permissoes.test.ts`, `nucleo.test.ts`) e `db` (`schema-confere`) (36)                                             |             51 |
| Integração               | `conta-administracao`, `administracao`, `administracao-email`, `administracao-comandos`, `administracao-lista-consultas`, `administracao-medicoes`, `fila-envio-por-linha`, `operador-do-banco` e os casos novos em `usuario-do-banco` |             85 |
| Diferencial contra o PHP | `admin-gestos`, `admin-calculos`, `admin-email-ciclo`, `admin-email-entrega`, `admin-acessos-padrao`, `admin-revisao1`, `admin-rotinas-semeado`; casos novos em `menu-e-marca` e `nucleo-tradutor`                                     |             36 |
| E2E                      | `administracao-conta`, `-usuarios`, `-formularios`, `-email`, `-sistema`, `-revisao1` e os ajustes nos outros                                                                                                                          |             44 |
| Roteiro executado        | `e2e-ambiente/administracao.roteiro.ts` (ACESSO e ADM contra o app no banco do ambiente de testes)                                                                                                                                     |             53 |
| **Total**                |                                                                                                                                                                                                                                        |        **269** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`), com o SMTP falso e o `imap_falso.py` atendendo os dois lados.

### 21.4 Tempo

Pelas datas dos commits do ramo (UTC; cada etapa vai do commit anterior ao
seu). É relógio de parede: as frentes da migração rodaram em paralelo na
mesma máquina, dividindo as duas vagas do `pesado.sh` e a do `ensaio.sh`, e
os intervalos contam essa espera, que os commits não separam:

| Etapa                                                | De → até (commits)        |      Relógio |
| ---------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                          | 22/12 19:04 → 20:43       |       1 h 39 |
| API                                                  | 22/12 20:43 → 23:24       |       2 h 41 |
| Telas                                                | 22/12 23:24 → 23/12 04:05 |       4 h 41 |
| Publicação                                           | 23/12 04:05 → 12:05       |       8 h 00 |
| Integrar                                             | 23/12 12:05 → 14:17       |       2 h 12 |
| **Construção**                                       |                           |  **19 h 13** |
| Revisão, rodada 1 (4 lentes), verificação e correção | 23/12 14:17 → 17:43       |       3 h 26 |
| Revisão, rodada 2, verificação e correção            | 23/12 17:43 → 20:42       |       2 h 59 |
| Verificação independente e correção das correções    | 23/12 20:42 → 24/12 00:21 |       3 h 39 |
| Fechamento (esta conferência)                        | 24/12 00:21 → ~01:45      |      ~1 h 24 |
| **Total**                                            | 22/12 19:04 → ~01:45      | **~30 h 41** |

Construir (com a publicação) levou ~63% do tempo; revisar, verificar e
corrigir, ~33%; o fechamento, ~5%. As revisões confirmaram 34 achados
(19 na rodada 1, 11 na rodada 2 e 4 nas próprias correções, 2 deles
reabertos de código: seg1-02 e seg1-04), todos corrigidos com teste; o
fechamento achou uma divergência de fidelidade (o acesso padrão do Moodle
num módulo `'todos'`), um defeito novo do PHP (PDA23) e fez o AD119 e os
dois diferenciais pendentes.

Ritmo: ~6 560 linhas de PHP em ~19,2 h de construção ≈ **340 linhas por
hora** só construindo (etapa 1: ~720; Documentos parte 1: ~1 000). No
**nível 1** do plano (construção, as duas rodadas com as correções e o
fechamento: ~27,0 h) ≈ **240 linhas por hora**; no **nível 2** (mais a
verificação independente e a correção das correções: ~30,7 h) ≈
**210**. Sem a espera pelas vagas o número subiria, mas não há como
separá-la pelos commits; a etapa 1 foi medida pelo relógio dos agentes e não
é diretamente comparável.

### 21.5 O que foi mais caro

1. **As telas** (8 achados de web, 4 h 41 de construção, 4 576 linhas só
   na Administração): formulários que perdiam o digitado ao reabrir de uma
   cópia em cache, a lista de usuários no celular, a paginação acessível, o
   foco do 2FA, o aviso de conta que o gravador não alcança. É o maior
   bloco de código da etapa e o que mais pesou na proporção do §21.2.
2. **A recuperação de senha** (6 achados em três rodadas): pedidos que não
   caíam quando a credencial mudava, o link pronto em claro na fila (seg1-02,
   reaberto na correção das correções porque, com o PHP como executor, a
   fila continuava guardando o link), a corrida no uso do token, o IP isento
   do login fora da conta do limite, a visão do banco que deixava pedido de
   administrador.
3. **As telas do e-mail** (9 achados): a prévia do layout aceita de outra
   origem, o "Processar agora" que lia a fila inteira, a trava do teste de
   entrega em outra conexão, o ciclo do recebimento que enviava com "Enviar
   e-mails" desligado e sem a casca do portal, o `tab=` com nomes que não
   são abas. O PHP tem defeitos próprios nessa área (PDA15, PDA22).
4. **A publicação** (8 h 00 de relógio): os privilégios por coluna de
   `users` e as visões, o `unificar-migrar`, o `unificar-contas`, o
   `unificar-restaurar` e o ensaio local completo pelo `ensaio.sh`.

### 21.6 O que os portes anteriores barataram

- **O núcleo da etapa 1**: o envio de e-mail com a trava de rede, a fila, o
  `MailConfig` com a senha cifrada, a casca do portal, a auditoria, o
  tradutor e o executor das tarefas já existiam; as telas do e-mail só os
  usaram (a etapa 1 tinha deixado as telas, o IMAP e o backup para cá).
- **Os apoios de teste**: o `ServidorPhp`/`ClientePhp`, o `copiarBanco` das
  cópias do banco, o SMTP falso e o `imap_falso.py`; os diferenciais desta
  etapa são quase só o gesto e a comparação.
- **O que já estava portado da conta**: a entrada com Moodle, a troca de
  senha, o `Totp` com o anti-replay, a sessão e o cálculo das permissões
  (`permissoes.ts`, das correções do legado); a ficha e os grupos usam o
  mesmo cálculo.
- **O `deploy/vps`** com o runbook, o ensaio local e os testes de
  privilégios por coluna (`usuario-do-banco`, `implantacao`): cada tabela
  nova foi uma linha a mais, não um mecanismo novo.

### 21.7 A estimativa

A §5 do plano dava **4 400 linhas** para a etapa 3 (10 400 com o backup
portado 1:1), no ritmo do bloco C (§11.3: 310 a 464 linhas por hora no nível
1), isto é, ~9,5 a ~14 h no nível 1. Saíram **~6 560 linhas** (sem o backup,
substituído por status e linha de comando, como a DA1 pede) em ~27,0 h no
nível 1, ≈ 240 linhas por hora, abaixo da ponta baixa da faixa. As
linhas a mais vêm de `admin.php` e `admin_mail.php` contados inteiros (a
estimativa contava ~800 de painel e configurações e as telas do e-mail
dentro dos ~4 700 do e-mail) e do checkup contado inteiro (a estimativa
contava metade). O que isso diz para o resto: o bloco C que sobra (aparência,
assistente, backup) deve ser contado na ponta baixa, como a nota da etapa 1
já recomendava, e as telas de CRUD não saíram no ritmo da parte 1 de
Documentos. A nota da etapa 3 no §11.7 do plano refaz a conta.

## 22. Junção com o principal: ajustes da revisão (24/12/2026)

A revisão independente da junção (branch `integra/3`) apontou doze achados
(rev3-01 a rev3-12). O que mudou, cada um com o teste que prova:

| Achado  | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Teste                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| rev3-01 | O diferencial do tradutor passou a esperar os destinos das duas frentes: `m=admin&a=appearance` e `a=surfaces` vão à Aparência (etapa 4); `a=profile` e `a=security`, ao perfil e à tela de senha e 2FA (AD120), conferidos contra o título da tela do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `diferencial/nucleo-tradutor.test.ts`                                                                                                                                                            |
| rev3-02 | O checkup não procura as tabelas do schema que a lista de privilégios deixa sem acesso ao Node (`TABELAS_FORA_DO_NODE`: `brand_themes` até a etapa 11); o "Faltam 1 tabela(s): brand_themes" era falso em produção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `integracao/usuario-do-banco.test.ts` (a lista do checkup igual às linhas com "-" de `webapp-privilegios.txt`; o checkup com só os privilégios da lista)                                         |
| rev3-03 | O teto de bytes por rodada (XA32) vale só para o "Processar agora"; a tarefa `fila-email` voltou a mandar o lote inteiro numa execução, como no núcleo — não muda o ritmo da fila (`porte-nucleo.md` §15.5 e §21.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `integracao/nucleo-fila-memoria.test.ts` (300 corpos de ~1 MB numa execução); `integracao/administracao-email.test.ts` ("XA32 (rev3-03)": o botão para no teto, a rodada sem teto manda o resto) |
| rev3-04 | As referências do teste visual da Aparência (galeria clara e escura) regravadas com o menu da Administração das duas frentes, conferidas: só o menu lateral mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | e2e `aparencia-visual.spec.ts`                                                                                                                                                                   |
| rev3-05 | A tela de entrada reaproveitava o `<input>` da senha como o do código do 2FA (mesma posição na árvore do React): a senha digitada ficava no campo do código, à mostra, e ia no lugar dele ("Código inválido"). Os dois formulários ganharam chave (`key`) e o campo do código nasce vazio. O "esqueci minha senha" do e2e procurava "E-mail" sem `exact` e, com a troca de tela ainda em curso, preenchia o campo da tela de entrada                                                                                                                                                                                                                                                                                                                                                                                                                                | e2e `administracao-conta.spec.ts` ("senha e 2FA" falhava antes e passa; o campo do código vazio; "esqueci minha senha" com o rótulo exato)                                                       |
| rev3-06 | A aba Fila mostra "Esperando a próxima tentativa" e, com alguma esperando, quando a primeira volta; o "Processar agora" explica os zeros; o item "Fila" do diagnóstico conta as que esperam (`porte-nucleo.md` §21.5, item 4). O botão não passa `ignorarEspera`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `integracao/administracao-email.test.ts` ("XN31 (rev3-06)": a linha marcada não sai antes da espera e sai depois)                                                                                |
| rev3-07 | XA36 também no diferencial dos gestos (o PHP esconde o inativo e regrava o grupo sem ele; o app o mostra e o mantém) e no e2e da tela de grupos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `diferencial/admin-gestos.test.ts` e e2e `administracao-usuarios.spec.ts` ("XA36")                                                                                                               |
| rev3-08 | Os prazos de guarda que o Node grava pela visão de configurações (XA37) foram levados ao dono como a DA7 (§4, §12), com o risco e as duas saídas; até a decisão, vale o que está                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                |
| rev3-09 | As telas da Conta e da Administração (com as sete abas do E-mail e a recuperação de senha) medidas nos temas claro, escuro e automático; a camada de contraste do `portal.css` passou a cobrir o link comum do conteúdo, o link dentro de alerta, o `.text-warning-emphasis` fora do selo claro e o link do cartão da tela de entrada (no escuro, 4,24:1, 3,97:1 e 1,7:1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | e2e `aparencia-juncao.spec.ts` ("Conta e Administração no tema …")                                                                                                                               |
| rev3-10 | A rodada completa da junção (testes, e2e, `verificar.php` no 8.3 e no 8.4, ensaio do VPS) foi feita depois destes ajustes. Ela achou mais um vermelho, fora da API: o teste dos códigos de erro do e-mail esperava 18 nos dois ramos, mas cada um acrescentou o seu (`INTERROMPIDO` no núcleo, `REDEFINICAO_VENCIDA` na etapa 3), e juntos são 19. No ensaio do VPS, todos os passos passaram (subir, validar, testar, webapp, tarefas, backup e administracao); o e2e contra o ensaio (`webapp-testar`) falha só no que depende da etapa 11, fora desta junção: a Aparência sem os privilégios de `brand_themes` e de `brand.%` (§3.8 de `porte-aparencia.md`) e as fotos das OS da Manutenção sem `STORAGE_DIR` (a raiz privada); o arrastar de cartão do quadro do Planejamento, que também falhou ali com dois e2e na máquina, passou no e2e local (319 de 319) | `packages/shared/test/nucleo.test.ts`                                                                                                                                                            |
| rev3-11 | O IMAP de teste e a porta muda escolhidos pelo sistema (porta 0) no teste de integração e no e2e do E-mail, em vez de portas fixas fora da faixa da frente                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `integracao/administracao-email.test.ts`, e2e `administracao-email.spec.ts`                                                                                                                      |
| rev3-12 | `arquitetura.md` e o cabeçalho do `catalogo.ts` sem o `gerar:permkeys`: a fonte da Manutenção e a conferência que o `FONTE_TS` fazia ficam no `packages/shared/test/manutencao.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `packages/shared/test/manutencao.test.ts`                                                                                                                                                        |
