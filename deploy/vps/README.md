# VPS — o portal PHP atual, como está, fora da hospedagem compartilhada

Runbook da primeira etapa do estrangulamento: levar o sistema PHP **sem mudar
uma linha dele** da hospedagem compartilhada (Apache) para um VPS Ubuntu
24.04 LTS em São Paulo, com Nginx, PHP-FPM 8.4 e MariaDB. O código novo em
TypeScript (`webapp/`) nasce depois, **ao lado**, no mesmo banco, e o Nginx
passa a mandar cada módulo para o lado que estiver pronto. Nada de big bang:
este documento só cuida de o PHP de hoje rodar bem — e com segurança — no
servidor novo.

> **Migração total (12/12/2026).** O estrangulamento deixou de ser o destino:
> o dono decidiu portar tudo e trocar de uma vez. Este runbook continua
> valendo como a mudança de servidor do PHP, feita semanas antes do dia da
> virada (nunca no mesmo dia). O "Nginx passa a mandar cada módulo para o
> lado que estiver pronto" não acontece mais; o plano está em
> [`webapp/docs/migracao-total.md`](../../webapp/docs/migracao-total.md).

Tudo aqui é configuração como código: os modelos e scripts desta pasta são
o que vai para o VPS, e o **ensaio local** (`ensaio/ensaio-local.sh`) sobe o
sistema atrás desses mesmos modelos antes de qualquer coisa tocar a produção.

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [O que há nesta pasta](#2-o-que-há-nesta-pasta)
3. [Requisitos do VPS](#3-requisitos-do-vps)
4. [Dependências da hospedagem atual — inventariar ANTES](#4-dependências-da-hospedagem-atual--inventariar-antes)
5. [Provisionamento](#5-provisionamento)
6. [O que muda em config/config.php](#6-o-que-muda-em-configconfigphp)
7. [Migração do banco](#7-migração-do-banco)
8. [Primeiro deploy](#8-primeiro-deploy)
9. [Troca de DNS com volta atrás](#9-troca-de-dns-com-volta-atrás)
10. [Checklist de corte](#10-checklist-de-corte)
11. [Atualização de versão](#11-atualização-de-versão)
12. [Cron](#12-cron)
13. [Backup e restauração](#13-backup-e-restauração)
14. [Nginx: o que veio de cada .htaccess](#14-nginx-o-que-veio-de-cada-htaccess)
15. [Canal de denúncias e logs (LGPD)](#15-canal-de-denúncias-e-logs-lgpd)
16. [MariaDB: 11.8 ou 10.11](#16-mariadb-118-ou-1011)
17. [Ensaio local](#17-ensaio-local)
18. [Diagnóstico](#18-diagnóstico)
19. [Depois: a convivência com o Node](#19-depois-a-convivência-com-o-node)
20. [App novo (/app): publicação opcional do Node](#20-app-novo-app-publicação-opcional-do-node)

---

## 1. Visão geral

```
                 Internet (443; 80 só para ACME e redirecionamento)
                                     │
                        ┌────────────▼─────────────┐
                        │ Nginx                    │  regras dos 18 .htaccess,
                        │  /index.php → PHP-FPM    │  HSTS, gzip, cache, log
                        │  resto: estático ou 403  │  sem query string
                        └────────────┬─────────────┘
                     socket unix     │
                        ┌────────────▼─────────────┐
                        │ PHP-FPM 8.4, pool        │  usuário "unificar":
                        │ "unificar"               │  só grava em storage/,
                        └────────────┬─────────────┘  uploads/ e backups/
                     socket unix     │
                        ┌────────────▼─────────────┐
                        │ MariaDB 11.8 LTS         │  só localhost
                        └──────────────────────────┘
   systemd: unificar-cron.timer (hora em hora) · unificar-backup.timer (diário,
            restic → object storage no Brasil) · unificar-restic-check.timer
```

Arrumação no disco (igual à da hospedagem por dentro, para o PHP não perceber
a mudança):

| Caminho                                  | Dono                                  | O que é                                                                                                   |
| ---------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `/srv/unificar/portal/`                  | `deploy` (código), `unificar` (dados) | raiz servida: `index.php`, `assets/`, `uploads/`, `storage/`                                              |
| `/srv/unificar/portal-config/config.php` | `root:unificar` 0640                  | configuração, **fora** da raiz servida (o `core/bootstrap.php` acha sozinho a pasta irmã `<raiz>-config`) |
| `/srv/unificar/backups/`                 | `unificar` 0750                       | pacotes do backup interno do sistema, fora da raiz servida                                                |
| `/srv/unificar/repo/`                    | `deploy`                              | clone do git; o `unificar-publicar` copia daqui para `portal/`                                            |
| `/etc/unificar/unificar.env`             | `root` 0600                           | os segredos do servidor (modelo: `.env.example`)                                                          |

**Dois usuários, de propósito.** `deploy` é dono do código e entra por chave
SSH; `unificar` executa o PHP (FPM e cron), não tem shell e **só grava onde o
código grava em tempo de execução**. Um upload malicioso que conseguisse
executar não teria como reescrever o sistema. O Nginx (`www-data`) só lê o que
é público: `storage/` é 0770 e as pastas privadas de `uploads/` são 0750 — se
uma regra do Nginx sumir, o disco recusa (é a segunda tranca que os
`.htaccess` faziam na hospedagem).

---

## 2. O que há nesta pasta

| Arquivo                                                                                                   | Para quê                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provisionar.sh`                                                                                          | prepara o Ubuntu 24.04 do zero; idempotente (rode quantas vezes quiser)                                                                                                     |
| `.env.example`                                                                                            | modelo do `/etc/unificar/unificar.env` (segredos ficam só no servidor)                                                                                                      |
| `nginx/unificar.conf`                                                                                     | site completo: as regras de **todos** os `.htaccess`, TLS, HSTS, cache, logs                                                                                                |
| `nginx/unificar-php.conf`                                                                                 | a passagem para o PHP-FPM (script fixo em `/index.php`, cabeçalhos de proxy zerados), incluída pelos dois pontos de entrada do site; vai para `/etc/nginx/snippets/`        |
| `php-fpm/unificar.conf`                                                                                   | pool dedicado (usuário, processos, limites, sessão)                                                                                                                         |
| `php/90-unificar.ini`                                                                                     | OPcache e `expose_php` (o que não pode ir no pool)                                                                                                                          |
| `mariadb/50-unificar.cnf`                                                                                 | bind local, colação igual à da hospedagem, memória                                                                                                                          |
| `systemd/`                                                                                                | cron de hora em hora, backup diário, `restic check` semanal                                                                                                                 |
| `permissoes.sh`                                                                                           | dono/modo das pastas de dados (`unificar-permissoes`)                                                                                                                       |
| `publicar.sh` + `publicar.filtro`                                                                         | publica uma versão do git (`unificar-publicar`)                                                                                                                             |
| `backup.sh`                                                                                               | backup restic + retenção + `--conferir` (`unificar-backup`)                                                                                                                 |
| `restaurar-ensaio.sh`                                                                                     | restaura num banco/pasta de ensaio e confere (`unificar-restaurar-ensaio`)                                                                                                  |
| `smoke-test.sh`                                                                                           | confere de fora que nada interno sai e que o PHP não executa em `uploads/`                                                                                                  |
| `conferir-telas.sh`                                                                                       | entra no portal e abre as telas de cada módulo                                                                                                                              |
| `hospedagem-antiga/`                                                                                      | o `.htaccess` e a página de aviso que congelam a hospedagem no corte                                                                                                        |
| `ensaio/ensaio-local.sh`                                                                                  | sobe tudo localmente (portas 18080/18443) e roda todas as conferências                                                                                                      |
| `fail2ban/`, `apt/`, `sudoers/`, `lib/comum.sh`                                                           | peças menores usadas pelo `provisionar.sh`                                                                                                                                  |
| **App novo (opcional, seção 20)**                                                                         |                                                                                                                                                                             |
| `webapp/versoes.conf`                                                                                     | versões e resumos (sha256/sha512) fixos do Node, do pnpm e do Chromium                                                                                                      |
| `webapp/webapp.env.modelo`                                                                                | modelo do `/etc/unificar/webapp.env` (gerado uma vez, com os segredos do Node)                                                                                              |
| `systemd/unificar-webapp.service`                                                                         | a unit do Node (usuário próprio, caixa, limites de memória)                                                                                                                 |
| `nginx/unificar-app.conf`                                                                                 | o proxy de `/app/` para o Node e o canal sem rastro; vai para `/etc/nginx/snippets/`                                                                                        |
| `mariadb/webapp-privilegios.txt`                                                                          | as tabelas (e operações) que o usuário do MariaDB do Node pode tocar                                                                                                        |
| `redis/unificar.conf`                                                                                     | Redis só em localhost, com senha, `noeviction`                                                                                                                              |
| `apparmor/unificar-chromium`                                                                              | o perfil que libera o sandbox do Chromium no Ubuntu 24.04                                                                                                                   |
| `lib/webapp.sh`                                                                                           | downloads conferidos, privilégios do banco, build e troca de versão (provisionar, publicar e ensaio)                                                                        |
| `mariadb/webapp-visoes.sql`                                                                               | as visões pelas quais o Node grava contas comuns e as chaves de `settings` das tarefas (nada além delas)                                                                    |
| `systemd/unificar-tarefa@.service` + `unificar-tarefa@<nome>.timer` + `unificar-tarefa@<nome>.service.d/` | as tarefas agendadas do Node (fila de e-mail, limpeza, retenção do chat): unit modelo, um timer por tarefa, os complementos de cada uma; instaladas desligadas até a virada |
| `systemd/unificar-tarefa-falhou@.service` + `tarefa-falhou.sh`                                            | o aviso de falha de uma tarefa (`OnFailure=`) ao monitoramento (`unificar-tarefa-falhou`)                                                                                   |
| `executor.sh`                                                                                             | quem roda as rotinas, o `cron.php` ou o Node, e o `ACCOUNT LOCK` do usuário do PHP para o dia da virada (`unificar-executor`)                                               |

Os modelos têm marcadores entre `@@`. Quem os preenche é sempre a mesma
função (`renderizar`, em `lib/comum.sh`), que **recusa gravar** se sobrar
marcador sem valor — inclusive num comentário. É a mesma função no VPS e no
ensaio local.

---

## 3. Requisitos do VPS

|         | Mínimo (só o PHP)                               | Recomendado (convivência com o Node) |
| ------- | ----------------------------------------------- | ------------------------------------ |
| RAM     | **4 GB**                                        | **8 GB**                             |
| vCPU    | 2                                               | 4                                    |
| Disco   | SSD/NVMe, 3× (banco + uploads) + 20 GB          | idem, com folga para o build do Node |
| Sistema | Ubuntu 24.04 LTS, imagem mínima                 | idem                                 |
| Região  | **São Paulo** (latência para o hospital e LGPD) | idem                                 |

Por que 8 GB: o PHP sozinho cabe em 4 GB (24 processos de ~60 MB ≈ 1,5 GB,
`innodb_buffer_pool_size` de 1 GB, sistema e cache de disco). O app novo
(seção 20) põe ao lado o Node, o Redis e o Chromium que gera o PDF, dentro
da mesma unit, com teto de 1,5 GB (medido: pico de ~560 MB). No `.env` os dois perfis estão anotados:
4 GB → `INNODB_BUFFER_POOL=1G`, `FPM_MAX_CHILDREN=24`; 8 GB → `2G` e `24`.
Meça antes de mexer: o `php-fpm/unificar.conf` tem a conta e o comando.

Disco: antes de contratar, meça na hospedagem o tamanho de `uploads/`,
`storage/` (sem `cache/` e `backups/`) e do banco (o painel mostra; ou
`SELECT SUM(data_length+index_length) FROM information_schema.tables WHERE
table_schema='<banco>'`). O dump do backup passa pelo disco local antes de
subir.

Também é preciso:

- **IPv4 fixo** e acesso ao **console web do provedor** (se o SSH trancar, é
  por ele que se entra);
- um **bucket S3-compatível em região brasileira** (AWS S3 `sa-east-1`,
  Magalu Cloud, ou outro com região no Brasil) para o backup. O restic cifra
  tudo antes de enviar; mesmo assim, dado de saúde e de RH fica no Brasil;
- **acesso ao DNS** do domínio (ver o inventário abaixo — é onde mora a
  maior parte dos riscos).

---

## 4. Dependências da hospedagem atual — inventariar ANTES

A troca de DNS é a parte que mexe em coisas que **não são o portal**. Na
hospedagem compartilhada o mesmo painel costuma cuidar de DNS, e-mail,
certificado e cron — e mudar o apontamento pode desligar um deles sem aviso.
Preencha esta lista antes de marcar a data.

**DNS**

- [ ] Onde está a zona do domínio? Nos _nameservers_ da hospedagem ou no
      registrador / num provedor de DNS? Se for da hospedagem, **não troque
      os nameservers**: altere só o registro `A` (e `AAAA`, se houver) do nome
      do portal. Trocar nameservers leva junto MX, SPF, DKIM e os outros
      subdomínios.
- [ ] Exporte a zona inteira (lista de registros) e guarde. É o mapa da volta
      atrás.
- [ ] TTL atual do registro do portal (vai baixar para 300 s antes do corte).
- [ ] Registro `CAA`: se existir, precisa permitir `letsencrypt.org`.
- [ ] O portal é o domínio raiz ou um subdomínio? Há `www.`? (vai em
      `DOMINIOS_EXTRAS`).

**E-mail**

- [ ] **MX e caixas de e-mail** estão na hospedagem? Elas continuam lá
      enquanto o MX não mudar — mas não cancele o plano da hospedagem sem
      migrar as caixas antes.
- [ ] **SMTP que o portal usa** (Administração → E-mail, ou o bloco `mail` do
      `config.php`). Se for o SMTP da hospedagem com autenticação, segue
      funcionando do VPS; se for a função `mail()`/sendmail local, **deixa de
      funcionar** (o VPS não tem servidor de e-mail, de propósito) — configure
      um SMTP autenticado antes do corte e teste pela própria tela.
- [ ] **SPF/DKIM/DMARC**: se o SPF autoriza "o IP da hospedagem" e o portal
      passar a enviar direto do VPS, os e-mails caem no spam. Com SMTP
      autenticado de um provedor, nada muda.
- [ ] **Caixa de recebimento (IMAP)** do portal (Administração → E-mail →
      Recebimento) e a caixa pessoal do Meu espaço: anote o servidor; se for
      da hospedagem, confirme que aceita conexão de fora.

**Moodle**

- [ ] Onde está o Moodle (`moodle.url` no `config.php`)? Na mesma conta da
      hospedagem (subpasta ou subdomínio)? Se estiver, ele **não vem junto** —
      o registro DNS dele não muda, e ele continua onde está.
- [ ] O serviço web do Moodle restringe por IP? Então o IP do VPS precisa ser
      liberado lá antes do corte, senão o login pelo Moodle para.

**Certificados**

- [ ] Quem emite o certificado hoje (AutoSSL do painel, Let's Encrypt)? No VPS
      quem emite é o certbot. Veja a "ponte ACME" na seção 9 para emitir antes
      da troca.

**Cron e outras coisas da conta**

- [ ] Os **crons do painel** (cPanel → Cron Jobs): anote todos. O do portal
      (`cron.php` por linha de comando ou `cron.php?token=`) **tem de ser
      desligado no minuto do corte** — senão a hospedagem continua mandando
      e-mail da fila antiga e gerando OS de preventiva em duplicidade.
- [ ] Outros sites, subdomínios ou pastas dentro do `public_html` que não são
      o portal (outro sistema, página de verificação do Google, `favicon.ico`
      solto). O primeiro `unificar-publicar` usa `--delete`: o que não está no
      git não sobrevive na raiz do portal no VPS.
- [ ] **Código alterado direto na hospedagem** (correção feita por FTP e
      nunca levada ao git). Compare antes (seção 8): toda diferença precisa ir
      para o git ou ser descartada de propósito.
- [ ] Onde estão o `config.php` e a pasta de dados na hospedagem (o checkup
      mostra a origem da configuração; `paths.storage` pode apontar para fora
      do `public_html`).
- [ ] Coisas fora que confiam no **IP da hospedagem**: firewall do hospital,
      relé SMTP, APIs de terceiros com lista de IPs.
- [ ] QR codes impressos (Manutenção) e links em documentos apontam para o
      **domínio**: por isso o domínio não muda — só o servidor por trás dele.

---

## 5. Provisionamento

Tudo como `root` no VPS recém-criado.

```bash
# 1. Um clone do repositório para rodar o provisionamento (pode ser o
#    definitivo: /srv/unificar/repo — o provisionar.sh o entrega ao deploy).
apt-get update && apt-get install -y git
git clone <url-do-repositório> /root/Unificar
cd /root/Unificar/deploy/vps

# 2. Os segredos, fora do git, só para o root.
install -d -m 0755 /etc/unificar
install -m 0600 -o root -g root .env.example /etc/unificar/unificar.env
nano /etc/unificar/unificar.env      # DOMINIO, EMAIL_CERTBOT, CHAVE_SSH_DEPLOY,
                                     # DB_SENHA (openssl rand -base64 32),
                                     # RESTIC_REPOSITORY e chaves do bucket, REPO_URL

# 3. Provisionar (idempotente: pode repetir).
./provisionar.sh
```

O que ele faz, por etapa (`--somente etapa1,etapa2` roda só algumas):

| Etapa          | O quê                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sistema`      | confere Ubuntu 24.04, fuso `America/Sao_Paulo`, pacotes básicos                                                                                                                                                                                  |
| `swap`         | 2 GB em `/swapfile`, `vm.swappiness=10` (colchão contra o OOM, não memória)                                                                                                                                                                      |
| `usuarios`     | `deploy` (com a chave SSH do `.env`) e `unificar` (sistema, sem shell)                                                                                                                                                                           |
| `firewall`     | ufw: entrada só SSH (com `limit`), 80 e 443                                                                                                                                                                                                      |
| `ssh`          | sem senha para root; `PasswordAuthentication no` só se `SSH_DESLIGAR_SENHA=1` **e** o deploy já tiver chave                                                                                                                                      |
| `fail2ban`     | só o SSH (o hospital sai por um IP só: bloquear HTTP por IP derrubaria todo mundo)                                                                                                                                                               |
| `atualizacoes` | unattended-upgrades (Ubuntu + PPA do PHP; MariaDB fica de fora de propósito) e chrony                                                                                                                                                            |
| `pastas`       | `/srv/unificar/*`, clone do `REPO_URL`, `unificar-permissoes`                                                                                                                                                                                    |
| `php`          | PHP 8.4 do PPA `ondrej/php` com as extensões que o código usa, pool `unificar`, OPcache                                                                                                                                                          |
| `mariadb`      | MariaDB 11.8 LTS do repositório oficial (ou 10.11 do Ubuntu: `MARIADB_ORIGEM=ubuntu`)                                                                                                                                                            |
| `banco`        | banco + usuário só em `localhost`, com a senha do `.env`                                                                                                                                                                                         |
| `nginx`        | site do portal (`sites-available/unificar.conf`) e o trecho do PHP (`snippets/unificar-php.conf`); certificado provisório autoassinado até o certbot rodar; cria a pasta `/etc/unificar/nginx-acesso.d/` da restrição de rede da TI (ver abaixo) |
| `scripts`      | instala `unificar-publicar`, `-smoke-test`, `-conferir-telas`, `-permissoes`, `-backup`, `-restaurar-ensaio`                                                                                                                                     |
| `sudoers`      | o deploy pode recarregar FPM/Nginx, rodar `unificar-permissoes` e o PHP como `unificar` — validado com `visudo -c` antes de instalar                                                                                                             |
| `systemd`      | units do cron e do backup; ativa o timer do cron só quando já há código e `config.php`                                                                                                                                                           |
| `restic`       | gera a senha do repositório (se não houver) e inicializa o bucket                                                                                                                                                                                |
| `certificado`  | só com `--certificado`: certbot por webroot e renovação automática                                                                                                                                                                               |

**Extensões do PHP** (conferidas no código e no `Core\HealthCheck`):
`pdo_mysql`, `mbstring`, `json`, `openssl`, `zlib` (obrigatórias); `gd`
(QR code, imagens), `zip` (exportações), `curl` (Moodle e a sonda de
exposição), `intl` (datas), `xml`/`dom` (`Core\HtmlSanitizer`), `fileinfo`
(MIME real dos uploads), `sodium`, OPcache. A etapa `php` reprova se faltar
alguma. `imap` **não** é usada (o sistema fala IMAP por conta própria).

**Guarde no cofre de senhas da TI**, logo depois da primeira execução: o
`/etc/unificar/unificar.env` preenchido e o `/etc/unificar/restic.senha`.
Sem a senha do restic o backup é ilegível — inclusive para nós.

**Mudar a porta do SSH** só com o console do provedor aberto em outra aba: o
`ufw` libera a porta nova antes, mas um erro de digitação tranca a máquina.

---

## 6. O que muda em config/config.php

Comece pelo `config.php` **da hospedagem** (não pelo exemplo) e mude só o
que está abaixo. Ele vai para `/srv/unificar/portal-config/config.php`,
`root:unificar`, modo 0640.

| Chave                                                         | Hospedagem                     | VPS                                                                                          | Por quê                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.key`                                                     | (a de lá)                      | **a mesma, sem mudar um caractere**                                                          | cifra a senha do SMTP, da caixa IMAP e a chave da API do Assistente guardadas **no banco**. Chave nova = esses segredos viram lixo                                                                                                                                                                                                                               |
| `app.base_url`                                                | `https://portal...`            | `https://<DOMINIO>` sem barra final                                                          | o cron (CLI) não tem `Host`: é daqui que saem os links dos e-mails e o alvo da sonda de exposição                                                                                                                                                                                                                                                                |
| `db.host`                                                     | o da hospedagem                | `localhost`                                                                                  | socket local (`/run/mysqld/mysqld.sock`)                                                                                                                                                                                                                                                                                                                         |
| `db.name` / `db.user` / `db.pass`                             | os de lá                       | `DB_NOME` / `DB_USUARIO` / `DB_SENHA` do `.env`                                              | o `provisionar.sh` cria esse usuário só em `localhost`                                                                                                                                                                                                                                                                                                           |
| `security.trust_proxy`                                        | —                              | **`false`**                                                                                  | Nginx + FastCGI na mesma máquina **não é proxy reverso** no sentido do `Core\Https`: o PHP recebe `HTTPS=on` direto do Nginx (`unificar-php.conf`) e `REMOTE_ADDR` já é o IP real. Ligar isto sem proxy é um furo (qualquer cliente diria "vim por https"). Só mude se um dia houver Cloudflare/balanceador na frente — e aí o Nginx também precisa do `real_ip` |
| `security.login_max_attempts_ip` / `security.login_ip_exempt` | (ausentes)                     | `100` / `[]` no começo; depois, o teto calibrado e o IP fixo de saída do hospital, se houver | o login certo deixou de apagar as falhas do IP (correção L3/L8), e o hospital inteiro sai por um IP só. Medir e calibrar como em `docs/correcoes-login-producao.md`; repetir os mesmos valores em `LOGIN_MAX_ATTEMPTS_IP` / `LOGIN_IP_EXEMPT` do `webapp.env`                                                                                                    |
| `moodle.extended_username_chars`                              | (ausente)                      | `false`, a menos que o Moodle tenha `extendedusernamechars` ligado                           | com `false` (o padrão do Moodle), o portal manda ao Moodle o usuário como o Moodle o lê (minúsculas, sem espaço, só `[-.@_a-z0-9]`) e conta as falhas nessa chave: variantes como `jsilva!` deixam de dar palpites a mais. Repetir em `MOODLE_EXTENDED_USERNAME_CHARS` do `webapp.env` (`docs/correcoes-login-producao.md` §3)                                   |
| `backup.path`                                                 | (às vezes vazio)               | `'/srv/unificar/backups'`                                                                    | o `Core\Backup` prefere a pasta irmã e cai para `storage/backups` se não conseguir gravar; fixar o caminho faz a tela e o cron concordarem sempre                                                                                                                                                                                                                |
| `cron_secret`                                                 | o token do cron por URL        | `''` (vazio)                                                                                 | **desliga o cron por URL**: com o segredo vazio, `cron.php?token=` recusa qualquer token. O cron agora roda pelo systemd (seção 12), e o Nginx nem executa `cron.php`                                                                                                                                                                                            |
| `paths.storage`                                               | às vezes fora do `public_html` | `''`                                                                                         | no VPS `storage/` já é inalcançável (Nginx nega e o disco é 0770); copie o conteúdo da pasta de lá para `portal/storage/`                                                                                                                                                                                                                                        |
| `mail.*`                                                      |                                | revise                                                                                       | se era `mail()`/sendmail local, configure SMTP autenticado (seção 4)                                                                                                                                                                                                                                                                                             |

E nas **Configurações** do sistema (banco, não arquivo):

- **Forçar HTTPS** (`security.force_https`): pode ficar como está. O
  redirecionamento http→https agora é do Nginx, então o PHP só vê
  requisições que já chegaram por HTTPS (`HTTPS=on`) — o `Core\Https::enforce`
  nunca redireciona, e não há laço possível.
- **HSTS** (`security.hsts_seconds`): o cabeçalho que sai é o **do Nginx**
  (`HSTS_SEGUNDOS` no `.env`); o do PHP é escondido (`fastcgi_hide_header`)
  para não sair em dobro com valores diferentes. Ponha nas Configurações o
  mesmo número de segundos só para o checkup ficar verde. "Incluir
  subdomínios" **não**: o Moodle e o webmail podem não ter HTTPS.

---

## 7. Migração do banco

Ensaie antes com um dump de verdade (no próprio VPS, pelo `--ip`, seção 9).
No dia, o dump final é tirado **com a hospedagem já congelada**.

**Com SSH na hospedagem** (o melhor caminho):

```bash
# na hospedagem
mysqldump --single-transaction --routines --triggers --events --hex-blob \
  --default-character-set=utf8mb4 --skip-dump-date \
  -u <usuario> -p <banco> | gzip > ~/portal-$(date +%F-%H%M).sql.gz
# do VPS, direto de lá para cá (nunca por e-mail, pendrive ou notebook pessoal)
scp conta@hospedagem:portal-*.sql.gz /root/
```

**Sem SSH**: phpMyAdmin → Exportar → Personalizado, formato SQL, _sem_
`CREATE DATABASE`/`USE`, com rotinas e gatilhos, compressão gzip. Ou o
**pacote de backup do próprio sistema** (Administração → Backup → gerar sem
arquivos), baixado e restaurado no VPS com `scripts/restore.php`.

**Importar** (no VPS, como root — `root` entra pelo socket sem senha):

```bash
zcat /root/portal-*.sql.gz | mariadb --default-character-set=utf8mb4 <DB_NOME>
# conferência: tabelas e linhas, lado a lado com a hospedagem
mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='<DB_NOME>'"
sudo -u unificar php8.4 /srv/unificar/portal/scripts/migrate.php --status   # nada pendente
shred -u /root/portal-*.sql.gz        # e apague o arquivo da hospedagem também
```

Por que nada de `CREATE DATABASE`/`USE` no dump: restaurá-lo em outro banco
(ensaio) escreveria no banco que **ele** nomeia. O `backup.sh` daqui também
não gera essas linhas, e o `restaurar-ensaio.sh` recusa um dump que as tenha.

A colação: todas as tabelas do sistema são `utf8mb4_unicode_ci`. O
`mariadb/50-unificar.cnf` mantém esse padrão na 11.x (onde o padrão novo seria
`uca1400_ai_ci`) — sem isso, a primeira tabela criada por uma migração sem
`COLLATE` explícito daria "Illegal mix of collations" num JOIN.

---

## 8. Primeiro deploy

**Leve a MESMA versão que roda na hospedagem.** Migrar de servidor e de
versão no mesmo dia mistura dois problemas; se algo der errado, não se sabe
qual dos dois foi. Descubra o commit comparando o código de lá com o git:

```bash
# código da hospedagem, sem dados, numa pasta temporária do VPS
rsync -a --exclude uploads/ --exclude storage/ --exclude config/config.php \
  conta@hospedagem:public_html/ /root/hospedagem-codigo/
# para cada commit candidato (git log --oneline | head): checkout e compare
# pelo CONTEÚDO, com o mesmo filtro que o publicar usa. Saída vazia = é este.
# (o filtro é copiado antes: commits antigos não têm deploy/vps)
cp /srv/unificar/repo/deploy/vps/publicar.filtro /root/publicar.filtro
cd /srv/unificar/repo && git checkout --quiet --detach <commit>
rsync -nrc --delete --itemize-changes --filter="merge /root/publicar.filtro" \
  /srv/unificar/repo/ /root/hospedagem-codigo/ | grep -v '^\.d'
```

Linhas `>f` são arquivos diferentes; `*deleting` são arquivos que só existem
na hospedagem.

Qualquer diferença que sobrar é código mexido direto na hospedagem: vai para
o git ou é descartada de propósito — nunca "copiada junto".

Na ordem:

```bash
# 1. configuração (seção 6)
install -o root -g unificar -m 0640 config.php /srv/unificar/portal-config/config.php

# 2. banco (seção 7)

# 3. dados de runtime da hospedagem (uploads e storage, sem cache e sem os
#    pacotes de backup antigos — que já estão no banco de lá)
rsync -a --info=progress2 conta@hospedagem:public_html/uploads/ /srv/unificar/portal/uploads/
rsync -a --exclude cache/ --exclude backups/ \
  conta@hospedagem:public_html/storage/ /srv/unificar/portal/storage/
# (se a hospedagem usa paths.storage fora do public_html, copie DE LÁ)

# 4. código (como deploy) — o commit identificado acima
sudo -iu deploy unificar-publicar --ref <commit> --sem-backup

# 5. permissões e o resto do provisionamento que dependia do código
sudo unificar-permissoes
sudo ./provisionar.sh --somente pastas,systemd      # ativa o timer do cron

# 6. conferir, ainda sem DNS (o nome verdadeiro, falando com o IP do VPS)
sudo unificar-smoke-test --ip <IP-do-VPS> -k --raiz /srv/unificar/portal https://<DOMINIO>
unificar-conferir-telas --ip <IP-do-VPS> -k https://<DOMINIO>
```

**Permissões de escrita só em `storage/` e `uploads/`** (mais
`/srv/unificar/backups` e as duas pastas que o módulo Documentos fixa dentro
de si, `modules/documentos/logs` e `cache`). Todo o resto é do `deploy`,
0755/0644. O `unificar-permissoes` acerta isso, avisa se encontrar código
gravável pelo site e nunca "conserta" dono de código em silêncio — isso
esconderia um deploy feito do jeito errado.

**O `unificar-permissoes` roda como root dentro de pastas que o site
controla**, e a primeira versão confiava nelas: o site trocava
`uploads/chat/emojis` por um link para uma pasta do root, o deploy seguinte
rodava o script, e a pasta do root passava a ser do site (o ensaio provou com
duas pastas de teste; com `/etc` como alvo, é o site virando root). Agora: link
no lugar de uma pasta tratada faz o script **parar** com o nome do link;
`chown` só com `-h` (nunca segue link); `chmod` e `mkdir` dentro das pastas do
site rodam **como o próprio site** (`setpriv`), então um arquivo trocado por
um link para `/etc/shadow` no meio do caminho recebe "Operation not
permitted" do kernel em vez de virar 0644. O `chmod o-w` do código roda como o
`deploy`. Link encontrado dentro de `storage/` ou `uploads/` vira AVISO (e o
Nginx não o segue).

`install.php` não é copiado (o `publicar.filtro` o exclui; o README do sistema
já mandava apagá-lo, e com `?force=1` ele reinstala por cima). Sem
`config.php`, o portal redireciona para `install.php` e o Nginx responde 403 —
o sintoma de "esqueci a configuração".

---

## 9. Troca de DNS com volta atrás

O princípio: **o servidor muda, o domínio não**. E a hospedagem antiga fica
**congelada e intacta por 2 semanas**, como plano de volta atrás.

### Antes (T-7 a T-1)

1. **Baixe o TTL** do registro `A` do portal para **300 s** pelo menos um TTL
   antigo antes do corte (se era 14400, faça isso com 4 h de antecedência; o
   seguro é na véspera).
2. **Ensaio geral no VPS** com uma cópia de verdade (dump + uploads), pelo
   nome verdadeiro e sem DNS: `unificar-smoke-test --ip ...`, login, telas,
   `systemctl start unificar-cron.service`, `unificar-backup`. Para usar no
   navegador, a TI aponta o nome para o IP no `hosts` da própria máquina.
3. **Certificado antes da troca — a "ponte ACME"** (evita minutos de alerta de
   certificado no navegador de todo mundo). Crie um nome auxiliar, por
   exemplo `vps.<DOMINIO>`, com `A` → IP do VPS. Na hospedagem antiga,
   acrescente **no topo** do `.htaccess` da raiz (antes das outras regras):

   ```apache
   RewriteEngine On
   RewriteRule ^\.well-known/acme-challenge/(.*)$ http://vps.<DOMINIO>/.well-known/acme-challenge/$1 [R=302,L]
   ```

   O Let's Encrypt segue o redirecionamento; o servidor padrão do Nginx no VPS
   responde o desafio para **qualquer** nome. Então, no VPS:
   `sudo ./provisionar.sh --somente certificado --certificado`. Depois tire as
   duas linhas da hospedagem (o AutoSSL de lá precisa do caminho de volta).
   Se não der para mexer na hospedagem, a alternativa é rodar o mesmo comando
   logo depois da troca de DNS e aceitar uns minutos de certificado provisório.

4. **Avise o hospital** da janela (30 a 60 min; escolha a de menor movimento
   — o hospital é 24 h, então combine com a enfermagem do plantão).

### No corte (T0)

1. **Congelar a hospedagem**: desligue o cron do portal no painel; renomeie o
   `.htaccess` da raiz para `.htaccess.original` e suba
   `hospedagem-antiga/congelar.htaccess` (com o nome `.htaccess`) e
   `hospedagem-antiga/mudanca.html`. A partir daqui ninguém grava lá: toda
   requisição recebe a página "o portal mudou de servidor" (503).
2. **Banco somente leitura na hospedagem** (painel → bancos MySQL → privilégios
   do usuário do portal: só `SELECT`). É o que garante que o banco antigo fica
   como estava — e a TI ainda consulta pelo phpMyAdmin.
3. **Dump final e cópia final** de `uploads/` e `storage/` (seções 7 e 8; o
   `rsync` de `uploads/` agora só traz o que mudou desde o ensaio).
4. Importar, `unificar-smoke-test --ip`, `unificar-conferir-telas --ip`.
5. **Trocar o registro `A`** (e `AAAA`, se houver) para o IP do VPS.
6. Acompanhar: `tail -f /var/log/nginx/unificar.access.log` mostra o tráfego
   chegando; a hospedagem mostra o aviso para quem ainda está com o DNS velho.
7. `unificar-smoke-test https://<DOMINIO>` (agora sem `--ip`) e um login de
   verdade pelo navegador. **Todos precisam entrar de novo** — as sessões da
   hospedagem não vêm junto.

### HSTS em degraus

O HSTS manda o navegador recusar http por todo o prazo — e não tem como
"desmandar". Suba aos poucos, editando `HSTS_SEGUNDOS` no `.env` e rodando
`sudo ./provisionar.sh --somente nginx`:

| Quando                                          | `HSTS_SEGUNDOS`    |
| ----------------------------------------------- | ------------------ |
| semana do corte                                 | `300` (5 min)      |
| tudo conferido, depois de alguns dias           | `86400` (1 dia)    |
| hospedagem antiga desligada (fim das 2 semanas) | `31536000` (1 ano) |

### Volta atrás (dentro das 2 semanas)

Se o VPS tiver um problema que não se resolve no tempo que o hospital aguenta:

1. No VPS, pare a entrada de dados: `sudo systemctl stop unificar-cron.timer`
   e ponha o Nginx em manutenção (ou pare o PHP-FPM).
2. **Leve os dados novos de volta** — o banco congelado da hospedagem não tem
   o que foi registrado no VPS desde o corte: `mariadb-dump` no VPS (mesmas
   opções da seção 7) → importar na hospedagem (devolvendo os privilégios ao
   usuário) → `rsync` de `uploads/` e `storage/` do VPS para lá.
3. Na hospedagem: `.htaccess.original` de volta para `.htaccess`, apague o
   `mudanca.html`, religue o cron do painel.
4. DNS de volta para o IP antigo (com TTL 300, em minutos).

Depois das 2 semanas sem volta atrás: suba o HSTS, apague o banco e os
arquivos da hospedagem (são uma cópia de dados de saúde e de RH que ninguém
mais audita) e, só então, avalie cancelar o plano — **depois** de migrar
e-mail e o que mais o inventário mostrou.

---

## 10. Checklist de corte

Imprima e marque.

**Semana anterior**

- [ ] Inventário da seção 4 completo; e-mail/SMTP/Moodle/CAA resolvidos
- [ ] VPS provisionado; `./provisionar.sh` roda de novo sem mudar nada
- [ ] `/etc/unificar/unificar.env` e `restic.senha` no cofre de senhas
- [ ] Commit da hospedagem identificado; diferenças levadas ao git
- [ ] Ensaio geral com cópia real: smoke test, telas, cron, backup e
      `unificar-restaurar-ensaio` — anote quanto tempo levou cada passo
- [ ] Tamanho medido: dump, `uploads/` — a janela do corte cabe?
- [ ] TTL do registro `A` em 300 s
- [ ] Certificado emitido pela ponte ACME (ou plano de emitir logo após)
- [ ] Hospital avisado da janela; responsável de cada área de plantão

**T0**

- [ ] Cron do painel da hospedagem **desligado**
- [ ] `congelar.htaccess` + `mudanca.html` na hospedagem; aviso aparecendo
- [ ] Usuário do banco da hospedagem só com `SELECT`
- [ ] Dump final importado; contagem de tabelas e linhas conferida
- [ ] `rsync` final de `uploads/` e `storage/`; `unificar-permissoes`
- [ ] `migrate.php --status`: nada pendente
- [ ] `unificar-smoke-test --ip ... --raiz ...` → TUDO CERTO
- [ ] `unificar-conferir-telas --ip ...` → TUDO CERTO
- [ ] Registro `A` trocado
- [ ] `unificar-smoke-test https://<DOMINIO>` sem `--ip` → TUDO CERTO
- [ ] Login real pelo navegador, um usuário de cada módulo
- [ ] Um upload e um download de anexo (chat, RH) de verdade
- [ ] Um e-mail de teste (Administração → E-mail → Testar)
- [ ] `sudo systemctl start unificar-cron.service` e
      `journalctl -u unificar-cron -n 50` limpo
- [ ] `sudo systemctl start unificar-backup.service` e o primeiro snapshot no bucket

**Depois**

- [ ] T+1 dia: checkup do sistema sem vermelho; `systemctl list-timers 'unificar-*'`
- [ ] T+7: HSTS para 86400; primeiro `unificar-restaurar-ensaio` em produção
- [ ] T+14: HSTS para 31536000; dados apagados da hospedagem; DNS com TTL normal

---

## 11. Atualização de versão

**Código** (rotina): como `deploy`,

```bash
unificar-publicar --simular          # o que mudaria, sem mudar nada
unificar-publicar                    # origin/main (ou --ref <etiqueta|commit>)
```

O script recusa um clone com alteração local **ou com arquivo fora do git**
(o rsync copia o que há no disco, não o que há no commit: um `dump.rdb` ou
um `backup.zip` esquecido no clone iria para a pasta servida). Depois, na
ordem: `git fetch` + checkout; `php -l` em todos os `.php`
(erro de sintaxe → nada é publicado); **backup do banco com o código ainda
velho** (`scripts/backup.php --no-files`); `rsync --delete --delay-updates
--checksum` com o `publicar.filtro` (que protege `uploads/` e `storage/`);
`unificar-permissoes`; migrações pendentes; `reload` do PHP-FPM (limpa o
OPcache e troca tudo de uma vez); smoke test. O último commit publicado fica
em `/srv/unificar/repo/.git/unificar-publicado` e o histórico em
`unificar-publicacoes.log`.

**Voltar o código**: `unificar-publicar --ref <commit anterior>`. Migração de
banco não volta sozinha (as do sistema são aditivas); se uma delas for o
problema, restaure o backup que o próprio publicar gerou (Administração →
Backup, ou `scripts/restore.php`).

**Configuração do servidor** (algo em `deploy/vps/` mudou): o publicar avisa;
rode `sudo /srv/unificar/repo/deploy/vps/provisionar.sh`. Só o que mudou é
regravado e só o serviço afetado recarrega.

**Sistema operacional e PHP**: correções de segurança do Ubuntu e do PHP
(PPA) entram sozinhas, toda noite. Reinício quando o kernel pedir
(`/var/run/reboot-required`): numa janela combinada, `sudo reboot` — tudo
sobe sozinho (os timers têm `Persistent=true`: uma rotina perdida roda na
volta).

**MariaDB** fica fora das atualizações automáticas porque atualizar reinicia
o banco: `apt-get update && apt-get install --only-upgrade mariadb-server`
numa janela, depois de um `unificar-backup`.

**PHP 8.4 → 8.5** (quando chegar a hora): `PHP_VERSAO=8.5` no `.env`, ensaio
local primeiro, depois `./provisionar.sh --somente php,nginx,sudoers,systemd,scripts`
(o socket, o pool e o binário do cron mudam juntos).

---

## 12. Cron

Na hospedagem era cron por URL (`cron.php?token=`) ou pelo painel. No VPS é
o **systemd**, em linha de comando, como o usuário `unificar`:

- `unificar-cron.timer` — de hora em hora, aos 5 minutos
  (`Persistent=true`: se a máquina estava desligada, roda na volta);
- `unificar-cron.service` — `php8.4 /srv/unificar/portal/cron.php`.

Por que CLI: o `cron.php` abre um subprocesso `php cron.php --module=<slug>`
por módulo (as funções globais dos módulos colidem num processo só). A CLI
permite; o pool do FPM, endurecido, tem `proc_open`/`popen`/`exec`
desligados. A trava (`flock` em `storage/cron.lock`) continua valendo: se
uma execução encontrar outra, sai sem fazer nada.

```bash
sudo systemctl start unificar-cron.service      # rodar agora (deploy também pode, pelo sudoers)
journalctl -u unificar-cron.service -n 80       # a saída da última execução
systemctl list-timers 'unificar-*'              # próximas execuções
sudo -u unificar php8.4 /srv/unificar/portal/cron.php --module=rh   # um módulo só, à mão
```

**Desligar o cron por URL**: `'cron_secret' => ''` no `config.php` (com o
segredo vazio o `cron.php` recusa qualquer token). Mesmo sem isso o Nginx já
não executa `cron.php` (só `/index.php` vai ao PHP) — são duas trancas.
E desligue o cron do painel da hospedagem no corte (seção 9).

**Endurecimento** da unit: `ProtectSystem=strict` (o disco inteiro somente
leitura para o processo) com `ReadWritePaths` **só** para o que o cron
grava — `storage/` (travas, logs, cache, anexos que a limpeza apaga),
`uploads/` (limpeza de órfãos do RH), `/srv/unificar/backups` (o backup
agendado do próprio sistema) e as duas pastas de `modules/documentos`.
Sem a pasta de backups na lista, o `Core\Backup` acharia o destino "não
gravável" e cairia em silêncio para `storage/backups`, num lugar que a tela não
lista. Mais `NoNewPrivileges`, `PrivateTmp`, `PrivateDevices`, sem
capabilities. O ensaio local roda o `ExecStart` dentro de uma imitação dessa
caixa (namespace com a raiz somente leitura) para provar que nada quebra.

O checkup do sistema vai mostrar a sonda de **exposição** como "não foi
possível testar" para `core/`, `sql/`, `scripts/`, `docs/` e `modules/`: a
isca do `Core\Exposicao` precisa ser gravada dentro da pasta, e no VPS o
código é **somente leitura** para o usuário do site — de propósito. O teste
equivalente, por fora, é o `unificar-smoke-test --raiz` (planta iscas como
root e confere que nenhuma sai).

**Executor único (migração total, 12/12/2026).** No dia da virada as
rotinas passam do `cron.php` para as tarefas agendadas do Node, e as duas
nunca podem rodar ao mesmo tempo (as OS de preventiva dobram, medido). Quem
vale é o `settings` `cron.executor` (`php`, ou ausente, até a virada); o
`unificar-executor` mostra o estado e faz a troca, nos dois sentidos, com o
`ACCOUNT LOCK` do usuário do banco do PHP. Nada disso muda o PHP nem este
timer até o runbook: seção 20, "Tarefas agendadas do app novo".

---

## 13. Backup e restauração

Duas camadas, que não se substituem:

1. **O backup interno do sistema** (Administração → Backup): pacote `.tar.gz`
   com banco e arquivos em `/srv/unificar/backups`, agendado pelas
   Configurações e gerado pelo cron. Rápido para voltar um erro de operação.
   Fica **na mesma máquina** — não protege de perder a máquina.
2. **O restic** (`unificar-backup`, todo dia às 02:40 + até 15 min): leva para
   **fora**, cifrado, para o bucket no Brasil.

Cada snapshot do restic tem: o `mariadb-dump --single-transaction --routines
--triggers --events` (sem `CREATE DATABASE`/`USE`), as **contagens de linhas
por tabela antes e depois** do dump, `uploads/`, `storage/` (sem `cache/` e
`backups/`) e `portal-config/` (a `app.key` é indispensável para a volta ser
inteira). Não entram os pacotes do backup interno (seriam o mesmo banco de
novo) nem o `unificar.env` (a chave do cofre não vai dentro do cofre).

Por que pastas e não um `.tar`: o restic guarda arquivo por arquivo, com
deduplicação — um anexo que não mudou não sobe de novo, e dá para restaurar
**um** atestado sem baixar tudo. Um tar diário seria um arquivo novo por dia,
gravado inteiro no disco local antes de subir.

Retenção: **7 diários, 4 semanais, 12 mensais** (`restic forget --prune`).
Toda semana o `unificar-restic-check.timer` roda `restic check
--read-data-subset=8%`: confere a estrutura e **lê** uma fatia sorteada dos
dados.

**Monitoramento**: `MONITOR_URL` no `.env` (healthchecks ou similar). O
backup chama a URL ao terminar bem e `URL/fail` quando falha; o check semanal
também. Só o resultado vai — nenhum dado, nenhum trecho de log. Sem ping na
hora esperada, o serviço de monitoramento avisa. É opcional para o script,
mas **sem ele um backup que falha só deixa a unit em `failed`** e uma linha
no journal (`systemctl --failed` mostra) — o `provisionar.sh` lista isso nas
pendências.

O backup falha por inteiro (e avisa) se uma contagem de linhas não sair: um
campo vazio no `contagens-*.tsv` só seria descoberto meses depois, no ensaio
de restauração. O `--conferir` de domingo **espera** até 2 h se cair em cima
de um backup demorado, em vez de dar um "falhou" falso.

**Comprovante do backup do dia.** Ao terminar bem, o backup grava
`BACKUP_COMPROVANTE` (padrão `/var/lib/unificar/backup-comprovante/ultimo.json`,
0644): só a hora do fim, no fuso de São Paulo, e o id curto do snapshot —
`{"fim":"AAAA-MM-DD hh:mm:ss","snapshot":"<hex>"}`. É o que a limpeza diária
do app novo exige antes de apagar qualquer linha (seção 20, "Tarefas
agendadas do app novo"): sem o comprovante do dia, ela não apaga nada e
avisa. Um comprovante que não pôde ser gravado vira aviso no journal, não
falha do backup. A unit do backup só pode gravar nessa pasta, além das
suas.

**Estado para a tela de status do app novo** (Administração → Backup do
`/app`; `webapp/docs/porte-administracao.md` AD106, decisão DA1, padrão a
confirmar pelo dono). O backup, o `--conferir` e o
`unificar-restaurar-ensaio` gravam, ao lado do comprovante,
`BACKUP_ESTADO` (padrão `/var/lib/unificar/backup-comprovante/estado.json`,
0644, por troca de nome): `{"backup":{"fim","snapshot","bytesBanco",
"arquivos","bytesAdicionados"},"conferencia":{"fim","ok"},"ensaio":{"fim",
"ok","segundos"}}` — só datas, números e o id curto do snapshot, nunca nome de
arquivo ou trecho de log. Cada um troca só a sua parte. O Node **só lê**
(`BACKUP_ESTADO` no `webapp.env`; a unit dele continua sem gravar fora dos
uploads): a tela mostra o último backup, a idade (até 26 h ok, até 50 h
aviso) e o resultado da última conferência e do último ensaio; o checkup
acusa a idade. A tela de backup do PHP (pacotes `.tar.gz`) não foi portada
(decisão do dono 5): o backup oficial é este, e a restauração é por linha de
comando (abaixo). Um estado que não pôde ser gravado vira aviso no journal,
nunca falha do backup.

```bash
sudo unificar-backup                     # agora
sudo unificar-backup --listar            # snapshots
sudo unificar-backup --conferir          # restic check
sudo cat /var/lib/unificar/backup-comprovante/estado.json   # o que a tela mostra
journalctl -u unificar-backup.service -n 80
```

### Ensaio de restauração (mensal)

```bash
sudo unificar-restaurar-ensaio           # último snapshot
```

Restaura num banco (`unificar_restauro_ensaio`) e numa pasta de ensaio —
**nunca** na produção: o script recusa o nome do banco de produção e pastas
dentro de `/srv/unificar`. Confere o **conteúdo** de cada arquivo contra o
hash do snapshot (`restic restore --verify`), a quantidade de arquivos, o
`config.php`, que o dump termina com `-- Dump completed` (não foi cortado),
todas as tabelas e as linhas de cada uma (tabela que mudou
durante o dump pode ter qualquer valor entre a contagem de antes e a de
depois). No fim **apaga tudo** (é uma cópia completa de dados de saúde e de
RH); `--manter` deixa para olhar, com o lembrete de apagar. Anote o tempo:
é o seu tempo real de recuperação.

### Restaurar o banco de produção (`unificar-restaurar`)

A volta de um snapshot **sobre a produção** (um erro de operação, uma
importação errada) — a mesma higiene do restaurar do PHP
(`core/src/BackupRestore.php`), por linha de comando (decisão do dono 5):

```bash
sudo unificar-restaurar                              # o último snapshot; pede o nome do banco
sudo unificar-restaurar --snapshot 1a2b3c4d          # um snapshot (unificar-backup --listar)
sudo unificar-restaurar --sem-arquivos               # só o banco (uploads/ e storage/ ficam)
sudo unificar-restaurar --fila-email manter          # cancelar (padrão) | apagar | manter
sudo unificar-restaurar --confirmar portal_unificado # sem terminal: o nome do banco confirma
```

O que faz, na ordem: lê o snapshot e restaura numa pasta de trabalho do root
(`/var/lib/unificar/restauracao/<data>-<id>`, 0700), conferindo cada arquivo
contra o hash; recusa um dump cortado (sem `-- Dump completed`) ou com
`USE`/`CREATE DATABASE`; pede a confirmação (o nome do banco); pega a mesma
trava do `unificar-backup`; **para** o que estiver no ar (`unificar-cron.timer`,
os timers das tarefas do Node, `unificar-webapp`, o PHP-FPM); faz um **dump de
segurança** do banco atual (sem ele, não continua); carrega o dump; devolve
`uploads/` e `storage/` (sem `--sem-arquivos`) e roda o `unificar-permissoes`;
aplica a higiene (`restaurar-higiene.sql`: a fila de e-mail que voltou
"pendente" é cancelada com o motivo — ela já foi entregue no mundo real —,
pedidos de senha e tentativas de login zerados, `security.session_epoch`
adiantada: toda sessão nascida antes cai, no PHP e no Node); compara as
migrações do banco restaurado com as da versão publicada (`MIGRACOES_DIR`,
como o `comparaMigracoes` do restaurar do PHP) e **avisa** — "faltam N":
rode `sudo unificar-migrar --aplicar` antes de liberar o uso; "traz N que não
existem nesta versão": o snapshot é de uma versão mais nova, confira —; apaga
no Redis do app novo as sessões, o índice de sessões por conta, o login à
espera do 2FA, a anti-repetição do código, o 2FA em configuração e o número
de migrações pendentes do aviso do topo (sob o `REDIS_PREFIX` do
`webapp.env`); o bilhete do canal de denúncias do RH não é gravado (é
assinado com uma chave da memória do Node, e o reinício troca a chave —
revisão 1 da etapa 6c); religa o que estava no ar. A saída só traz ids
e contagens. Códigos: 0 restaurado, 1 falhou, 2 uso, 3 recusado (nada
mudou). Se falhar **depois** da carga, não religa nada: o dump de segurança
está na pasta de trabalho (o caminho sai na tela). A pasta é cópia completa
de dados de saúde e de RH: **apague** assim que conferir.

**Pacotes antigos do PHP** (`.tar.gz` do Administração → Backup do PHP, de
antes da virada): não são do `unificar-restaurar`. Enquanto o PHP existir,
restaure-os com ele, no servidor, como o usuário do PHP, a partir de
`/srv/unificar/portal`: `php scripts/restore.php --list` (os pacotes da pasta
de backups), `--inspect=<id>` (confere cada sha256 e compara com o banco, sem
gravar nada) e `--restore=<id> --target=outro_banco` (ensaio num banco à
parte) ou `--restore=<id>` (produção, com backup de segurança e a mesma
higiene). Depois da virada, guarde fora do servidor só os pacotes que ainda
interessam (são cópias de dados pessoais) e apague o resto.

### Restauração de verdade (perdeu a máquina)

1. VPS novo, `.env` e `restic.senha` do cofre, `./provisionar.sh`.
2. Os arquivos do snapshot:

   ```bash
   set -a; . /etc/unificar/unificar.env; set +a
   export RESTIC_CACHE_DIR=/var/cache/unificar-restic
   restic snapshots --host "$RESTIC_HOST" --tag unificar
   restic restore latest --host "$RESTIC_HOST" --tag unificar --target /root/volta
   ```

3. Banco: `mariadb <DB_NOME> < /root/volta/var/lib/unificar/backup-trabalho/banco/<DB_NOME>.sql`.
4. Arquivos: `rsync -a /root/volta/srv/unificar/portal/uploads/ /srv/unificar/portal/uploads/`,
   idem `storage/`; `config.php` de `/root/volta/srv/unificar/portal-config/`.
5. Código: `unificar-publicar --ref <commit>`; `unificar-permissoes`; smoke test.
6. DNS para o IP novo, se mudou. Apague `/root/volta`.

Restaurar **um arquivo**: `restic ls latest | grep <nome>` e
`restic restore latest --target /root/um --include <caminho>`.

---

## 14. Nginx: o que veio de cada .htaccess

**Restrição de rede da TI (allow/deny ou senha básica).** O site é regravado
a partir do modelo a cada provisionamento (`--somente nginx`, `webapp`,
`certificado`...): uma linha escrita à mão em
`/etc/nginx/sites-available/unificar.conf` some sem aviso. O lugar dela é um
arquivo `*.conf` em `/etc/unificar/nginx-acesso.d/`, que o servidor HTTPS do
portal inclui e o `provisionar.sh` nunca regrava. Na produção a pasta fica
vazia. No VPS de testes ela é obrigatória, com os modelos de arquivo do
[guia do ambiente de testes, §5, item 6](../../docs/ambiente-de-testes.md#5-publicar-num-vps-de-testes).
Depois de mexer nela: `sudo nginx -t && sudo systemctl reload nginx`. O
`ensaio-local.sh testar` confere que a restrição vale (inclusive para os
arquivos estáticos) e sobrevive a um novo provisionamento.

O Nginx ignora `.htaccess` sem dar um aviso sequer. São 18 no repositório
(`find . -name .htaccess -not -path '*/node_modules/*'`), e cada regra deles
está no `nginx/unificar.conf` com a origem anotada. A tabela é **regra a
regra**; "pastas internas" é o bloco
`location ~ ^/(core|config|sql|storage|docs|scripts|modules|deploy|webapp|tests)(/|$) { deny all; }`.

| `.htaccess`                                                                             | Regra no Apache                                                                                                                         | No Nginx                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| raiz                                                                                    | `Options -Indexes`                                                                                                                      | `autoindex off`; e `location /` devolve 404 para o que não for tipo público, então pasta nunca é listada nem servida                                                                                                                                                                                                                                                                                                                             |
| raiz                                                                                    | `RewriteRule ^(core\|config\|sql\|storage\|docs\|scripts)(/\|$) - [F]`                                                                  | pastas internas (a lista ganhou `modules`, `deploy`, `webapp`, `tests`)                                                                                                                                                                                                                                                                                                                                                                          |
| raiz                                                                                    | `RewriteRule (^\|/)\.(?!well-known(/\|$))[^/]+ - [F]` (ocultos)                                                                         | `location ~ /\.(?!well-known(/\|$)) { deny all; }`; dentro de `/uploads/`, `location ~ /\.`                                                                                                                                                                                                                                                                                                                                                      |
| raiz                                                                                    | `RewriteRule ^(README\|CHANGELOG)[^/]*\.md$ - [F]`                                                                                      | a mesma expressão; e `.md` está na lista de tipos negados                                                                                                                                                                                                                                                                                                                                                                                        |
| raiz                                                                                    | `RewriteRule ^modules/.*\.(php\|sql\|md)$ - [F]`                                                                                        | `modules/` inteira nas pastas internas                                                                                                                                                                                                                                                                                                                                                                                                           |
| raiz                                                                                    | `RewriteRule ^uploads/.*\.(php\|phar\|phtml)$ - [F]`                                                                                    | dentro de `/uploads/`: `\.(php[0-9]*\|phtml\|phar\|phps\|pht\|inc\|cgi\|pl\|sh\|py)(/\|$)` negado; e só `/index.php` vai ao PHP-FPM                                                                                                                                                                                                                                                                                                              |
| raiz                                                                                    | `mod_deflate` (html, css, js, json)                                                                                                     | `gzip` (html sempre; css, js, json, svg, xml, texto)                                                                                                                                                                                                                                                                                                                                                                                             |
| raiz                                                                                    | `mod_expires` css/js 7 dias, png/jpg 30 dias                                                                                            | `expires 7d` / `expires 30d` (também gif, webp, svg, ico, woff)                                                                                                                                                                                                                                                                                                                                                                                  |
| `modules/meu`, `modules/enfermagem`, `modules/chat`, `modules/rh`, `modules/documentos` | `Require all denied` + `Options -Indexes`                                                                                               | pastas internas (`modules/`)                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `modules/documentos/logs`, `modules/manutencao/logs`, `modules/rh/storage`              | `Require all denied`                                                                                                                    | pastas internas (`modules/`); no disco, `logs`/`cache` do Documentos são 0770 do `unificar`                                                                                                                                                                                                                                                                                                                                                      |
| `modules/manutencao`                                                                    | `Options -Indexes`                                                                                                                      | idem raiz                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `modules/manutencao`                                                                    | `<FilesMatch "^(config\|module\|cron\|export)\.php$">` negado                                                                           | pastas internas; e todo `.php` que não seja `/index.php` é negado no site inteiro                                                                                                                                                                                                                                                                                                                                                                |
| `modules/manutencao`                                                                    | `<FilesMatch "\.(sql\|md\|log\|ini\|yml\|yaml\|env\|bak\|swp)$">` negado                                                                | `location ~* \.(sql\|md\|log\|ini\|bak\|swp\|env\|ya?ml\|sh\|py\|dist\|lock)$` no site inteiro                                                                                                                                                                                                                                                                                                                                                   |
| `modules/manutencao`                                                                    | `<FilesMatch "^\.">` e `RewriteRule` de `logs/`, `.git`, `.OLD`                                                                         | pastas internas + regra de ocultos                                                                                                                                                                                                                                                                                                                                                                                                               |
| `modules/manutencao`                                                                    | `php_value upload_max_filesize 10M`/`post_max_size 12M` (só com mod_php)                                                                | pool 50M/55M (o maior limite do código é o do Documentos) e `client_max_body_size 55m`                                                                                                                                                                                                                                                                                                                                                           |
| `modules/manutencao`                                                                    | `AddDefaultCharset UTF-8`, `AddType` css/js/svg                                                                                         | `charset utf-8` nos CSS/JS; os tipos vêm do `mime.types` do Nginx; o HTML leva o `Content-Type` do PHP                                                                                                                                                                                                                                                                                                                                           |
| `modules/manutencao`                                                                    | `mod_expires` (imagens 1 mês, css/js 1 semana, woff2 1 mês)                                                                             | idem raiz                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `modules/manutencao`                                                                    | `Header set` nosniff, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`; `Header unset Server`/`X-Powered-By`                  | `add_header` no nível do servidor (`always`, vale para as recusas também); `server_tokens off`; `fastcgi_hide_header X-Powered-By` + `expose_php = Off`                                                                                                                                                                                                                                                                                          |
| `modules/manutencao`                                                                    | `mod_deflate`                                                                                                                           | `gzip`                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `scripts/`                                                                              | `Require all denied` + `Options -Indexes`                                                                                               | pastas internas (a recusa que vale continua em `scripts/_cli.php`)                                                                                                                                                                                                                                                                                                                                                                               |
| `storage/`, `storage/backups/`                                                          | `Require all denied`                                                                                                                    | pastas internas; no disco, `storage/` é 0770 do `unificar` (o `www-data` nem atravessa)                                                                                                                                                                                                                                                                                                                                                          |
| `uploads/`                                                                              | `<FilesMatch "\.(php\|phar\|phtml\|php[0-9]\|phps)$">` negado; `-ExecCGI`; `RemoveHandler`; `AddType text/plain`; `php_flag engine off` | a expressão de PHP dentro de `/uploads/` (nem executa, nem sai como texto); o Nginx não tem CGI; nada de `/uploads/` chega ao PHP-FPM                                                                                                                                                                                                                                                                                                            |
| `uploads/branding`                                                                      | `Require all granted`; PHP negado; `.svg` com CSP sem script e nosniff (U8)                                                             | cai no "resto" de `/uploads/` (arquivo estático se existir); PHP e ocultos negados pelos blocos de cima; o `.svg` tem bloco próprio (`location ~* ^/uploads/branding/…\.svg$`, o mesmo da etapa 4) com `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `nosniff` e os outros cabeçalhos do servidor repetidos (U8, `docs/correcoes-legado.md`; revisão 1 da Aparência, `webapp/docs/porte-aparencia.md` XA34) |
| `uploads/rh/announcements`                                                              | `Require all granted`; PHP negado                                                                                                       | `location ^~ /uploads/rh/`: só imagem de `employees`, `photos`, `announcements`, `rewards` (`Upload::$publicSubdirs`)                                                                                                                                                                                                                                                                                                                            |
| `uploads/rh/announcement_files`                                                         | `Require all denied`                                                                                                                    | negado pelo mesmo bloco (não é subpasta pública); no disco, 0750                                                                                                                                                                                                                                                                                                                                                                                 |
| `uploads/chat/attachments`                                                              | `Require all denied`                                                                                                                    | `location ^~ /uploads/chat/ { deny all; }`, com exceção só para imagens de `emojis/` e `avatars/`; no disco, 0750                                                                                                                                                                                                                                                                                                                                |

**Além da cópia literal** (cada uma com o motivo no próprio `unificar.conf`):

- **`/uploads/chat/` negado inteiro, com exceção explícita.** O anexo do chat
  sai **só** por `index.php?m=chat&page=api&action=downloadAttachment&id=N`,
  que confere se quem pede participa do canal e lê o arquivo com `readfile()`
  (`ApiController::downloadAttachment`). Os emojis personalizados e os
  avatares são públicos (`Upload::url()` aponta direto para eles): só imagens
  dessas duas pastas passam. `allow/deny` são herdados por blocos aninhados,
  por isso o bloco da imagem tem `allow all`.
- **`/uploads/documentos/` negado** — no Apache não tinha `.htaccess` e ficava
  aberto a quem adivinhasse o nome; a entrega sempre foi pelo controlador.
- **Fora de `/uploads/`, só tipos conhecidos** (CSS, JS, imagens, fontes).
  O resto dá 404: a revisão adversarial achou um `dump.rdb` do Redis sendo
  servido pelo ensaio, e com ele `x.php~`, `backup.zip`, `dump.sql.gz`,
  `nohup.out`, `composer.json`, `app.css.orig` — tudo o que o Apache
  entregaria por não estar negado. Conferido no código: nenhuma tela
  referencia outro tipo de estático.
- **Link simbólico não é seguido em `/uploads/`** (`disable_symlinks on`). O
  ensaio serviu `/etc/passwd` por um `logo.png` que era link.
- **Nome desconhecido → conexão fechada (444)**, em HTTP e em HTTPS. Em
  HTTPS isso inclui quem acerta o SNI e manda outro `Host`: antes caía no
  servidor padrão e recebia a página "Welcome to nginx!".
- **Só `/index.php` vai ao PHP-FPM, com o caminho fixo** (`unificar-php.conf`:
  `SCRIPT_FILENAME $realpath_root/index.php`, sem `PATH_INFO`). Os cabeçalhos
  `X-Forwarded-*`, `X-Real-IP`, `CF-*` e `Proxy` do cliente não chegam ao PHP
  (o módulo Documentos ainda confiava neles para registrar IP);
  `X-Accel-Redirect` vindo do PHP é ignorado.

**Precedência dos blocos.** No Nginx, `location =` vence tudo; o prefixo mais
longo marcado `^~` vence as expressões regulares; as expressões regulares são
testadas **na ordem do arquivo** e a primeira que casa vence; o prefixo comum
(`location /`) só vale se nenhuma expressão casar. Daí o desenho: as
negações de pasta e de oculto vêm antes dos blocos de CSS/JS/imagem (uma
`core/x.css` cai na negação, não no estático); `/uploads/` é `^~` e por isso
**repete dentro de si** as negações de oculto e de PHP (as do servidor não
são consultadas ali); e as subpastas com regra própria (`chat`, `rh`,
`documentos`) são `^~` aninhados, que vencem as expressões do próprio
`/uploads/`. O Nginx compara contra a URL já **normalizada** (`%XX`
decodificado, `//` juntado, `.` e `..` resolvidos) — por isso `/%63ore/`,
`//core//`, `/assets/../core/` e `/uploads/chat/emojis/%2e%2e/attachments/`
caem na regra certa.

### Ataques conferidos no ensaio

A revisão adversarial rodou estes ataques com `curl` contra o ensaio local;
os que viraram regra fixa estão no `smoke-test.sh --raiz` e no `ensaio-local.sh
testar`:

| Ataque                                                                                                                           | Resultado                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `/%63ore/`, `/c%6Fre/`, `/core%2f…`, `//core//`, `/./core/`, `/assets/../core/`, `/assets/%2e%2e/core/`, `/uploads/%2e%2e/core/` | 403                                                                                                        |
| `/CORE/`, `/Core/`, `/core./`, `/core%20/`, `/core;/` (não existem no disco, que diferencia maiúsculas)                          | 404                                                                                                        |
| byte nulo (`/core%00/`, `/index.php%00.jpg`)                                                                                     | 400                                                                                                        |
| `/index.php/x`, `/index.php%2fx`, `/Index.php`, `/INDEX.PHP`, `/assets/core/app.css/x.php`, `/uploads/x.jpg/x.php`               | 403 (nada executa)                                                                                         |
| `.php` `.PHP` `.phtml` `.phar` `.pht` `.php5` `.php7` `.phps` `.user.ini` plantados em `uploads/` e no código                    | 403, sem executar e sem entregar o fonte                                                                   |
| `/.git/config`, `/%2egit/config`, `/.GIT/config`, `/.htaccess`, `/assets/.htaccess`, `/.well-known/../.git/config`, `.x.swo`     | 403                                                                                                        |
| `index.php~`, `index.php.bak`, `dump.rdb`, `backup.zip`, `dump.sql.gz`, `app.css.orig`, `x.old`, `nohup.out`, `composer.json`    | 403/404 (antes da revisão: **200 com o conteúdo**, exceto `.bak`)                                          |
| `storage/backups/x.zip`                                                                                                          | 403                                                                                                        |
| link em `uploads/branding/` para `/etc/passwd` e para um arquivo legível                                                         | 404 (antes: **200 com o conteúdo**)                                                                        |
| `/uploads/chat/attachments/a.png`, `…/emojis/../attachments/`, `…/emojis%2f..%2fattachments/`                                    | 403                                                                                                        |
| listagem: `/assets/`, `/uploads/`, `/uploads/branding/`, `/uploads/rh/photos/`                                                   | 403/404, nunca lista                                                                                       |
| `TRACE`, `PUT`, `POST` em CSS                                                                                                    | 405                                                                                                        |
| HTTPS com SNI certo e `Host: evil.test`                                                                                          | conexão fechada (antes: **200, página padrão do Nginx**)                                                   |
| `GET http://evil.test/` (URI absoluta)                                                                                           | conexão fechada                                                                                            |
| dois cabeçalhos `Host`                                                                                                           | 400                                                                                                        |
| `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`, `X-Forwarded-Proto/Host/Ssl/Port`, `CF-Visitor`, `Proxy`                     | não chegam ao PHP (conferido com um `index.php` que lista `$_SERVER`, pelos dois pontos de entrada)        |
| canal de denúncias com 413 (anexo de 56 MB) e 502 (FPM fora)                                                                     | fora do `error_log`; os controles (tela comum) estão lá (antes: **IP + protocolo + chave no `error_log`**) |
| URL interna do desvio (`/__unificar_canal_denuncia__`) pedida de fora                                                            | 404                                                                                                        |

---

## 15. Canal de denúncias e logs (LGPD)

O canal de denúncias do RH tem **anonimato estrutural**: o PHP não grava
`user_id`, `employee_id`, IP nem `AuditLog` nas ações do denunciante. Um log
de servidor comum desfaria isso por fora ("IP X abriu uma denúncia às
14:03"). O que o servidor faz:

- **access log**: o Nginx **não registra** requisição cuja query string
  contenha `complaint` ou `denuncia` (cobre `page=complaints` com
  `action=store`/`receipt`, `page=complaint_track` e `tab=denuncias`), nem as
  que tragam letra codificada em `%XX` (o PHP decodificaria
  `p%61ge=complaint%5Ftrack` e rotearia para o canal; o Nginx não). As telas
  da comissão também ficam fora — a auditoria do PHP continua registrando o
  que a comissão faz. O `smoke-test.sh --log-acesso` prova as quatro rotas
  fora do log e uma requisição comum dentro.
- **error log**: ele grava IP e a requisição inteira (com a query string)
  quando há erro, e o Nginx não aceita condição nele. A revisão provou o
  vazamento derrubando o PHP-FPM: um 502 em `complaint_track` deixava IP,
  protocolo e chave no `unificar.error.log`; um anexo grande demais (413) no
  envio da denúncia deixava IP e hora. Por isso essas requisições são
  **desviadas antes da escolha do bloco** (um `if` + `rewrite` no nível do
  servidor) para um bloco interno com `error_log /dev/null` e sem access
  log; para o PHP nada muda (mesmo `unificar-php.conf`, script fixo,
  `REQUEST_URI` e corpo intactos). O `ensaio-local.sh testar` provoca o 413
  e o 502 de verdade e confere: controles no log, canal fora.
- **estáticos sem log**: CSS, JS e imagens não vão para o access log. Quem
  abre a aba de denúncias baixa o CSS da página com IP e hora logo depois de
  uma requisição de página que **não** está no log — e essa lacuna, ao lado
  dos estáticos, já apontaria o canal. Recusas (403) continuam no log.
- **PHP-FPM**: sem access log (registraria `REMOTE_ADDR` e a query de
  tudo). O `lento.log` guarda só o script e a pilha de chamadas. O aviso de
  requisição lenta ou cortada que o **mestre** escreve no log do FPM leva
  método, URL e query string — sem IP (conferido no binário). Os formulários
  do canal mandam protocolo e chave no corpo (POST); na query vai só a rota.
  Se um dia o canal puser segredo na URL, mude o canal, não o log.
- o formato do access log **não guarda a query string nem o Referer** (busca
  da enfermagem = nome de paciente; o Referer traz a URL anterior inteira):
  só módulo, tela, ação, status e tempo;
- MariaDB sem `general_log` e sem `slow_query_log` por padrão (os dois gravam
  o texto das consultas, com os valores). Ligue o slow log só durante uma
  investigação e apague depois;
- logs do Nginx giram em 14 dias (logrotate padrão do Ubuntu); só o root e o
  grupo `adm` leem.

O que **sobra**, e não tem como o servidor resolver: um erro do próprio Nginx
antes de ele saber a rota (requisição malformada, por exemplo) não passa
pelo desvio — mas também não vem de um navegador usando o canal. E a página
pública de acompanhamento (`complaint_track`) carrega o Bootstrap de um CDN
externo (`cdn.jsdelivr.net`), que recebe o IP de quem abre a página: isso é
do PHP legado, fica registrado aqui para o código novo não repetir.

---

## 16. MariaDB: 11.8 ou 10.11

O padrão é a **11.8 LTS** do repositório oficial da MariaDB (suporte até
2028+, a mesma que o código novo vai usar). O `provisionar.sh` instala a
chave e o repositório do mesmo jeito que o `mariadb_repo_setup` oficial
(`dlm.mariadb.com/repo/mariadb-server/11.8/repo/ubuntu noble`). Se preferir o
script oficial: `curl -LsSO https://r.mariadb.com/downloads/mariadb_repo_setup`,
confira o sha256 publicado e rode com `--mariadb-server-version=mariadb-11.8`.

**Plano B: 10.11 LTS do próprio Ubuntu 24.04** (`MARIADB_ORIGEM=ubuntu` no
`.env`). Use se o repositório oficial estiver fora, se a política da TI for só
pacotes da distribuição, ou se o ensaio com a 11.8 mostrar diferença de
comportamento. O ensaio local deste trabalho rodou na 10.11.

Diferenças que importam para este sistema:

- colação padrão `uca1400_ai_ci` na 11.x → neutralizada no `50-unificar.cnf`
  (as três linhas de charset/colação; o prefixo `loose-` deixa a 10.11
  ignorar a que ela não conhece);
- otimizador com modelo de custo novo na 11.x → rode os testes de
  caracterização (`tests/caracterizacao/`) contra a 11.8 antes do corte;
- trocar de série num servidor que já tem dados é **migração** (backup,
  janela, `mariadb-upgrade`) — o `provisionar.sh` se recusa a fazer sozinho.

---

## 17. Ensaio local

Antes de qualquer coisa ir para o VPS, numa máquina de teste com Nginx e
PHP-FPM instalados (o ensaio usa o 8.3 que existir; a produção usa 8.4):

```bash
sudo deploy/vps/ensaio/ensaio-local.sh tudo
```

Ele cria os usuários `unificar` e `deploy`, um banco (`php
scripts/banco-local.php unificar_vps_ensaio --recriar`), copia o código com o
`publicar.filtro` (e sem os arquivos fora do git da árvore de trabalho, como
seria um clone limpo), gera um `config.php` como o do VPS, roda o
`permissoes.sh`, preenche **os mesmos modelos** (portas 18080/18443,
certificado autoassinado, caminhos em `/srv/unificar-ensaio`) e sobe um
Nginx e um PHP-FPM **próprios** (`nginx -c`, `php-fpm -y`: nada em `/etc`
muda e as portas comuns ficam livres). Depois:

| Passo                     | O que prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validar`                 | `nginx -t`, `php-fpm -t`, `systemd-analyze verify`, `visudo -c` e `shellcheck` — com os valores do ensaio **e** com os de produção                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `testar`                  | smoke test completo (iscas `.css` nas pastas internas, arquivos de tipo desconhecido na pasta do código, link em `uploads/`, `.php` plantado em `uploads/`, Host forjado em HTTPS), access log sem as rotas de denúncia, login como admin e as telas de cada módulo sem erro do PHP; e o **error_log** sem o canal de denúncias com um 413 e um 502 provocados de verdade (o teste derruba e sobe o FPM do ensaio)                                                                                                                                         |
| `cron`                    | o `ExecStart` da unit, como `unificar`, numa caixa com a raiz somente leitura e só as `ReadWritePaths` da unit liberadas; a trava barrando a segunda execução                                                                                                                                                                                                                                                                                                                                                                                              |
| `backup`                  | `backup.sh` dentro da caixa da unit, segundo backup incremental, ping de monitoramento, `--conferir` e `restaurar-ensaio.sh` com contagem por tabela                                                                                                                                                                                                                                                                                                                                                                                                       |
| `publicar`                | o `publicar.sh --simular` de verdade, como `deploy`, a partir de um clone (com o app novo ligado: o passo 2b diz o que construiria; um commit sem `webapp/` é avisado)                                                                                                                                                                                                                                                                                                                                                                                     |
| `webapp`, `webapp-testar` | o app novo: Node, pnpm e Chromium conferidos, build como `deploy`, Node na caixa da unit atrás do Nginx, e2e + smoke `--app` + sandbox, isolamento e canal sem rastro (seção 20)                                                                                                                                                                                                                                                                                                                                                                           |
| `tarefas`                 | as tarefas agendadas do Node na caixa da unit modelo: com o executor `php` não fazem nada; com o `node`, a fila entrega por um SMTP de teste e a limpeza só apaga com o comprovante do backup do dia; a retenção do chat só apaga com a pasta dos anexos gravável e nunca deixa arquivo para trás; trava, a `manutencao-rotina` dando o código a um equipamento fictício e rodando os passos 0 a 4 (OS, avisos, e-mails na fila, sem dobrar nem com duas rodadas juntas), `ACCOUNT LOCK` do usuário do PHP, retorno e `smoke-test.sh --tarefas` (seção 20) |

`ensaio-local.sh parar` para o Nginx, o PHP-FPM e o Node do ensaio; `limpar`
apaga a pasta e os usuários do banco.

---

## 18. Diagnóstico

| Sintoma                                     | Onde olhar                                                                                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 502 Bad Gateway                             | `systemctl status php8.4-fpm`; `journalctl -u php8.4-fpm`; o socket `/run/php/php8.4-fpm-unificar.sock` existe?                                                                    |
| 504 em backup/restauração pela tela         | passou de 300 s (`request_terminate_timeout` = `fastcgi_read_timeout`). Use a linha de comando: `sudo -u unificar php8.4 scripts/backup.php`                                       |
| 413 no upload                               | maior que 55 MB (o limite do Documentos é 50 MB)                                                                                                                                   |
| "Permission denied" no log do PHP           | `sudo unificar-permissoes`                                                                                                                                                         |
| página de instalação / 403 em `install.php` | o `config.php` não está em `/srv/unificar/portal-config/` ou não é legível pelo grupo `unificar`                                                                                   |
| imagem do chat/RH some                      | só `png/jpg/gif/webp` das pastas públicas saem; confira o nome no `unificar.error.log` ("access forbidden by rule")                                                                |
| e-mail não sai                              | Administração → E-mail → Diagnóstico; `journalctl -u unificar-cron` (a fila roda no cron); depois da virada, `journalctl -u unificar-tarefa@fila-email` e `sudo unificar-executor` |
| lentidão                                    | `/var/log/php8.4-fpm-unificar-lento.log` (pedidos > 10 s, com a pilha); `pm.max_children` atingido aparece no log do FPM                                                           |

Logs: Nginx em `/var/log/nginx/unificar.{access,error}.log`; PHP em
`/srv/unificar/portal/storage/logs/php_errors.log`; cron e backup no
`journalctl`.

---

## 19. Depois: a convivência com o Node

Este VPS já nasce pensado para a etapa seguinte: o Node (Fastify) sobe numa
porta local, e o Nginx ganha um `location` por módulo migrado, apontando para
ele — o resto continua no `location = /index.php`. Como o PHP decide o
módulo por `?m=<slug>`, o roteamento por módulo será por caminho novo
(`/app/<módulo>/`) ou por `map $arg_m`, decidido na frente do código novo.
O mesmo banco, o mesmo domínio, a mesma sessão de usuário durante a
transição — é assunto do `webapp/`, não deste runbook. O que importa aqui:
RAM para os dois (seção 3), o pool do PHP com usuário próprio (o Node terá o
dele) e as regras de negação do Nginx já cobrindo `webapp/`.

Com `WEBAPP_PUBLICAR=0` (o padrão) este Nginx não encaminha nada para
`/app/` (cai no `location /` e dá 404). A publicação do Node, quando for a
hora, está na seção 20 — o bloco da §8 de `webapp/docs/arquitetura.md`, com o
canal sem rastro fora dos dois logs e `X-Forwarded-For $remote_addr`.

> **Migração total (12/12/2026).** Não haverá `location` por módulo nem
> período com os dois atendendo: o PHP atende sozinho até o dia da virada, e
> então o Node passa a atender tudo de uma vez, com uma configuração única do
> Nginx (endereços antigos traduzidos pelo Node, PHP-FPM parado mas instalado
> só para a contingência da virada). O bloco do canal de denúncias continua. O
> plano, com o modo "sem PHP" destes scripts, está em
> [`webapp/docs/migracao-total.md`](../../webapp/docs/migracao-total.md), §8.
>
> **Sem prazo de retorno (23/12/2026).** O dono decidiu que não é preciso
> manter o PHP funcionando sobre o que o Node grava. Não há mais o retorno R1
> ("volta com os dados"): fica só a contingência R2 (restaurar o retrato da
> virada e religar o PHP do commit da virada), até a manhã de D+1, prazo
> confirmado pelo dono em 23/12/2026 (plano, §8.12). Depois dela, só correção para frente, e o PHP sai do
> servidor (plano, §8.13).

---

## 20. App novo (/app): publicação opcional do Node

> **Migração total (12/12/2026).** Em produção o `/app` **não é publicado**
> antes do dia da virada (`WEBAPP_PUBLICAR=0`): publicar seria pôr os dois
> sistemas para atender ao mesmo tempo. `WEBAPP_PUBLICAR=1` fica para o VPS
> de testes. Na produção, o Node é instalado sem publicar uma semana antes
> (um modo novo, a escrever) e o Nginx troca de uma vez no dia da virada. A
> convivência de Documentos descrita abaixo (pasta dividida com o PHP-FPM,
> cron no PHP, Node sem e-mail) vale só no ambiente de testes durante o porte
> ([`webapp/docs/migracao-total.md`](../../webapp/docs/migracao-total.md),
> §6, §8.1 e §8.8).

O código novo (`webapp/`: API Fastify + PWA React) roda **ao lado** do PHP,
no mesmo domínio e no mesmo banco, sob `/app/`. É **opcional** e começa
desligado: com `WEBAPP_PUBLICAR=0` no `.env` (o padrão) nada do que está
abaixo é instalado, o site do Nginx sai igual ao de antes (`/app/` dá 404),
o `unificar-publicar` só publica o PHP e o `smoke-test.sh` só confere o PHP.
Ligado ou desligado, **nenhuma regra do PHP muda**: o Node só recebe
`/app/`, tem usuário, banco (usuário próprio) e processo próprios.

```
            Nginx (443)
   /app/ ───────┼──────────────── resto do domínio
        │       │                         │
 127.0.0.1:3000 │                   PHP-FPM (pool unificar)
 unificar-webapp.service                  │
 (Node + Chromium do PDF)                 │
   │  usuário unificar-webapp             │
   ├── MariaDB: usuário unificar_webapp (só as tabelas da lista) ─┤ mesmo banco
   ├── uploads/layouts e uploads/documentos ──────────────────────┤ mesmas pastas
   └── Redis 127.0.0.1:6379, com senha (sessões)
```

Desde o porte da parte 1 dos **Documentos** (`webapp/docs/porte-documentos.md`,
§16), o app novo atende também `/app/documentos` (controlados, não
controlados, configuração e notificações) — com o PHP de Documentos no ar,
lendo e gravando as mesmas linhas e os mesmos arquivos. O que isso pede do
VPS, e só isso: privilégios por coluna nas tabelas `doc_*` e em
`notifications`; a pasta `uploads/documentos` dividida com o PHP-FPM por um
grupo próprio; os limites de corpo de `/app/api/documentos/` no Nginx iguais
aos da API; e a conferência dessa pasta no `publicar.sh` e no smoke test.
Continuam no PHP, sem mudança: os indicadores e o resto da parte 2, o
dashboard e o **cron** dos Documentos (`cron.php --module=documentos`, no
`unificar-cron.timer`: avisos de validade e o único e-mail do módulo, sobre
as mesmas tabelas). O Node **não envia e-mail** (§5.1 da especificação: o
PHP também não envia nas transições).

> **Serviços do núcleo (etapa 1 da migração total, 12/12/2026).** O Node
> ganhou notificações, auditoria, a fila de e-mail e a limpeza
> (`webapp/docs/porte-nucleo.md`). O `webapp.env` passa a ter `APP_KEY` e
> `MAIL_*`, e há tarefas agendadas do Node — **instaladas e desligadas**:
> quem envia e-mail e limpa continua sendo o `cron.php` até o dia da virada.
> Ver "Tarefas agendadas do app novo", abaixo.

> **Comunicação (etapa 10 da migração total).** O app tem o chat
> (`/app/chat`, `webapp/docs/porte-chat.md`), **preparado, não ligado**: o
> chat que as pessoas usam continua sendo o do PHP. O que entrou no VPS:
> privilégios por coluna nas tabelas `chat_*`, o `location /app/api/chat/`
> com os limites de corpo da API, a tarefa `chat-retencao` (timer desligado,
> gravação só em `uploads/chat/attachments`), as conferências do smoke test
> e o passo do chat no ensaio. A pasta dos anexos continua do PHP e negada
> no Nginx; o Node só grava nela depois do modo "sem PHP" do
> `permissoes.sh` (etapa 11).

### Decisão: o build roda NO SERVIDOR

O `unificar-publicar` constrói o `webapp/` do mesmo commit no próprio VPS,
como o usuário `deploy`. Por quê, e não um pacote pronto vindo de fora:

- **A origem já é o git.** O PHP é publicado a partir de um clone; o app
  novo vem do MESMO commit (`git archive`), sem um segundo canal de
  entrega para proteger (um pacote copiado de um notebook não tem
  procedência; um artefato de CI assinado exigiria uma CI com armazenamento
  e assinatura que ainda não existe).
- **Cada pacote é conferido.** `pnpm install --frozen-lockfile` instala
  exatamente o `pnpm-lock.yaml` do commit, conferindo o sha512 de cada
  pacote; scripts de instalação, só os do esbuild (pnpm 10 +
  `onlyBuiltDependencies`).
- **Binários da plataforma certa.** `@node-rs/bcrypt` e o esbuild têm
  binário por sistema; instalados no próprio servidor, são os do Ubuntu
  24.04 x86_64, sem risco de um build feito em outra máquina.
- **O que roda não carrega o build.** `pnpm deploy --prod` monta a versão
  só com as dependências de produção (`versoes/<commit>/api`) e o build do
  web (`versoes/<commit>/web`); Vite, TypeScript e Vitest ficam na pasta de
  construção, que o serviço nem lê.

O custo: o VPS precisa alcançar o registro do npm na hora de publicar (a
saída já é liberada pelo ufw) e o build pesa pouco: medido, ~600 MB de pico
por ~4 s (no ensaio, 10–11 s com o install e o deploy; teto de 2 GB de
pilha). Quando houver CI com artefato assinado, trocar é mudar só o passo 2b
do `publicar.sh`.

### Arrumação no disco

| Caminho                                                                                                    | Dono                                                          | O que é                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/opt/unificar/node/v22.23.5` (+ link `atual`)                                                             | root 0755                                                     | Node, do tarball oficial conferido                                                                                                                               |
| `/opt/unificar/pnpm/10.28.0`                                                                               | root 0755                                                     | pnpm, do registro do npm conferido (só quem constrói usa)                                                                                                        |
| `/opt/unificar/pw-browsers/chromium_headless_shell-1243`                                                   | root 0755                                                     | Chromium do PDF (Chrome for Testing), conferido                                                                                                                  |
| `/srv/unificar/webapp/versoes/<commit>/{api,web}`                                                          | `deploy` 0755                                                 | versões publicadas (imutáveis; as 3 últimas ficam)                                                                                                               |
| `/srv/unificar/webapp/atual` → `versoes/<commit>`                                                          | `deploy`                                                      | a versão no ar (trocada de uma vez)                                                                                                                              |
| `/srv/unificar/webapp/construcao/`, `pnpm-store/`                                                          | `deploy`                                                      | pasta de build (apagada no fim) e cache do pnpm                                                                                                                  |
| `/etc/unificar/webapp.env`                                                                                 | root 0600                                                     | ambiente do Node, com os segredos (seção abaixo)                                                                                                                 |
| `/etc/systemd/system/unificar-webapp.service`                                                              | root                                                          | a unit                                                                                                                                                           |
| `/etc/nginx/snippets/unificar-app.conf`                                                                    | root                                                          | o proxy de `/app/`                                                                                                                                               |
| `/etc/redis/unificar.conf`                                                                                 | root:redis 0640                                               | Redis só local, com a senha                                                                                                                                      |
| `/etc/apparmor.d/unificar-chromium`                                                                        | root                                                          | perfil do sandbox do Chromium                                                                                                                                    |
| `/srv/unificar/portal/uploads/layouts`                                                                     | `unificar:unificar-webapp` 0775                               | uma das TRÊS pastas em que o Node grava (as imagens dos layouts, as mesmas do PHP)                                                                               |
| `/srv/unificar/portal/uploads/documentos`                                                                  | `unificar:unificar-documentos` 3770 (pastas), 0640 (arquivos) | a segunda: os arquivos dos Documentos, os mesmos do PHP (grupo só dos dois usuários; o `www-data` não atravessa)                                                 |
| `/srv/unificar/portal/storage` e `storage/uploads`                                                         | `unificar:unificar-webapp` 0710                               | o Node só atravessa (não lista nem entra em `logs/`, `cache/`, `backups/` nem nas privadas do RH, que seguem 0770 do PHP), para chegar à pasta de baixo          |
| `/srv/unificar/portal/storage/uploads/manutencao` (`os_photos`, `calibrations`, `cleaning`, `inspections`) | `unificar-webapp` 0750 (pastas), 0640 (arquivos)              | a terceira: a raiz privada da Manutenção, só do Node — fotos de OS, de limpeza e de inspeção e certificados de calibração (DM4/DM105; seção "Manutenção" abaixo) |

### Ligar

```bash
# 1. No /etc/unificar/unificar.env:  WEBAPP_PUBLICAR=1  (o resto tem padrão)
sudoedit /etc/unificar/unificar.env
# 2. Instalar o que o Node precisa e regravar Nginx, sudoers e scripts
#    (pastas: aplica o grupo do Node em uploads/layouts e o grupo
#    unificar-documentos em uploads/documentos; a primeira vez recarrega o
#    PHP-FPM, para o pool entrar no grupo)
sudo /srv/unificar/repo/deploy/vps/provisionar.sh --somente webapp,nginx,scripts,sudoers,pastas
# 3. Guardar o /etc/unificar/webapp.env (gerado agora) no cofre de senhas.
#    Conferir APP_NAME, o APP_KEY (igual à app.key do config.php) e, se o
#    portal usa Moodle, o bloco MOODLE_* (e rodar "--somente webapp" de
#    novo: libera a rede de saída da unit).
# 4. Publicar (como deploy): constrói o webapp/ do commit, sobe o serviço
sudo -iu deploy unificar-publicar
# 5. Conferir
unificar-smoke-test --app https://<DOMINIO>
```

A etapa `webapp` do `provisionar.sh`, na ordem:

| Passo                       | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arquitetura                 | só x86_64 (o Chrome for Testing não tem Linux arm64)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| usuário                     | `unificar-webapp`: sistema, sem shell, sem casa, não é dono de nada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| pacotes                     | as bibliotecas do headless shell (a lista do playwright-core 1.63 para o 24.04, sem rodar o `install-deps` de terceiro como root), as fontes da §5.5 da especificação (`fonts-liberation2`, `fonts-crosextra-carlito`, `-caladea`, `fonts-dejavu-core`, e para emoji e CJK `fonts-noto-color-emoji` e `fonts-wqy-zenhei`; nada de `ttf-mscorefonts`, por licença) e o `redis-server`                                                                                                                                                                 |
| Node, pnpm, Chromium        | baixados por https e **conferidos contra os resumos de `webapp/versoes.conf`** antes de extrair; arquivo que não bate é apagado e nada é instalado                                                                                                                                                                                                                                                                                                                                                                                                   |
| AppArmor                    | o perfil `unificar-chromium` (`userns` só para o headless shell; ver abaixo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `webapp.env`                | gerado UMA vez, com `SESSION_SECRET`, a senha do MariaDB e a do Redis aleatórias (`openssl rand -hex`); depois, nunca reescrito                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Redis                       | `/etc/redis/unificar.conf` + `include` no fim do `redis.conf`; confere PONG com a senha e que nada escuta fora do loopback                                                                                                                                                                                                                                                                                                                                                                                                                           |
| banco                       | usuário `unificar_webapp@localhost` (`MAX_USER_CONNECTIONS 20`) com `REVOKE ALL` e um `GRANT` por linha de `mariadb/webapp-privilegios.txt` (nos Documentos, por coluna)                                                                                                                                                                                                                                                                                                                                                                             |
| grupo dos Documentos        | `unificar-documentos` (`GRUPO_DOCUMENTOS` do `.env`), com o usuário do PHP e o do Node e mais ninguém (`webapp_grupo_documentos` do `lib/webapp.sh`); se o do PHP acabou de entrar, `systemctl reload php8.4-fpm` (os processos do pool só ganham o grupo quando são criados de novo)                                                                                                                                                                                                                                                                |
| pastas                      | `/srv/unificar/webapp/*` do deploy; `unificar-permissoes` (grupo do Node em `uploads/layouts`, grupo comum em `uploads/documentos`); `uploads/documentos/hospital_<id>` de cada unidade já em 3770 (`webapp_pastas_unidades`: as de `doc_hospitals` e a `default_hospital_id`)                                                                                                                                                                                                                                                                       |
| unit                        | `unificar-webapp.service` + `systemd-analyze verify`; sobe se já houver versão publicada e espera o `/healthz`                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `webapp.env` × `config.php` | `APP_KEY` igual à `app.key` (comparadas pelo sha256, sem mostrar), com lembrete próprio para a `app.key` presente e **vazia** no `config.php` (nenhum `APP_KEY` a reproduz: gerar uma chave nos dois e recadastrar as senhas) e para o `APP_KEY` vazio com a `app.key` ausente (gravar `APP_KEY=sem-chave`; a fila recusa vazio em produção — achado fid1-04); as chaves das tarefas presentes — o arquivo nunca é reescrito, então o que falta vira lembrete para acrescentar à mão                                                                 |
| tarefas                     | `unificar-tarefa@.service`, um timer por tarefa, os complementos, `unificar-tarefa-falhou` e `unificar-executor`; `systemd-analyze verify`; toda tarefa do `dist/tarefas.js --listar` publicado tem timer; timers **desligados** com `TAREFAS_NODE=0` (o padrão) — **menos** com `cron.executor = node`, quando ficam como estão, com PERIGO (desligá-los deixaria as rotinas sem ninguém; carga1-05), e nada é tocado se o banco não responde; o `unificar-executor estado` no fim (PERIGO se as rotinas puderem rodar nos dois lados ou em nenhum) |

### Fontes verificáveis

Os resumos estão em `webapp/versoes.conf`, com a procedência anotada:

- **Node 22.23.5** (LTS de manutenção até 30/04/2027, a versão dos testes):
  o sha256 do `SHASUMS256.txt` de nodejs.org, cuja assinatura foi conferida
  com o gpg contra as chaves da equipe de release do Node.
- **pnpm 10.28.0**: o `integrity` (sha512) que o registro do npm publica, o
  mesmo formato do lockfile; tem de ser o `packageManager` do
  `webapp/package.json` (senão o pnpm 10 trocaria de versão sozinho).
- **Chromium 153.0.8010.12 / revisão 1243**: o headless shell que o
  playwright-core 1.63.0 usa, do bucket oficial do Chrome for Testing
  (Google); o md5 do próprio Google Cloud Storage bateu com o arquivo.

O `pnpm test` (`apps/api/test/unidade/implantacao.test.ts`) falha se o pnpm
fixado não for o do `packageManager` ou se o Chromium não for o que o
playwright-core do lockfile procura. Trocar de versão: os três campos
juntos, conferidos do mesmo jeito, e o ensaio local antes.

### A unit (`unificar-webapp.service`)

- usuário `unificar-webapp`; `EnvironmentFile=/etc/unificar/webapp.env` (o
  systemd lê como root; o processo não lê o arquivo);
- `ProtectSystem=strict` com `ReadWritePaths` **só** em `uploads/layouts` e
  `uploads/documentos` (as duas pastas que o PHP também grava; o grupo
  `unificar-documentos` vem do `/etc/group`, que o systemd aplica ao
  usuário da unit), em `<STORAGE_DIR>/uploads/manutencao` (a raiz privada
  da Manutenção, só do Node; com `-`, do `STORAGE_DIR` do `webapp.env`,
  pelo `webapp_manutencao_escrita` do `lib/webapp.sh`) e nas duas raízes de
  arquivo do RH (`-<STORAGE_DIR>/uploads/rh -<UPLOADS_DIR>/rh`, linha
  `@@RH_ESCRITA@@`; ver "RH no servidor" abaixo) — com o `-`, a unit sobe
  sem elas, e até o modo "sem PHP" (etapa 11) as do RH são do PHP e o Node
  não grava nelas;
  `ProtectHome`, `PrivateTmp` (o perfil temporário do Chromium),
  `PrivateDevices`, `NoNewPrivileges`, nenhuma capability, `ProtectKernel*`,
  `ProtectProc=invisible`, `RestrictSUIDSGID`, `LockPersonality`;
- `RestrictNamespaces=user pid net` — exatamente os três que o sandbox do
  Chromium cria (o ensaio conferiu nos processos);
- `MemoryHigh=1G`, `MemoryMax=1536M` (Node + Chromium; `.env`),
  `TasksMax=512`, `LimitCORE=0` (core dump teria dados de saúde),
  `OOMScoreAdjust=100` (num aperto da máquina, morre antes do MariaDB e do
  PHP; dentro do cgroup, o renderizador do Chromium — que fica em 300 ou
  mais — morre antes do Node), `OOMPolicy=continue` (a morte de um
  renderizador não para a unit), `CPUWeight=50`;
- com o Moodle desligado no `webapp.env`, `IPAddressDeny=any` +
  `IPAddressAllow=localhost`: o Node não fala com nada fora da máquina;
- de fora, de propósito (motivo na unit): `MemoryDenyWriteExecute` (o JIT do
  V8), `SystemCallFilter` (o Chromium põe o próprio seccomp e usa chroot e
  namespaces), `ProcSubset`/`PrivateUsers` (impediriam o sandbox).
- `systemd-analyze security`: **3.2 OK**.
- `Restart=on-failure` sem teto de partidas (`StartLimitIntervalSec=0`) e
  com espera crescente (`RestartSec=3`, `RestartSteps=5`,
  `RestartMaxDelaySec=60`): com o teto antigo (10 partidas em 5 minutos),
  dez quedas provocadas de propósito (seg-08: um documento denso esgotava o
  heap) deixavam a unit `failed` e o `/app/` fora até alguém entrar na
  máquina. Quem trava de vez continua aparecendo
  no `systemctl status` e no journal, com uma partida por minuto.

### Banco: usuário próprio, privilégio mínimo

`mariadb/webapp-privilegios.txt` lista as tabelas do schema Drizzle
(`webapp/packages/db/src/schema`) com as operações que a API faz em cada uma
— `users` (SELECT; INSERT só para o 1º login pelo Moodle, por coluna; UPDATE
só de `last_login_at`), a visão `unificar_webapp_contas` (abaixo),
`login_attempts` (SELECT, INSERT, DELETE), os serviços do núcleo
(auditoria, notificações, fila de e-mail, limpeza; abaixo), as da
Intranet, as dos Documentos (partes 1 e 2) **por coluna** (abaixo), e o
resto só leitura. Fora da lista, o Node não enxerga nada: RH, enfermagem e o
`details` da auditoria são recusados pelo banco. Só SELECT/INSERT/UPDATE/DELETE são aceitos (sem DDL, sem GRANT).

**Documentos (parte 1): por coluna, levantado pelo próprio MariaDB.** As
linhas de `doc_documents`, `doc_document_versions`, `doc_document_history`,
`doc_document_acknowledgments`, `doc_document_categories`, `doc_sectors`,
`doc_user_sectors`, `doc_indicators` e `notifications` têm SÓ as colunas que
a API lê ou grava. Como a lista saiu (porte-documentos.md §16.1): o e2e
inteiro rodou com a API num usuário de banco próprio e o `general_log`
ligado; cada forma de comando que esse usuário mandou foi repetida por um
usuário que começava só com a lista antiga e, a cada recusa, ganhava
exatamente a coluna que a mensagem do MariaDB pedia; no fim, cada coluna
acrescentada foi tirada de novo para ver se fazia falta. Os comandos dos
testes de integração dos Documentos foram repetidos do mesmo jeito (o que
faltou ali era só dos próprios testes). O que a lista deixa de fora, de
propósito:

| Tabela                                         | Fica de fora                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `doc_documents`                                | DELETE (a exclusão é lógica); UPDATE de `id`, `hospital_id` (a unidade), `is_controlled` (o tipo), `created_by`, `created_at`                    |
| `doc_document_versions`                        | DELETE (as versões ficam)                                                                                                                        |
| `doc_document_history`                         | UPDATE e DELETE (a linha do tempo só cresce); a leitura de `from_status`/`to_status`                                                             |
| `doc_document_acknowledgments`                 | UPDATE e DELETE; a leitura de `ip_address` (o IP de quem deu ciência é gravado como no PHP e nunca lido pelo Node)                               |
| `doc_sectors`                                  | DELETE (exclusão lógica); UPDATE de `id`, `hospital_id`, `created_at`                                                                            |
| `doc_user_sectors`                             | UPDATE (a pessoa entra ou sai do setor)                                                                                                          |
| `doc_indicators`                               | DELETE (a exclusão é lógica); UPDATE de `id`, `hospital_id` (a unidade), `created_by`, `created_at`                                              |
| `doc_indicator_data`                           | DELETE (a exclusão do lançamento é lógica); UPDATE de `id`, `indicator_id`, `reference_date`, `created_at`                                       |
| `doc_indicator_data_values`                    | UPDATE (os valores saem e entram de novo, como no PHP)                                                                                           |
| `doc_indicator_actions`                        | DELETE; UPDATE de título, descrição, tipo, causa, responsável e prazo (a ação não é reescrita); a leitura de `root_cause` e `verification`       |
| `doc_indicator_imports`, `doc_system_settings` | tudo (o PHP também não usa)                                                                                                                      |
| `notifications`                                | UPDATE de qualquer coluna além de `read_at` (desde os serviços do núcleo o Node também cria notificações e lê o `link`, para traduzi-lo; abaixo) |

**Documentos (parte 2): indicadores, lançamentos, planos e a rotina de
vencimento** (`webapp/docs/porte-documentos-parte2.md`, §8 e §15). As linhas
de `doc_indicators`, `doc_indicator_variables`, `doc_indicator_data`,
`doc_indicator_data_values` e `doc_indicator_actions` saem das colunas que
as rotas dos indicadores e a tarefa `documentos-vencimentos` leem e gravam
(schema Drizzle); a rotina não ganhou nada além do que a parte 1 e o núcleo
já tinham: lê `doc_documents` (as colunas da parte 1), `users`,
`permission_grants`, `user_group_members` e `doc_user_sectors`, e grava só
pelo `notificar()` (`notifications`) e pelo `enfileirar()` (`mail_queue`).
Conferido pelo bloco da parte 2 do `usuario-do-banco.test.ts` (as 21 rotas
com esses GRANT num usuário descartável, e a rotina simulada) e, no ensaio,
pela unit modelo com o usuário de produção rodando a rotina DE VERDADE (avisos
gravados, e-mails na fila e entregues ao SMTP de teste) e pelo e2e inteiro
das telas da parte 2 atrás do Nginx.

Colunas por nome têm outro efeito: uma coluna nova que uma migração do PHP
acrescente a essas tabelas fica fora do alcance do Node até entrar na lista.
O `INSERT` do Drizzle cita todas as colunas da tabela (as que não recebem
valor vão como `DEFAULT`), então o INSERT lista todas; e o `INSERT ...
ON DUPLICATE KEY UPDATE` das versões pede UPDATE em todas as colunas do
INSERT (regra do MariaDB, conferida no ensaio).

O `usuario-do-banco.test.ts` monta esses GRANT num usuário descartável e
roda o fluxo inteiro de um documento (categoria, setor, usuários do setor,
envio com arquivo, versão nova, enviar/devolver/aprovar/marcar revisado,
ciência, listas, CSV, papel, notificações e as remoções), confere que cada
coluna citada existe no schema Drizzle e que o banco recusa o que ficou de
fora; o e2e inteiro também passou com esse usuário (`E2E_API_DB_USER`,
README do `webapp/`) e, no ensaio, com o usuário de produção atrás do Nginx.

Dois testes do `pnpm test` (`apps/api/test/integracao/usuario-do-banco.test.ts`)
montam esses mesmos GRANT num usuário descartável: a lista tem de cobrir o
schema Drizzle; com ela, a API faz login e exclui layout; fora dela, o banco
recusa. E o código que lia tabela de outro módulo com `try/catch` agora só
engole **tabela ausente** — permissão negada sobe (antes, um GRANT faltando
faria a exclusão de um layout em uso nos Documentos apagá-lo em vez de
desativá-lo; o teste prova). No ensaio, o e2e inteiro roda com esse usuário.

**Serviços do núcleo (etapa 1 da migração total), por coluna.** O que as
rotas de notificações e de auditoria e as tarefas `fila-email` e `limpeza`
leem e gravam (`webapp/docs/porte-nucleo.md`), conferido pelo
`usuario-do-banco.test.ts` com esses GRANT num usuário descartável — o sino,
a tela geral, a auditoria com o "Mostrar IP", a fila entregando num SMTP
falso, a limpeza apagando o que passou do prazo em cada tabela e o registro
das tarefas — e, no ensaio, pela unit modelo com o usuário de produção:

| Tabela                                        | O Node pode                                                                                                                   | Fica de fora                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audit_log`                                   | INSERT só nas colunas do `Core\Audit::log` (sem `id` e sem `created_at`: o banco numera e põe a hora); ler as colunas da tela | `details` (o JSON da ação, que a tela não mostra); UPDATE; DELETE direto (seg1-06)                                                                                                                                                                           |
| visão `unificar_webapp_auditoria_vencida`     | SELECT e DELETE (a limpeza)                                                                                                   | qualquer linha dentro do prazo gravado em `cleanup.audit_days` (sem a chave, 365 dias; nunca menos de 90; 0 = nada)                                                                                                                                          |
| `notifications`                               | ler, criar (`notificar`), marcar `read_at`, DELETE (a remoção por pessoa da tela de Documentos e a limpeza)                   | UPDATE de título, mensagem, link, dono. Não é imutabilidade: com DELETE e INSERT, uma notificação dá lugar a outra com o mesmo id; quem tem esse SQL já notifica qualquer pessoa, então a troca não dá alcance novo (seg1-06)                                |
| `mail_queue`                                  | enfileirar; ler o que a fila e a tela usam; UPDATE só das colunas de estado (reserva, tentativas, resultado)                  | reescrever destinatário, assunto ou corpo de uma mensagem já na fila, nem por UPDATE nem por DELETE e INSERT com o mesmo id (sem DELETE direto, seg1-06); ler `to_name`; `ref_type` e `ref_id` só são lidos para a redefinição de senha (seg1-02 da etapa 3) |
| visão `unificar_webapp_fila_vencida`          | SELECT e DELETE (a limpeza)                                                                                                   | mensagem pendente; enviada ou falhada dentro do prazo gravado em `cleanup.mail_queue_days` (sem a chave, 60 dias; nunca menos de 7)                                                                                                                          |
| `mail_tests`, `password_resets`               | ler `created_at` e DELETE (a limpeza); a etapa 3 acrescenta o que as telas de e-mail e a recuperação de senha pedem (abaixo)  | o resto (abaixo)                                                                                                                                                                                                                                             |
| `settings`                                    | SELECT (marca, e-mail, prazos, `cron.executor`)                                                                               | qualquer gravação direta                                                                                                                                                                                                                                     |
| visão `unificar_webapp_configuracoes`         | INSERT/UPDATE das chaves `tarefas.%` (o registro de cada execução) e `cleanup.last_run_*` (as marcas da limpeza)              | toda outra chave, inclusive trocar uma chave da visão por outra de fora (`CHECK OPTION`)                                                                                                                                                                     |
| `doc_document_history`                        | ler e acrescentar (como nos Documentos)                                                                                       | DELETE direto (a linha do tempo dos Documentos é a prova de quem alterou)                                                                                                                                                                                    |
| visão `unificar_webapp_historico_doc_vencido` | SELECT e DELETE (a limpeza, quando a tela de Limpeza grava um prazo para o histórico; achado fid2-02)                         | tudo, sem a chave `cleanup.doc_history_days` ou com 0 (o padrão é nunca apagar); com prazo, qualquer linha dentro dele (nunca menos de 365 dias; vc-seg-03)                                                                                                  |

A visão segue o padrão da de contas (abaixo): criada pelo
`webapp-visoes.sql` antes dos GRANT, `SQL SECURITY DEFINER`, `WITH CASCADED
CHECK OPTION`; o `webapp.env` liga o uso dela (`DB_CONFIGURACOES_PELA_VISAO=1`).
A mesma variável faz a limpeza apagar a auditoria, a fila e o histórico dos
Documentos pelas visões "vencidas" (achados seg1-06 e fid2-02 da revisão do
núcleo): antes, com DELETE direto em `audit_log`, quem tivesse SQL no Node
apagava a trilha recente (o "Mostrar IP", as ações do PHP); com DELETE direto
em `mail_queue`, trocava uma mensagem pendente por outra com o mesmo id; e,
sem DELETE nenhum em `doc_document_history`, o prazo que a tela de Limpeza
grava para o histórico (no mínimo 365 dias, como no PHP) não apagava nada e
o alvo ia para o erro do registro. As visões leem o prazo GRAVADO em
`settings`, como o `Cleanup::dias` do PHP (chave ausente = o padrão do alvo,
0 = nunca, e no mínimo o piso), e o mesmo prazo vai no `WHERE` da limpeza:
com o piso fixo de antes, quem tivesse SQL no Node apagava o histórico dos
Documentos de mais de um ano mesmo com a limpeza dele desligada (achado
vc-seg-03). Um valor fora do formato que a tela grava (só dígitos) deixa a
visão vazia. Desde a etapa 3, a tela de Limpeza do app novo grava essas
chaves pela visão de configurações (como a do PHP): quem tivesse o SQL do
Node chega ao mesmo que o administrador na tela — encurtar o prazo até o
piso (90 dias na auditoria, 7 na fila, 365 no histórico dos Documentos) e
ligar a limpeza do histórico —, nunca abaixo do piso, que é a garantia que
fica (registrado em `webapp/docs/porte-administracao.md`, XA37, e pendente
de decisão do dono, DA7: restringir na visão os prazos que o Node grava ou
manter como está).
O INSERT em `mail_queue` também ficou sem `id` e sem `created_at` (achado
seg2-02): a pendente antiga levada a `failed` e apagada pela visão volta, no
máximo, como mensagem nova, com outro id e a hora de agora.
O MariaDB não tem GRANT por linha: sem a visão, o UPDATE em `settings` daria
ao Node trocar o `cron.executor`, a configuração do SMTP ou a marca. O
`INSERT ... ON DUPLICATE KEY UPDATE` do registro pede UPDATE também em
`setting_key` (regra do MariaDB, conferida); o `CHECK OPTION` impede que isso
mova uma linha para fora das chaves da visão.

**Comunicação (chat, etapa 10 da migração total), por coluna.** As dez
tabelas `chat_*` do schema Drizzle, levantadas como nos Documentos: o SQL que
o módulo manda de verdade (testes de rotas, de tarefas, do usuário do banco e
o e2e do chat inteiro com um usuário restrito) repetido com `PREPARE` por um
usuário só com a lista — o MariaDB confere os privilégios sem executar —, e
cada coluna tirada uma a uma para provar que faz falta
(`webapp/docs/porte-chat.md` §14.2). O PHP do chat continua no ar e é quem
os usuários usam; o app grava as mesmas linhas.

| Tabela                                                                                | O Node pode                                                                                                                                                     | Fica de fora                                                                                   |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `chat_channels`                                                                       | ler o que as telas mostram; criar canal; UPDATE de nome, descrição, tópico, categoria, arquivado, somente leitura, retenção, modo lento, fixadas, threads       | DELETE (canal só arquiva); trocar `slug`, `type`, `created_by`, `is_general` ou as datas       |
| `chat_channel_members`                                                                | ler, entrar (INSERT), sair (DELETE), UPDATE só de `last_read_message_id`                                                                                        | trocar o papel ou o canal de um membro; `notifications`                                        |
| `chat_messages`                                                                       | ler (sem `metadata`), enviar, editar, fixar, apagar (lógico) e DELETE (a retenção)                                                                              | trocar autor, canal, mensagem-mãe, tipo ou `created_at` de uma mensagem; `metadata`            |
| `chat_message_reactions`, `chat_channel_favorites`                                    | ler, INSERT, DELETE                                                                                                                                             | UPDATE                                                                                         |
| `chat_message_attachments`                                                            | ler (sem `user_id`), INSERT, DELETE (exclusão e retenção)                                                                                                       | UPDATE (repontar o arquivo de um anexo)                                                        |
| `chat_mentions`                                                                       | INSERT (`message_id`, `user_id`, `type`, `created_at`); ler `message_id` e `user_id` (a exclusão de uma mensagem acha os mencionados para apagar o aviso deles) | ler `type`, alterar, apagar (o `ON DELETE CASCADE` da mensagem não pede privilégio); `team_id` |
| `chat_channel_categories`, `chat_custom_emojis`                                       | ler, criar, UPDATE de nome e ordem (categorias), DELETE                                                                                                         | `is_collapsed`; UPDATE em emoji                                                                |
| `chat_presence`                                                                       | INSERT/UPDATE de `user_id`, `status`, `last_seen_at`; SELECT só de `status` e `last_seen_at` (o `ON DUPLICATE KEY UPDATE` lê as colunas que reescreve)          | `status_text`, `status_emoji`, `timezone`; DELETE                                              |
| `chat_polls`, `chat_tasks`, `chat_settings` e as outras tabelas do PHP fora do schema | nada                                                                                                                                                            | tudo                                                                                           |

O `usuario-do-banco.test.ts` monta esses GRANT num usuário descartável,
percorre o fluxo do chat (canal, mensagem, anexo, reação, menção, presença,
retenção) e confere as recusas (`ER_COLUMNACCESS_DENIED_ERROR` ao trocar o
autor ou a data de uma mensagem, ler `metadata`, trocar o tipo de canal;
`ER_COLUMNACCESS_DENIED_ERROR` também ao ler o tipo de uma menção;
`ER_TABLEACCESS_DENIED_ERROR` ao apagar canal, alterar ou apagar menção ou
repontar anexo).

**Contas de administrador fora do alcance do Node** (pdf2-04). Senha, troca
obrigatória, vínculo pelo Moodle, nome e e-mail não são gravados direto em
`users`: o `mariadb/webapp-visoes.sql` cria a visão `unificar_webapp_contas`
(`SQL SECURITY DEFINER`, só as contas com `is_admin = 0`, `WITH CASCADED
CHECK OPTION`), aplicada pelo `provisionar.sh` **antes** dos GRANT, com o
usuário que provisiona como definidor; o Node só tem UPDATE nessas colunas
pela visão. Um Node invadido não troca a senha (nem o e-mail, nem o vínculo)
do administrador para entrar na Administração do PHP. O `webapp.env` liga o
uso da visão (`DB_CONTAS_PELA_VISAO=1`); com ela, a senha de administrador é
trocada **no PHP** (Meu perfil > Segurança) — o app novo responde que é lá.
Nenhuma tabela do PHP muda (a visão é um objeto novo). Resíduo, para a
migração do login: a mesma troca numa conta comum continua possível a quem
tiver o SQL do Node (`webapp/docs/piloto-intranet.md`, §11).

### Redis

Só `127.0.0.1`/`::1`, `protected-mode`, **com senha** (no PHP legado da mesma
máquina, um furo que alcançasse o Redis sem senha poderia forjar sessão do
app novo), `maxmemory 256mb` com `noeviction` (sessão não some calada) e
`enable-protected-configs/debug/module no` explícitos.

### Chromium do PDF

O motor decidido na especificação (`webapp/docs/piloto-intranet.md`, §5): o
headless shell dentro do processo da API, com as proteções de lá (JavaScript
da página desligado, quatro camadas contra rede, fila, tempos e tamanhos) e
**sandbox sempre ligado** (a API recusa `PDF_SEM_SANDBOX` em produção). No
Ubuntu 24.04, `kernel.apparmor_restrict_unprivileged_userns=1` impede o
sandbox de um programa sem perfil: o `apparmor/unificar-chromium` é o mesmo
desenho que o Ubuntu usa para o Chrome (`flags=(unconfined)` + `userns`), só
para o executável em `/opt/unificar/pw-browsers`, que só o root grava. O
sysctl fica como está.

Fontes do PDF: além das de métrica igual às do Windows (Liberation,
Carlito, Caladea, DejaVu), o `provisionar.sh` instala `fonts-noto-color-emoji`
e `fonts-wqy-zenhei`: sem elas, emoji e ideogramas saíam como quadradinhos
no PDF do servidor (pdf2-06). Tetos do PDF no `webapp.env`: além de
páginas, tamanho e megapixels, `PDF_ELEMENTOS_MAX` (25 000 elementos; o
custo de memória do Chromium é por elemento, pdf2-01) e `PDF_POR_PESSOA`
(uma pessoa nunca ocupa sozinha todas as vagas de geração, seg-09), e os
três tetos de bytes da correção 2 dos Documentos (§18 de
`webapp/docs/porte-documentos.md`): `PDF_PAPEL_MAX_MB` (12, o papel inteiro
com as imagens embutidas), `PDF_MONTAGEM_MAX_MB` (12, a soma em montagem; era
16 até a verificação independente, §21) e `PDF_ENTREGA_MAX_MB` (64, os PDFs
prontos à espera de cliente lento) — os dois primeiros contam o papel MEDIDO
antes de montar, com as variáveis e as imagens do layout. O papel da tela tem
os seus: `PAPEL_MAX_MB` (32) e `PAPEL_MONTAGEM_MAX_MB` (64) — o
comentário do `OOMScoreAdjust` da unit diz por que subi-los tira a premissa
de quem o OOM escolhe. A
conferência de saúde do gerador tem vaga própria e não espera na fila dos
usuários; se duas conferências se cruzarem (`pdf_ocupado`), o `publicar.sh`
e o `smoke-test.sh` tentam de novo em vez de voltar a versão (pdf2-05).

Aparência no `webapp.env` (`webapp/docs/porte-aparencia.md`, §3.5, §16):
`UPLOADS_URL` (vazio = `<LEGACY_URL>/uploads`, o de hoje; no `webapp.env` da
virada, `UPLOADS_URL=/uploads`, e a CSP de imagens deixa de listar o endereço
do PHP — padrão a confirmar pelo dono), `RATE_LIMIT_ESTATICO_PER_MIN` (3000,
teto por IP das folhas da marca, do manifesto e do CSS livre, pedidos de toda
página sem login) e `MARCA_CACHE_MS` (2000, quanto tempo a marca fica guardada
na memória; a gravação pela tela renova na hora). O Nginx serve as imagens da
marca de `uploads/branding` direto do disco: a API grava logo, favicon e fundo
com 0644 e a pasta precisa ficar atravessável (o+rx) quando ela passar a ser
gravável pelo Node (etapa 11).

Tetos dos Documentos no `webapp.env`: `DOCUMENTOS_ENVIOS_POR_PESSOA` (2),
`DOCUMENTOS_ENVIOS_MAX` (6) e `DOCUMENTOS_DOWNLOADS_POR_PESSOA` (4) — envios
e downloads ao mesmo tempo (X14 de `webapp/docs/porte-documentos.md`) — e
`DOCUMENTOS_CSV_POR_PESSOA` (1), `DOCUMENTOS_CSV_SIMULTANEOS` (2),
`DOCUMENTOS_CSV_FILA` (6) e `DOCUMENTOS_CSV_ESPERA_MS` (10000) — exportações
CSV ao mesmo tempo (achado carga-01, §17 da especificação). O
`unificar-permissoes` não mexe nos temporários que o Node ainda escreve em
`uploads/documentos` (`.envio-*.part`, `.saude-*.part`) e apaga os
abandonados há mais de 2 h (achado carga2-03). Um
`webapp.env` gerado antes dos Documentos não precisa deles: sem a linha, a
API usa os mesmos valores (o arquivo nunca é reescrito; acrescente à mão só
para mudar). O tamanho (50 MB por arquivo, 55 MB por envio) é o do PHP e não
é configurável. As medições de §15.5 da especificação (envio de 50 MB, 5
simultâneos, lista com 5 000, CSV simultâneo: a API entre 160 e 330 MB)
foram no contêiner; repetir no VPS com `apps/api/scripts/medir-documentos.mjs`
(README do `webapp/`, "Medição de Documentos") e conferir contra o
`WEBAPP_MEMORIA_MAX` antes de abrir para todos. O script cria contas
administradoras e milhares de documentos: só num banco de teste (sem
`--aplicar` ele só mostra o plano; com `--aplicar` recusa banco cujo nome não
tem marca de teste, a não ser com `--confirmar-banco <nome>`), nunca no banco
da produção em uso. Ele mede uma API ligada ao **mesmo** banco do `DB_NAME`
(confere antes de medir e para se não for): no VPS, uma segunda instância da
API na caixa da unit (`systemd-run` com o `MemoryMax` dela e uma cópia do
`webapp.env` apontando para o banco de teste, numa porta do loopback) — o
passo a passo está no README do `webapp/`. A API da unit, ligada à produção,
não serve para isso.

### Nginx (`unificar-app.conf`)

O bloco da §8 da arquitetura, incluído no servidor HTTPS só com o app
ligado, com os acertos que o ensaio pediu:

- `location ^~ /app/` → `127.0.0.1:3000`, `X-Forwarded-For $remote_addr`
  (nunca o do cliente), `X-Forwarded-Host/Real-IP/Forwarded` do cliente
  apagados; corpo até 72 MB (o maior que a API aceita: salvar documento);
  resposta grande sem arquivo temporário do Nginx; arquivo oculto sob
  `/app/` negado (o Node responderia o shell a qualquer caminho);
- **nenhuma CSP** nem cabeçalho de segurança do Nginx por cima dos do Node —
  exceto o **HSTS**, cujo dono é o Nginx no domínio inteiro (o do Node é
  escondido): os degraus da seção 9 valem para `/app/` também;
- Node fora do ar: 503 curto, em português, sem cache (em vez da página do
  Nginx);
- **canal sem rastro** em `location ^~ /app/api/sem-rastro` — **sem a barra
  final** (o Fastify atende `/app/api/sem-rastro` sem barra no mesmo
  contexto) —, `access_log off`, `error_log /dev/null` (um 502 ou 413
  gravaria IP e caminho) e os cabeçalhos que identificam quem pede
  (`X-Forwarded-For`, cookie, `User-Agent`, `Referer`...) **apagados aqui**:
  só omitir o `proxy_set_header` faria o Nginx repassar os do cliente.
- **Documentos** (`location /app/api/documentos/`, prefixo comum dentro do
  `/app/`, para as negações de oculto e de `.map` continuarem valendo):
  corpo de até **55 MB** só para gravar documento (`POST
/app/api/documentos/documentos` e `PUT .../documentos/<id>`, o
  multipart com o arquivo: o `post_max_size` do PHP e o teto do Node, X7) e
  **1 MB** para o resto da API dos Documentos (o `bodyLimit` padrão do
  Fastify) — mais apertado que os 72 MB do resto de `/app/` (Intranet), não
  mais frouxo. Acima de 55 MB, o Nginx responde o mesmo 413 em JSON que o
  Node daria (`{"erro":"grande","mensagem":"O envio passa do limite de 55
MB."}`), e a tela mostra a mensagem. O `pnpm test`
  (`implantacao.test.ts`) enumera as rotas da API e falha se uma rota de
  envio nova ficar fora da regra, se outra rota do módulo aceitar mais de
  1 MB ou se o texto do 413 mudar de um lado só. O pedido continua passando
  pelo buffer do Nginx (como o do PHP pelo FastCGI): um envio lento não
  segura vaga de envio no Node.
- **Importação CSV dos indicadores** (Documentos, parte 2:
  `location ~ ^/app/api/documentos/indicadores/<id>/importacao$`, dentro
  do bloco dos Documentos): o multipart com o CSV vai até **2112 KB** — os
  2 MB do arquivo (`DOCUMENTOS_IMPORTACAO_MAX_BYTES`) mais os 64 KB de
  envelope que o Node também tolera. Só com o 1 MB do resto dos Documentos,
  um CSV entre 1 e 2 MB, que a API aceita, morria no Nginx com a página de
  erro dele (achado da etapa de deploy da parte 2). Acima do teto, o 413 em
  JSON que o Node daria (`{"erro":"grande","mensagem":"O arquivo passa do
limite de 2 MB."}`). O Nginx espera a resposta **90 s** (o resto, 60 s):
  ao bater no teto de tempo da importação (`DOCUMENTOS_IMPORTACAO_TEMPO_MS`,
  60 s) o Node para e responde quantas linhas gravou — um 504 antes disso
  esconderia da pessoa o que entrou. O `implantacao.test.ts` amarra o teto,
  a mensagem e o tempo ao código e ao modelo do `webapp.env`, e confere que
  a regra pega só a rota da importação. Mudou o teto no `webapp.env`? Mude
  aqui (e a mensagem) junto.
- **RH** (`location /app/api/rh/`, etapa 6a): **1 MB** para a API inteira
  do RH e **10 MB** (`TETO_PEDIDO_RH`, o teto do Node) só nas seis rotas
  multipart — cadastrar e editar funcionário (`POST
/app/api/rh/funcionarios`, `PUT .../funcionarios/<id>`) e os envios da
  ficha (`POST .../funcionarios/<id>/{documentos,atestados,treinamentos,advertencias}`).
  Acima de 10 MB, o mesmo 413 em JSON do Node (`{"erro":"grande",...
(10 MB)...}`). O reenvio em massa dos acessos (`/app/api/rh/config/acessos/reenvio`,
  até 800 funcionários dentro do pedido, DR9) tem `proxy_read_timeout 300s`,
  o único do arquivo. O `implantacao.test.ts` enumera as rotas do RH e falha
  se uma rota multipart ficar fora da regra, se outra aceitar mais de 1 MB ou
  se o texto do 413 mudar de um lado só.
- **RH, parte (c)** (etapa 6c; seção "RH parte (c) no servidor" abaixo):
  **14 MB** para gravar comunicado (capa e anexos, `TETO_PEDIDO_COMUNICADO`),
  `/app/api/publico/rh/` com **1 MB** e **10 MB** só na candidatura (o
  currículo), a abertura de denúncia no sem rastro com **6 MB**
  (`TETO_PEDIDO_ABERTURA`), cada um com o 413 em JSON que o Node daria; o
  bilhete (`/app/api/rh/denuncias/bilhete`) e as telas do canal
  (`/app/canal/`) sem access log e com `error_log /dev/null`.
- `/app/api/healthz/documentos` (a conferência da pasta, abaixo) dá 404 pelo
  domínio, como a do PDF.
- **Chat** (`location /app/api/chat/`, etapa 10, o mesmo desenho dos
  Documentos): **11 MB** só para o anexo (`POST
/app/api/chat/canais/<id>/mensagens/anexo`: o teto do arquivo, 10 MB, mais
  o multipart — o `PERFIL_CHAT.tetos.pedido` da API) e **1 MB** para o resto
  da API do chat, inclusive o envio de emoji (o teto da imagem já é 1 MB).
  Acima de 11 MB, o mesmo 413 em JSON que o Node daria
  (`{"erro":"grande","mensagem":"Envio maior que o limite do servidor. Reduza
o arquivo."}`). O `implantacao.test.ts` enumera as rotas do chat e falha se
  outra rota de envio aparecer fora da regra, se uma rota aceitar mais de
  1 MB ou se o texto do 413 mudar de um lado só. `/uploads/chat/attachments`
  continua negado (o `location ^~ /uploads/chat/` do `unificar.conf`): o
  anexo só sai pela rota autenticada (do PHP ou do app).
- **Manutenção** (`location /app/api/manutencao/` e
  `/app/api/publico/manutencao/`, prefixo comum, como os Documentos): **6
  MB** só nas rotas que recebem arquivo — a OS com foto (`POST /os`, `PUT
/os/<id>`), o chamado público pelo QR, a calibração com o certificado
  (`POST /calibracoes`, `POST /calibracoes/<id>`), a execução de limpeza
  com foto e assinatura (`POST /limpeza/execucoes`) e a inspeção com foto
  (`POST /inspecoes`) —, o mesmo teto do pedido no Node
  (`pedidoChamadoBytesMax`), com o mesmo 413 em JSON acima dele; **1 MB** no
  resto. Seção "Manutenção" abaixo.

### Manutenção (partes a e b)

O que o porte da Manutenção (`webapp/docs/porte-manutencao.md`) pede do VPS.
**Preparado, não ligado**: em produção o `/app` não é publicado antes da
virada (`WEBAPP_PUBLICAR=0`) e a rotina só roda com o executor `node`.

**Raiz privada dos arquivos (DM4 e DM105).** Fotos de OS, de limpeza e de
inspeção (podem mostrar paciente) e certificados de calibração (documento
regulatório, RDC 02/2010) novos vão para `<STORAGE_DIR>/uploads/manutencao/
<subpasta>`, com o mesmo token do PHP (`os_photos/<nome>`, `calibrations/
<nome>`, `cleaning/<nome>`, `inspections/<nome>`), e saem só com login e o
`.view` do recurso; os antigos continuam lidos da pasta pública até o dia
D. Do lado do VPS:

- `STORAGE_DIR=<raiz>/storage` no `webapp.env` (o `provisionar.sh` gera; num
  `webapp.env` antigo, que nunca é reescrito, ele lembra de acrescentar).
  Vazio: o Node não tem raiz privada e recusa esses arquivos (o registro é
  gravado sem eles, como o `uploadFile` do PHP que devolve nulo) — nunca os
  grava na pasta pública;
- a unit ganha `ReadWritePaths=-<STORAGE_DIR>/uploads/manutencao` (só essa
  pasta, nunca a `storage/` inteira);
- o `unificar-permissoes`, com o app ligado, dá a pasta e as quatro
  subpastas ao Node (0750/0640) e deixa `storage/` e `storage/uploads/` com
  o grupo do Node e 0710 (ele só atravessa). **Nenhum grupo dividido com o
  PHP** (plano da migração, §4.5): o PHP não lê nem grava ali (os arquivos
  dele seguem em `uploads/manutencao/`), o `www-data` continua sem entrar em
  `storage/`. A troca do grupo de `storage/` passa por 0700, e o script não
  regrava as duas pastas a cada passada (`ARVORE_FIXOS`): o Node nunca fica
  sem caminho no meio de um envio. Desligado o app, tudo volta ao PHP
  (0770/0660). Os temporários que o Node ainda escreve (`.envio-*.part`)
  ficam como estão; os abandonados há mais de 2 h são apagados;
- o `smoke-test.sh --app --raiz` confere dono, modos, a gravação do Node em
  cada subpasta, que ele não lista `storage/` e que o `www-data` não chega.

**Limites de corpo no Nginx**: 6 MB nas rotas com arquivo das duas partes e
1 MB no resto (seção do Nginx, acima). Até a implantação da parte (b), a
calibração, a limpeza e a inspeção caíam no 1 MB: um certificado de 2 MB
voltava o 413 do Nginx em HTML. O `implantacao.test.ts` deriva a lista das
rotas que leem arquivo no Node (o hook `conferirTamanho`) e reprova se uma
ficar fora da regra.

**Banco (por coluna).** As tabelas da parte (b) (`man_cleaning_schedules`,
`man_cleaning_executions`, `man_inspection_routes`,
`man_inspection_executions`) e as colunas da parte (b) de planos,
calibrações, peças, movimentações e técnicos estão em
`mariadb/webapp-privilegios.txt` com só o que a API lê e grava
(`porte-manutencao.md` §18.8). Ficam de fora, de propósito: UPDATE e DELETE
das execuções de limpeza e de inspeção (a das inspeções sai pela cascata da
rota, que não pede privilégio na tabela filha), a leitura do `executed_by`
da inspeção e do `user_id`/`created_at` dos técnicos, o UPDATE da unidade
(`hospital_id`) de qualquer registro. A rotina usa os mesmos GRANT: UPDATE de
`next_date`/`last_executed` do plano, INSERT da OS, INSERT da notificação e
da fila, DELETE das notificações lidas antigas do módulo, INSERT da
auditoria. Conferido pelo `usuario-do-banco.test.ts` (a parte b inteira e a
rotina com esse usuário; o banco recusa o que ficou de fora) e, no ensaio,
pela rotina rodando na caixa da unit com o usuário de produção.

**A rotina `manutencao-rotina`** (passos 0 a 5 e a auditoria `cron_run`):
seção "Tarefas agendadas", abaixo.

**Para a etapa 11 (dia da virada)**, anotado e não feito antes (o PHP de
produção ainda serve os arquivos públicos):

- o Nginx do modo "sem PHP" nega `/uploads/manutencao/os_photos/`,
  `/uploads/manutencao/calibrations/`, `/uploads/manutencao/cleaning/` e
  `/uploads/manutencao/inspections/` (os arquivos antigos continuam no disco
  e saem só pelo Node, com login; ou são copiados para a raiz privada por um
  script, a alternativa da DM4/DM105 para o dono);
- o modo "sem PHP" do `permissoes.sh` (plano §8.3) passa `storage/uploads`
  inteira ao Node e a unit passa a `uploads/` e `storage/uploads`;
- o `STORAGE_DIR` confere no `webapp.env` da produção (o lembrete do
  `provisionar.sh`);
- o índice `(user_id, module, type, created_at)` em `notifications`, por
  migração: com ele, a conferência de repetição dos avisos da rotina (que
  desde a revisão 1 da parte b procura o dia por faixa de datas, achado
  carga1-02) cai de ~14 ms para ~0,2 ms por aviso com 15 000 notificações
  por gestor (medida em "A rotina da Manutenção", abaixo).

### Tarefas agendadas do app novo

> **Etapa 1 da migração total (12/12/2026). Preparado, não ligado.** Até o
> dia da virada quem envia e-mail e limpa é o `cron.php`, no
> `unificar-cron.timer` (seção 12): o `settings` `cron.executor` fica `php`
> (ou ausente, que vale o mesmo), `TAREFAS_NODE=0` e os timers abaixo ficam
> instalados e **desligados**. Mesmo se alguém os ligar, as tarefas saem sem
> fazer nada enquanto o executor não for `node`.

Cada rotina do núcleo é um comando do mesmo build da API (plano §4.2):

```bash
sudo -u unificar-webapp /opt/unificar/node/atual/bin/node \
    /srv/unificar/webapp/atual/api/dist/tarefas.js --listar      # nome e agenda
# chat-retencao  *-*-* 03:40        a retenção do chat (prazo de cada canal; anexos e texto das excluídas)
# documentos-vencimentos  *-*-* *:05:00  avisos de vencimento de Documentos (notificações e fila)
# fila-email   *:0/5            a fila de e-mail (até TAREFAS_FILA_LIMITE por rodada)
# limpeza      *-*-* 04:20      os prazos da Administração > Limpeza, depois do backup
# manutencao-rotina  *-*-* *:05:00  a rotina da Manutenção
# rh-rotina    *-*-* *:05:00    a rotina do RH (parte a: a limpeza do cleanup.php)
```

Saída: **0** ok ou nada a fazer (executor `php`, trava ocupada); **1** erro;
**2** configuração inválida; **3** recusada (a limpeza sem o comprovante do
backup do dia). A `rh-rotina` sai com 1 e `erro=LimpezaRh
codigo=PASTA_SEM_ACESSO` (uma pasta de órfãos que existe e não se lê) ou
`codigo=ORFAOS_NAO_APAGADOS` (um órfão que não saiu: disco somente leitura
sem o `rh.conf`, ou dono errado) — depois de tratar as linhas do banco; o
`cleanup.php` do PHP calava as duas. Também sai com **1**, situação `falha`
no registro (o `smoke-test.sh --tarefas` mostra `FALHOU`), quando um passo
parou por erro do banco ou a varredura de órfãos ficou suspensa (a contagem
leva `comErro`, só com nomes fixos de passo; revisão 1 da etapa 6a,
carga1-04 — antes saía com 0 e "ok"). Diferente de 0, a unit fica em `failed` (`systemctl
--failed`) e o `OnFailure=` avisa. O journal só tem ids e contagens (nada de
destinatário, assunto, nome ou corpo; nada do canal de denúncias).

| Arquivo (em `/etc/systemd/system`)                    | O quê                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unificar-tarefa@.service`                            | unit modelo: `oneshot`, usuário do Node, `ExecStart=node dist/tarefas.js %i`, `TimeoutStartSec=55min`, `TimeoutStopSec=4min` (a mensagem em voo termina depois do SIGTERM), `MemoryMax=512M`, `Nice=10`, `LimitCORE=0`                                                    |
| `unificar-tarefa@fila-email.timer`                    | a cada 5 min (+ até 30 s), `Persistent=true`                                                                                                                                                                                                                              |
| `unificar-tarefa@limpeza.timer`                       | 04:20 (+ até 5 min), `Persistent=true` — o backup sai às 02:40 (+ até 15 min)                                                                                                                                                                                             |
| `unificar-tarefa@manutencao-rotina.timer`             | de hora em hora aos :05 (+ até 60 s), `Persistent=true` — a rotina da Manutenção: passos 0 a 4 da parte (b) (aviso de atraso, preventivas, calibrações, estoque, notificações lidas antigas) e o 5 da parte (a) (códigos em lote), na ordem do PHP; abaixo                |
| `unificar-tarefa@documentos-vencimentos.timer`        | de hora em hora aos 5 min (+ até 60 s), `Persistent=true` — só grava notificações e põe e-mails na fila: a mesma unit modelo, **sem complemento** (o `dist/tarefas.js` só abre o banco, pelo socket; nada de Redis, SMTP ou HTTP — quem fala com o SMTP é a `fila-email`) |
| `unificar-tarefa@chat-retencao.timer`                 | 03:40 (+ até 5 min), `Persistent=true`: depois do backup, antes da limpeza                                                                                                                                                                                                |
| `unificar-tarefa@rh-rotina.timer`                     | de hora em hora aos :05 (+ até 60 s), `Persistent=true` — a rotina do RH (parte a: o `cleanup.php` — notificações lidas, marcas de vencimento renovado, envios do formulário público, arquivos órfãos)                                                                    |
| `unificar-tarefa@fila-email.service.d/smtp.conf`      | a rede do SMTP (abaixo)                                                                                                                                                                                                                                                   |
| `unificar-tarefa@limpeza.service.d/limpeza.conf`      | `After=unificar-backup.service` e as pastas que a limpeza pode apagar                                                                                                                                                                                                     |
| `unificar-tarefa@chat-retencao.service.d/anexos.conf` | `After=unificar-backup.service` e `ReadWritePaths=-<UPLOADS_DIR>/chat/attachments` — só a pasta dos anexos (abaixo)                                                                                                                                                       |
| `unificar-tarefa@rh-rotina.service.d/rh.conf`         | `After=unificar-backup.service` e as três pastas de órfãos (`documents`, `certificates`, `resumes`) nas duas raízes do RH, com `-` — nunca `complaints/` nem as públicas                                                                                                  |
| `unificar-tarefa-falhou@.service`                     | o `OnFailure=`: `unificar-tarefa-falhou <nome>` chama `MONITOR_TAREFAS_URL/fail` (sem o nome da tarefa, sem trecho de log)                                                                                                                                                |

**A caixa** é a da unit da API (`ProtectSystem=strict`, `ProtectHome`,
`PrivateTmp`, `PrivateDevices`, `NoNewPrivileges`, nenhuma capability,
`ProtectKernel*`, `ProtectProc=invisible`…), mais fechada onde o Chromium
não está: `RestrictNamespaces=yes` (a API precisa de `user pid net`) e
famílias de endereço sem `AF_NETLINK`. **Nenhuma `ReadWritePaths`** na unit
modelo: a fila só fala com o banco e com o SMTP. A retenção do chat ganha
**só** `uploads/chat/attachments` (do `UPLOADS_DIR` do `webapp.env`; nem os
emojis nem os avatares). A limpeza só ganha as pastas de
`LIMPEZA_LOGS_DIRS` e o `<BACKUP_DIR>/tmp` quando o `webapp.env` os define
(no modo sem PHP; até lá ficam vazios e esses dois alvos são pulados).
A `rh-rotina` só ganha as três pastas de órfãos do RH (`rh.conf`, do
`STORAGE_DIR` e do `UPLOADS_DIR`); até o modo sem PHP elas são do PHP e a
rotina sai com 1 sem apagar arquivo (as linhas do banco ela trata).
`systemd-analyze security`: **2.7 OK** (a da API, 3.2).

**Rede**: `IPAddressDeny=any` + `IPAddressAllow=localhost` em todas;
a `fila-email` ganha só os endereços do servidor SMTP, resolvidos **no
provisionamento** (`IPAddressAllow` não aceita nome): o `mail.host` da
Administração > E-mail ou, com `MAIL_LOCK=1`, o `MAIL_HOST` do `webapp.env`.
O nome continua sendo resolvido na hora do envio pelo resolvedor local do
Ubuntu (`127.0.0.53`, dentro de `localhost`); um `resolv.conf` apontando
direto para um DNS de fora seria bloqueado (a fila fica "retida", código
`DNS`). Trocou o servidor na tela, ou o provedor trocou de endereço: `sudo
provisionar.sh --somente webapp` de novo, **logo** — com o endereço
bloqueado cada tentativa falha na hora, por conexão, e gasta uma; entre uma
tentativa que falhou e a próxima a fila espera 60 min (decisão do dono de
23/12/2026, XN31 em `webapp/docs/porte-nucleo.md` §21), então a 3ª — e a
falha definitiva — vem cerca de 2 h depois da 1ª (no pior caso, com a
conexão recusada assim, ~2 h 20 min depois de a mensagem entrar na fila; com
o servidor calado, mais: ver "Servidor calado" abaixo); a mensagem nova
continua saindo na primeira rodada. Depois disso não se perde, mas só volta à fila pelo "reenfileirar
falhas" da etapa 3. Para um provedor com endereços que
mudam, `TAREFAS_SMTP_REDE` no `unificar.env` fixa as redes dele;
`qualquer` tira o filtro de endereço (último recurso; anote o motivo).

**Mensagens esperando a próxima tentativa** (XN31; achado ver1-carga-02):
numa queda do servidor de e-mail, as rodadas seguintes à falha devolvem
`0 enviado(s), 0 falha(s), 0 reagendado(s)` — as mensagens não se perderam,
esperam os 60 min. O journal de cada rodada diz quantas (`esperando=N` na
linha `tarefa=fila-email ...`) e, com alguma, a linha `fila-email: N
esperando a próxima tentativa (60 min entre as tentativas); a primeira volta
à fila em DD/MM/AAAA HH:MM (horário do banco) e sai na rodada seguinte`. O
`--simular` e a estatística da fila (a tela da etapa 3) dão os mesmos dois
números; o `--simular` só imprime, sem gravar o registro da tarefa que o
`smoke-test --tarefas` lê (uma fila retida continua reprovada; achado
ver2-carga-02). Sem o journal, a mesma conta direto no banco, só com contagem
e hora, sem gravar nada (a regra de `condicaoEsperando` em
`webapp/apps/api/src/nucleo/email/fila.ts`):

```bash
sudo mariadb <DB_NOME> -e "SET time_zone = '-03:00';
  SELECT COUNT(*) AS esperando, MIN(reserved_at) + INTERVAL 60 MINUTE AS primeira_volta
    FROM mail_queue
   WHERE status = 'pending' AND attempts BETWEEN 1 AND 2
     AND reserved_at >= NOW() - INTERVAL 60 MINUTE
     AND (reserved_by IS NULL OR reserved_at < NOW() - INTERVAL 10 MINUTE)"
```

`primeira_volta` é quando a primeira volta ao lote; a tarefa a tenta na
rodada seguinte (até 6 min depois, se não houver uma rodada longa no meio:
ver abaixo). Quem precisa mandar antes usa o "Processar agora" da tela
(etapa 3), se o dono decidir que ele ignora a espera
(`webapp/docs/porte-nucleo.md` §21.5).

**Servidor calado** (achado ver2-carga-01): os prazos acima valem com o
servidor recusando a conexão ou respondendo logo. Se ele aceita a conexão e
não responde, cada mensagem gasta o `mail.timeout` inteiro (até 3 ×
`mail.timeout` se ele responder devagar a cada comando) e a rodada leva até
N × esse tempo: com 300 pendentes e o padrão de 15 s, 75 min, mais que o
`TimeoutStartSec=55min` da unit. O SIGTERM solta o resto do lote para a
rodada seguinte (ver "Parar no meio"), e o timer não começa outra rodada
enquanto essa dura (a unit é `oneshot`). Então a 1ª tentativa das últimas
mensagens do lote pode passar de 1 h, e a 2ª e a 3ª atrasam junto. Sinal no
journal: `duracao_ms` perto de 55 min e `codigo=TEMPO_ESGOTADO` em cada
falha. O que fazer é o mesmo de uma queda: conferir o servidor e a rede.

**Parar no meio** (achado carga2-05): no fim do `TimeoutStartSec`, num
`systemctl stop` ou no desligamento, o systemd manda SIGTERM; a tarefa
termina a mensagem que está no meio da conversa com o servidor, não começa
outra, devolve as reservadas e sai com 0 (motivo `interrompida` no
registro); a limpeza para entre um lote e outro. O `TimeoutStopSec=4min`
cobre o orçamento da conversa (3 × `mail.timeout`, no máximo 3 min). Um
SIGKILL (o fim desse prazo, o OOM do `MemoryMax`) no meio da conversa pode
deixar "pendente" uma mensagem que o servidor já aceitou: ela gastou a
tentativa ao ser pega e sai de novo 60 min depois (a espera entre as
tentativas, XN31) — a entrega é "pelo menos uma vez", não "exatamente uma";
na 3ª queda com ela em voo, vira falha
com o código `INTERROMPIDO` (nunca um laço de reenvio) na rodada seguinte do
Node.

**Três trancas contra a dupla execução** (plano §8.5): o systemd não
sobrepõe a mesma unit `oneshot`; cada comando pega
`GET_LOCK('unificar:tarefa:<nome>:<7 primeiros do md5 do banco>')` no
MariaDB (o nome leva o banco: a trava vale para o servidor inteiro, e duas
instalações no mesmo MariaDB não se bloqueiam; carga1-06); e só roda com
`cron.executor = node`. Do lado do PHP,
sem mudar código, a tranca do dia da virada é o **`ACCOUNT LOCK`** do
usuário do banco do PHP: o `cron.php` não conecta mais, nem por engano, nem
pela hospedagem antiga.

**Backup antes da limpeza** (o `cron.php` fazia os dois num processo, nessa
ordem): o horário; o `After=unificar-backup.service` (se o backup ainda
estiver rodando, a limpeza espera — sem `Requires=`, que dispararia um
backup novo); e o **comprovante** que o `backup.sh` grava ao terminar bem
(seção 13). Sem o comprovante do dia (fuso de São Paulo) a limpeza só
simula, registra `recusada` e sai com 3. `LIMPEZA_EXIGE_BACKUP=0` é recusado
em produção.

**Retenção do chat** (`chat-retencao`; plano §10, item 20;
`webapp/docs/porte-chat.md` §3.6 e §14). Uma vez por dia apaga as mensagens
que passaram do `retention_days` de cada canal (com respostas, reações,
menções e anexos — linha e arquivo) e, das mensagens já excluídas, o texto e
os anexos. **Antes de tocar no banco** confere que pode apagar na pasta dos
anexos: sem `UPLOADS_DIR` (`erro=RetencaoChat codigo=SEM_PASTA`) ou sem
gravação (`codigo=PASTA_SEM_GRAVACAO`, com o errno numa linha antes:
`EACCES` = dono da pasta errado, `EROFS` = sem o `ReadWritePaths` do
complemento) sai com 1 sem apagar nenhuma linha; um arquivo que não sai
depois da transação também dá 1 (`ANEXOS_NAO_APAGADOS`, com as contagens).
Nunca apaga a linha deixando o arquivo no disco. Registro e journal só com
contagens (`canais`, `respostas`, `raizes`, `anexos`, `arquivosApagados`,
`excluidasLimpas`): nada do texto, do nome do arquivo ou do canal.

> **Até o modo "sem PHP" do `permissoes.sh` (etapa 11, plano §8.3)** a pasta
> `uploads/chat/attachments` é do usuário do PHP (`unificar:unificar 0750`)
> e o Node não grava nela: ligar o timer antes disso só dá a saída 1 todo
> dia, sem apagar nada. O mesmo vale para enviar anexo ou emoji pelo
> `/app/chat`: a unit da API ainda não tem `uploads/chat/*` no
> `ReadWritePaths` (plano §6, item 15, "No D"). Quem atende o chat até lá é
> o PHP.

**A rotina da Manutenção** (`manutencao-rotina`; `webapp/docs/porte-manutencao.md`
MA218–MA225 e §18.15): numa rodada, na ordem do `cron/run.php` do PHP, o
passo 0 (o aviso "Manutenção Atrasada" de cada plano vencido, DM101), o 1
(cada plano vencido vira uma OS: reivindicação do plano e OS na mesma
transação), o 2 (avisos de calibração vencida ou a vencer em 30 dias), o 3
(peças no mínimo), o 4 (as notificações lidas antigas do módulo, só com a
limpeza ligada na Administração), o 5 (os códigos de 12 dígitos em lote) e a
auditoria `cron_run`, só com números. Os avisos têm a deduplicação do PHP
(usuário × tipo × título × link × dia) e um e-mail por aviso novo **pela
fila** (`mail_queue`; quem fala com o SMTP é a `fila-email`): a unit da
rotina não fala com nada fora da máquina, e sem o e-mail ligado nada entra
na fila. Duas rodadas ao mesmo tempo não dobram OS (o `GET_LOCK` e a
reivindicação), duas em seguida não dobram avisos nem e-mails. Nenhum
arquivo: a rotina não tem `ReadWritePaths`. O journal e o registro só têm
contagens (`atrasos`, `os`, `calibracoes`, `estoque`, `notificacoesApagadas`,
`codigos`, `restam`) e `comErro`, a lista dos passos que tiveram erro (nomes
fixos: `atrasos`, `preventivas`, `calibracao`, `estoque`, `notificacoes`,
`codigos`, `auditoria`; nunca a mensagem do erro). Um passo com erro, inclusive o de um
plano ou de um gestor só, não interrompe os seguintes: a rodada termina,
grava a auditoria `cron_run` com as contagens parciais e o registro com
situação `falha`, e o comando sai com **1** (a unit fica em `failed` e o
`OnFailure=` avisa; achado carga2-04 da revisão 2). O passo 4 apaga no máximo 500 000 lidas por rodada (o
teto da limpeza do núcleo); passando disso, a linha do passo diz quantas
restam para a próxima (achado carga1-04). Nenhum passo lê a lista inteira de
uma vez: planos, calibrações, peças e equipamentos vêm em páginas de 500 pela
chave, e a descrição do plano é lida dentro da transação que cria a OS
(achado seg1-03; 4 200 planos de 65 000 caracteres com
`--max-old-space-size=256`: 156 MB de pico, onde o código anterior esgotava
o heap). **Tempo e memória** (medidos no contêiner, com o
pior caso de recuperação de atraso: 5 000 planos vencidos, 2 000 calibrações
na janela de 30 dias, 1 000 peças no mínimo, 20 000 notificações lidas
antigas e 6 gestores com e-mail — 5 e o administrador): a primeira rodada
levou **1 320 s (22 min)** e no máximo **139 MB** de memória, com 5 000 OS,
77 502 avisos e 77 502 e-mails na fila (4 917 atrasos, 5 000 OS, 2 000
calibrações e 1 000 peças, cada um para os 6), as 20 000 lidas apagadas e
5 000 códigos; a rodada seguinte, sem nada novo, **318 s** e **138 MB** (só
a conferência de repetição dos 18 000 avisos de calibração e estoque, 17,6 ms
cada). Cabe no `TimeoutStartSec=55min` e no `MemoryMax=512M`
(`--max-old-space-size=256`) da unit modelo, que ficam como estão: na
operação normal (o PHP rodando até a virada, nenhum atraso acumulado) a
rodada tem poucos planos e dura segundos; num atraso ainda maior, a próxima
rodada continua de onde a anterior parou (cada plano é reivindicado com a OS
na mesma transação). A próxima rodada do timer (de hora em hora) não começa
enquanto uma dura (unit `oneshot`). O SIGTERM (fim do prazo,
`systemctl stop`) para a rodada entre um item e o seguinte (um plano com a
sua OS, uma calibração, uma peça, um lote de lidas), não começa os passos
seguintes nem o passo 5 (os códigos ficam para a próxima rodada; a linha
"parada pedida" no journal), grava a auditoria `cron_run` do que foi feito e
sai com 0, motivo `interrompida` no registro (achado carga1-03). Passado o
`TimeoutStopSec=4min`, o SIGKILL encerra no meio de um item: cada plano é
atômico, e o aviso de uma OS já criada pode ficar sem sair (o PHP aceitava o
mesmo). Observação para o dono e para a
etapa 11: a conferência de repetição dos avisos lê todas as notificações do
gestor (o índice de `notifications` é só `user_id, read_at`, como no PHP),
então o custo de cada aviso cresce com o histórico de notificações do gestor
(quadrático numa recuperação de atraso) e, enquanto durar uma situação
(calibrações vencidas, peças no mínimo), toda rodada de hora em hora paga a
conferência de novo. Até a revisão 1 a consulta procurava o dia com
`DATE(created_at) = CURDATE()`, que nenhum índice atende; agora procura por
faixa (`created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY`,
o mesmo resultado; achado carga1-02). Medido em estado estável (6 gestores
com 15 000 notificações cada nos últimos 90 dias, metade lidas, mediana de
200 conferências de um aviso que ainda não existe): **sem o índice, 14 ms**
com a faixa ou com o `DATE()` (o MariaDB lê as 15 000 do gestor pelo
`user_id, read_at`); com um índice `(user_id, module, type, created_at)`,
**3,0 ms com o `DATE()`** (o índice só serve pelo começo e a conferência lê
todas as do mesmo tipo) e **0,16 ms com a faixa** (lê 3 linhas). O índice
entra por migração no dia D (lista da etapa 11), sem mudar o resultado; com
ele, a segunda rodada da medida acima (18 000 conferências) cairia de
~318 s para poucos segundos (estimativa pela medida por conferência, não
medida com a rotina inteira).

**Registro**: cada execução grava `settings`
`tarefas.<nome>.ultima_execucao` (início, fim, duração, situação, motivo,
contagens; nada pessoal) pela visão `unificar_webapp_configuracoes`.

**`webapp.env`** (seção "Serviços do núcleo" do modelo): `APP_KEY` **tem de
ser igual à `app.key` do `config.php`** — a senha do SMTP gravada pela tela
é cifrada com ela; o `provisionar.sh` compara as duas pelo sha256, sem
mostrar. Dois casos à parte (achado fid1-04): `app.key` **ausente** do
`config.php` faz o PHP usar a chave de exemplo `sem-chave`, que o
`APP_KEY=sem-chave` reproduz (vazio também, mas a fila-email recusa
`APP_KEY` vazio em produção, com saída 3 e motivo `sem_app_key`); `app.key`
**presente e vazia** (ou `null`) faz o PHP cifrar com a chave vazia, que
nenhum `APP_KEY` reproduz — gere uma chave (`openssl rand -hex 32`), grave
a mesma nos dois e recadastre as senhas na tela. `MAIL_*` só valem para o que a tela não configurou, ou para tudo
com `MAIL_LOCK=1`. Mais `TAREFAS_FILA_LIMITE`, `DB_CONFIGURACOES_PELA_VISAO=1`,
`BACKUP_COMPROVANTE`, `LIMPEZA_EXIGE_BACKUP=1`. O `webapp.env` de uma
instalação anterior **não é reescrito**: o `provisionar.sh` lembra cada chave
que falta, para acrescentar à mão (`sudoedit`).

#### Quem roda as rotinas: `unificar-executor`

```bash
sudo unificar-executor                         # estado: executor, timers, PHP-FPM, usuário do PHP travado
sudo unificar-executor node --confirmar        # virada (§8.5 passos 1 e 4)
sudo unificar-executor travar-php --confirmar  # virada (§8.5 passo 3; com o PHP-FPM já parado)
sudo unificar-executor php --confirmar         # contingência R2 (§8.12), só até D+1
sudo unificar-executor destravar-php --confirmar   # contingência R2
```

O `estado` sai com 1 (e o `provisionar.sh` e o `smoke-test --tarefas`
mostram PERIGO) se as rotinas puderem rodar nos dois lados ou, com o
executor `node` e o systemd, em nenhum (nenhum timer de tarefa do Node
ligado — o certo só na janela da virada, entre o `node --confirmar` e a
primeira rodada à mão; carga1-05). O `cron.executor` é lido do mesmo jeito
no Node, no `unificar-executor`, no `provisionar.sh` e no smoke: sem nenhum
espaço ASCII (espaço, tab, quebra de linha) e em minúsculas — `executor_normalizado`
do `lib/comum.sh` e `Nucleo.executorNormalizado` (achado seg1-08: antes o
Node rodava com `node<tab>` e o deploy via `node\t`). Os outros só agem com
`--confirmar`:

- `node`: desliga o `unificar-cron.timer` e espera o `cron.php` em andamento
  terminar; confere o cron por URL desligado (`cron_secret` vazio); grava
  `cron.executor = node`. **Não** liga os timers do Node.
- `travar-php`: `ALTER USER '<DB_USUARIO>'@'localhost' ACCOUNT LOCK`. Recusa
  com o PHP-FPM ou o `unificar-cron` no ar (o site inteiro cairia): no
  runbook, vem junto com o `systemctl disable --now php8.4-fpm` (§8.11,
  passo 7). As conexões abertas não caem; o `estado` mostra se sobrou alguma.
- `php`: desliga os timers das tarefas, espera as que estiverem rodando,
  fecha como falha `INTERROMPIDO` as mensagens da fila pendentes com 3
  tentativas que uma queda do Node deixou reservadas (o PHP só pega as com
  menos de 3 e as deixaria pendentes para sempre; sem o systemd, só as
  reservadas há mais de 10 min; na saída, só a contagem; achado vc-carga-03)
  e grava `cron.executor = php`. As pendentes que esperam a próxima
  tentativa do Node (a marca no `reserved_at`, XN31) não precisam de nada: o
  PHP as lê como uma reserva vencida e as pega passados 10 min da falha.
  Desde 23/12/2026 não há retorno R1: o `php` só é usado na contingência R2,
  duas vezes. Antes da restauração do retrato da virada, para desligar os
  timers do Node: o que ele fecha e grava no banco de depois do D é desfeito
  pela restauração, que volta ao retrato (de antes de o Node rodar a fila).
  E logo depois da restauração, para gravar `cron.executor = php` no banco
  restaurado: não se conta com o valor do retrato, que traz `node` se o
  `node --confirmar` rodou antes dele (aí o `estado` sairia com 1 e um
  `provisionar.sh` com a etapa systemd desligaria o `unificar-cron.timer`).
- `destravar-php`: `ACCOUNT UNLOCK`, antes de religar o PHP-FPM e o timer.
  Na contingência R2 é obrigatório: a trava fica na conta do MariaDB, fora
  do banco restaurado.

**No dia da virada** (plano §8.11, nesta ordem):

```bash
sudo systemctl disable --now unificar-cron.timer # passo 2 (e esperar o unificar-cron.service ficar inativo)
# passo 3: o retrato (unificar-backup e o dump extra) ANTES de gravar node
sudo unificar-executor node --confirmar          # passo 5, sempre depois do retrato
sudo systemctl disable --now php8.4-fpm          # passo 7
sudo unificar-executor travar-php --confirmar    # passo 7
# passo 15: a primeira rodada de cada tarefa à mão, olhando o journal
sudo systemctl start unificar-tarefa@fila-email.service
journalctl -u unificar-tarefa@fila-email -n 20
sudo systemctl start unificar-tarefa@limpeza.service   # com o comprovante do dia
journalctl -u unificar-tarefa@limpeza -n 20
sudo systemctl start unificar-tarefa@documentos-vencimentos.service
journalctl -u unificar-tarefa@documentos-vencimentos -n 20   # só contagens
sudo systemctl start unificar-tarefa@chat-retencao.service   # depois do permissoes.sh sem PHP
journalctl -u unificar-tarefa@chat-retencao -n 20
# só então: TAREFAS_NODE=1 no unificar.env, e
sudo /srv/unificar/repo/deploy/vps/provisionar.sh --somente webapp   # liga os timers
sudo unificar-smoke-test --tarefas https://<DOMINIO>
```

No passo 6 do dia da virada, guardar também uma cópia 0600 do
`/etc/unificar/unificar.env` e do `/etc/unificar/publicar.conf` de antes da
virada (fora da cópia externa; o `backup.sh` não guarda o `unificar.env`),
ao lado da configuração do Nginx do PHP. A contingência R2 volta essas
cópias; elas são destruídas na limpeza de D+1.

**Contingência R2** (§8.12; só até a manhã de D+1, prazo confirmado pelo
dono em 23/12/2026; o retorno R1 saiu em 23/12/2026): o banco e os arquivos voltam ao retrato da virada (os
passos completos, com o tratamento do canal de denúncias e da fila, estão no
plano) e, do lado destes scripts: `unificar-executor php --confirmar`;
`systemctl disable --now unificar-webapp`; as cópias do `unificar.env` e do
`publicar.conf` de antes da virada (`TAREFAS_NODE=0`, modo com PHP); depois
de restaurar o banco, `unificar-executor php --confirmar` de novo; o
`provisionar.sh` no modo com PHP nas etapas nginx, systemd, sudoers e
scripts (a configuração do Nginx salva no dia da virada fica de reserva; a
etapa systemd religa o `unificar-cron.timer`, que se desliga de novo até o
fim); `unificar-executor destravar-php --confirmar`; `systemctl enable --now
php8.4-fpm`; se uma correção publicada depois da virada trocou o código,
`unificar-publicar --ref <commit da virada> --sem-migracao --sem-webapp
--sem-backup --sem-smoke` (só agora: antes, o backup e o reload do PHP-FPM
falhariam, e sem `--sem-webapp` o Node voltaria); por último,
`systemctl enable --now unificar-cron.timer`. O
`provisionar.sh` também nunca religa o `unificar-cron.timer` enquanto o
executor for `node` — nem quando não consegue ler o `cron.executor` (banco
fora do ar): aí o timer fica como está, com aviso (achado carga1-07).

> **O `cron.php` sai com 0 mesmo sem conseguir conectar** (escreve "ERRO" por
> rotina e segue; `webapp/docs/porte-nucleo.md` §6, PDN10). Com o `ACCOUNT
LOCK`, o `unificar-cron.service` ficaria verde sem ter feito nada: por isso
> o timer dele é desligado ANTES, e quem confere a trava é o `estado`, não o
> `systemctl --failed`. As tarefas do Node saem com 1 nesse caso.

`unificar-smoke-test --tarefas` (root) confere o executor único, a unit
modelo (sem `ReadWritePaths`), o complemento da retenção do chat só com
`uploads/chat/attachments` e um timer por tarefa válidos (`systemd-analyze
verify`), um timer para cada tarefa que o `dist/tarefas.js` publicado
declara (no mínimo `fila-email`, `limpeza`, `manutencao-rotina`,
`documentos-vencimentos` e `chat-retencao`) e, com o executor `node`, o
registro da última execução de cada tarefa sem falha **e recente**
(fila-email há até 15 min, manutencao-rotina e documentos-vencimentos, as
duas de hora em hora, há até 3 h, limpeza e chat-retencao, diárias, há até
26 h: um "ok" de dias
atrás não prova que o timer roda — carga1-05) e o comprovante do backup do
dia. Uma fila-email que parou numa falha de configuração (senha, servidor,
DNS: as mensagens ficam "retidas", sem gastar tentativa) registra a
situação `retida` e o smoke reprova com "RETIDA: a fila espera o conserto da
configuração do e-mail" (achado carga2-02; antes a rodada registrava "ok" e
tentava cada mensagem do lote no servidor recusado: agora para na primeira
e marca as outras do lote com o mesmo código). Sem a url-base (`sudo
unificar-smoke-test --tarefas`), só essa parte, sem falar com o site: é a
conferência a pôr no monitoramento (saída 1 = algo parado).

### Conta e Administração no servidor (etapa 3)

O que a etapa 3 da migração total (`webapp/docs/porte-administracao.md`,
"Estado na publicação") prepara no VPS, **sem ligar nada em produção**: o
executor das rotinas continua `php`, e as telas do app novo só aparecem para
quem já tem o `/app` publicado.

**Os comandos do operador** — instalados pelo `provisionar.sh --somente
webapp`, rodam como root e executam o `dist/` da versão publicada como o
usuário `unificar-cli` (sem shell, sem casa, sem privilégio: `setpriv
--no-new-privs`, ambiente limpo; as senhas do banco e do Redis vão só pelo
ambiente do processo, nunca pela linha de comando que o `ps` mostra). Nem o
root executa código do deploy, nem o Node recebe a senha das contas abaixo:

```bash
sudo unificar-migrar --status          # aplicadas [x] e pendentes [ ] (só leitura)
sudo unificar-migrar --aplicar         # aplica as pendentes (para no 1º erro; faça um backup antes)
sudo unificar-migrar --marcar-todas    # só numa instalação nova: marca sem aplicar
sudo unificar-contas listar-admins     # ids, ativo e 2FA dos administradores
sudo unificar-contas senha admin       # a senha é lida do terminal, duas vezes (nunca de argumento)
sudo unificar-contas 2fa-desligar <usuário>    # o administrador perdeu o celular
sudo unificar-contas 2fa-ligar <usuário>       # mostra a chave; confere um código
sudo unificar-contas promover|rebaixar|ativar|desativar <usuário>   # recusa o último admin ativo
sudo unificar-contas dados <usuário> --nome='...' --email='...' --telefone='...' --usuario='...'
```

A senha, o 2FA, os dados, o papel e a ativação de um **administrador** só
mudam por aqui (decisão do dono 7, DA2, padrão a confirmar pelo dono): a visão
de contas do Node continua sem enxergar administradores, então um Node
invadido não troca a senha de quem administra. As contas comuns são
completas no app (criar, editar, desativar, ficha de permissões, 2FA, senha).
Cada ação do `unificar-contas` audita com `user_id` nulo, IP vazio e
`"origem":"linha_de_comando"`; a saída só traz ids e contagens. As sessões da
conta caem quando a senha muda, ela é desativada ou rebaixada.

**As duas contas do MariaDB**, criadas pelo `provisionar.sh` (senha aleatória
uma vez, só num arquivo do root, 0600 — nunca no `webapp.env`):

| Conta                      | Arquivo                       | Pode                                                                                                                                                                     | Não pode                                                                                                                         |
| -------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `unificar_migracoes` (DDL) | `/etc/unificar/migracoes.env` | `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES` no banco do portal, 2 conexões                                                                        | `DROP` (uma migração que apague tabela falha e para: rode-a à mão, como root, depois de um backup), `GRANT`, `FILE`, outro banco |
| `unificar_contas`          | `/etc/unificar/contas.env`    | só `mariadb/contas-privilegios.txt`: ler id/papel/estado/nome/usuário/e-mail das contas, gravar as colunas de conta (com `is_admin`), acrescentar auditoria, ler a marca | ler o hash da senha ou o segredo do 2FA, criar ou apagar conta, ler a auditoria, qualquer outra tabela                           |

As duas são conferidas pelo `pnpm test` (`integracao/operador-do-banco.test.ts`:
cada subcomando roda com só esses GRANT e o resto é recusado) e pelo ensaio
(`ensaio-local.sh administracao`).

**Instalação nova** (sem portal anterior): `sudo ./provisionar.sh --instalar`
faz, depois da etapa `banco` e só num banco **vazio**, o que o `install.php`
do PHP fazia — `sql/schema.sql` e `sql/modules/*.sql`, todas as migrações
marcadas como aplicadas (nota `instalação`, o mesmo do `--marcar-todas`) — e
deixa a conta `admin` de exemplo **sem senha** (hash vazio, troca
obrigatória): ninguém entra com a senha conhecida do `schema.sql`. Depois do
primeiro `unificar-publicar`: `sudo unificar-contas senha admin`, `sudo
unificar-contas dados admin --nome='...' --email='...'` e `sudo
unificar-migrar --status` (todas `[x]`). Sem `config.php` do PHP, o
`webapp.env` nasce com um `APP_KEY` próprio. Num banco com tabelas, recusa
sem mudar nada. O instalador pela web (`install.php`) não existe no app novo.

**O que o Node lê do servidor** (sem nenhum caminho novo gravável):
`MIGRACOES_DIR` (a `sql/migrations` dentro da versão publicada — o
`unificar-publicar` a copia do mesmo commit), `BACKUP_ESTADO` (seção 13) e
`SMOKE_ESTADO` (padrão `/var/lib/unificar/smoke/ultimo.json`: o
`unificar-smoke-test --raiz`, como root, grava ali `{"fim","ok","falhas",
"conferencias"}`, e o checkup mostra "Exposição das pastas"). O checkup
também conta só as tabelas que o usuário do Node enxerga (o
`information_schema` esconde as outras) — por isso `schema_migrations` e
`user_groups` têm leitura na lista. Um `webapp.env` gerado antes da etapa 3
recebe, no `provisionar.sh --somente webapp`, o lembrete das três linhas a
acrescentar à mão.

**Rede da unit da API**: sem Moodle, a saída continua negada por padrão
(`IPAddressDeny=any`), e o `provisionar.sh` libera, além da máquina, os
endereços do servidor SMTP (os mesmos da tarefa `fila-email`) e do servidor
IMAP da caixa de recebimento (`mail.inbox.host` do settings): o teste de
entrega, o "Processar agora", o diagnóstico de portas e o teste de
recebimento rodam no processo da API. Trocou o servidor na tela? Rode
`sudo provisionar.sh --somente webapp` de novo. A consulta de CEP do RH
(DR1, `RH_CEP_URL`, padrão ViaCEP) também sai da API: o `provisionar.sh`
resolve o nome do `RH_CEP_URL` e libera os endereços; se o nome não resolver
no provisionamento, nada é liberado (a tela diz que a consulta falhou e o
endereço é digitado à mão). Para um serviço com endereços que mudam,
`RH_CEP_REDES` no `webapp.env` (CIDR, separadas por vírgula) fixa as redes.

**SMTP na própria máquina não serve ao Node**: o app novo nunca conecta em
loopback (`localhost`, `127.0.0.0/8`, `::1`; porte-administracao.md XA17, a
trava contra apontar o e-mail para dentro), nem pela fila nem pelas telas.
Um Postfix local que hoje entrega para o PHP deixa a fila do Node parada; o
`provisionar.sh` lembra quando o SMTP configurado é a própria máquina. Antes
de `TAREFAS_NODE=1`, aponte para o servidor da instituição; numa rede interna
(10/8, 172.16/12, 192.168/16, 100.64/10), declare-a em
`EMAIL_REDES_PERMITIDAS` do `webapp.env` (CIDR, separadas por vírgula).

**Privilégios novos do usuário do Node** (levantados pelo próprio MariaDB:
o SQL do e2e das telas de Conta e Administração repetido por um usuário-sonda
que começava com a lista anterior e ganhava só o que o banco recusava,
depois minimizado; conferidos pelo `usuario-do-banco.test.ts`):

| Tabela                                    | O Node pode (etapa 3)                                                                                                                                                                          | Fica de fora                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`                                   | INSERT também de `force_password_change` e `password_changed_at` (criar conta comum)                                                                                                           | `is_admin` e o 2FA no INSERT (o Node não cria administrador); UPDATE direto além de `last_login_at`                                                                                                          |
| visão `unificar_webapp_contas`            | UPDATE também de `username`, `phone`, `two_factor_secret`, `two_factor_enabled`, `active` (contas comuns: edição, perfil, 2FA, ativação)                                                       | administradores (a visão filtra `is_admin = 0`), `is_admin`                                                                                                                                                  |
| `user_groups`                             | ler, criar, renomear, apagar (as filiações e permissões do grupo vão pelo `ON DELETE CASCADE`)                                                                                                 | `created_at`                                                                                                                                                                                                 |
| `user_group_members`, `permission_grants` | INSERT e DELETE (trocar é apagar e inserir, como o PHP)                                                                                                                                        | UPDATE                                                                                                                                                                                                       |
| `modules`                                 | INSERT e UPDATE das colunas do módulo (o `INSERT ... ON DUPLICATE KEY UPDATE` pede UPDATE em todas as colunas do INSERT — regra do MariaDB —, por isso `slug`, `name` e `icon` também)         | DELETE                                                                                                                                                                                                       |
| visão `unificar_webapp_configuracoes`     | as chaves das telas de configurações e de e-mail (layout, caixa e, só com `MAIL_LOCK=0`, o SMTP) e DELETE dessas chaves ("Restaurar padrão", "Devolver ao arquivo", "Esquecer senha da caixa") | `security.%`, `cron.executor`, `brand.%`; com `MAIL_LOCK=1`, as chaves do SMTP (a visão nem as enxerga)                                                                                                      |
| `mail_tests`                              | o teste de entrega e o histórico da aba (com a conversa com o servidor, só do administrador)                                                                                                   | ler `user_id`                                                                                                                                                                                                |
| `password_resets`                         | conferir, marcar `used_at`, DELETE                                                                                                                                                             | gravar direto; reescrever token ou validade                                                                                                                                                                  |
| visão `unificar_webapp_redefinicoes`      | gravar o pedido (o resumo do token e a validade) de conta comum                                                                                                                                | pedido para administrador e validade além de 30 minutos do `created_at` (`CHECK OPTION`; carga_deploy2-02: no PHP, no ar até a virada, o `reset_save` aceitaria a linha e trocaria a senha do administrador) |
| `schema_migrations`                       | ler (tela de Atualizações e checkup)                                                                                                                                                           | qualquer gravação (é do `unificar-migrar`)                                                                                                                                                                   |

A linha das chaves do SMTP na visão (`-- só com MAIL_LOCK=0`) só é aplicada
quando o `MAIL_LOCK` do `webapp.env` é 0 (`webapp_visoes_sql`): com a trava,
um Node invadido não redireciona o SMTP nem pela visão.

**Diagnóstico.** "command denied" no journal do `unificar-webapp` numa tela
de Administração: confira se o `provisionar.sh --somente webapp` rodou depois
de publicar a versão (ele reaplica visões e GRANT). `unificar-migrar` ou
`unificar-contas` dizendo "não tem dist/…": publique uma versão da etapa 3.
"precisa ser do root com modo 600": `chown root:root` e `chmod 600` no
arquivo citado. "Nenhum backup registrado" na tela: `BACKUP_ESTADO` falta no
`webapp.env` ou o backup ainda não rodou depois da atualização.

### RH no servidor (etapa 6a)

O que a etapa 6a (RH parte a: funcionários, ficha, treinamentos e a
Administração › RH; `webapp/docs/porte-rh.md` §16) prepara no VPS, **sem
ligar nada em produção**: o executor continua `php` e o timer da
`rh-rotina` fica desligado como os outros (`TAREFAS_NODE=1` liga).

**Banco**: as tabelas `rh_*` desta parte entram em `webapp-privilegios.txt`
**por coluna** (levantadas do schema Drizzle e conferidas pelo
`usuario-do-banco.test.ts` com o usuário restrito percorrendo todas as rotas
do RH e a `rh-rotina`); as das partes b/c que a anonimização e a limpeza
tocam ficam `sql-opcional` (as da parte c passaram a `drizzle`, com o canal
de denúncias, na etapa 6c: seção seguinte); `users` e `permission_grants`
não precisaram de nada além do que a etapa 3 já dava.

**Arquivos**: o RH tem duas raízes, como o `Upload.php`:

- **privada** `<STORAGE_DIR>/uploads/rh/{documents,certificates,resumes,announcement_files,vaccines,complaints}`
  (`STORAGE_DIR` no `webapp.env`, `/srv/unificar/portal/storage`), criada
  pelo `permissoes.sh` (`RH_PRIVADAS`) como o resto de `storage/`: do usuário
  do PHP, 0770. O Nginx nega `/storage/` inteiro;
- **pública** `uploads/rh/{employees,photos,announcements,rewards}`
  (`RH_PUBLICAS`), servida como hoje (só imagens; o resto de `/uploads/rh/`,
  inclusive as pastas privadas antigas `documents/`, `certificates/`,
  `resumes/`, é negado pelo `unificar.conf`).

Sem grupo dividido com o PHP (plano §4.5): até o modo "sem PHP" do
`permissoes.sh` (etapa 11, plano §8.3), as duas raízes são do PHP e o Node
**não grava nelas**. No VPS de testes, com o `/app` publicado e o executor
`php`, o que o app novo faz com arquivo do RH falha de propósito: o envio de
documento, atestado, certificado ou anexo de advertência, e a foto, dão erro
(o temporário do envio já não pode ser criado: pode sair como erro 500 em
vez da mensagem amigável); o download de um arquivo privado dá 404. As
telas sem arquivo funcionam. A unit da API e o complemento da `rh-rotina`
já têm as `ReadWritePaths` (com `-`), para o dia em que as pastas passarem
ao Node.

**Rotina**: `rh-rotina` (tabela acima). Com as pastas do PHP, cada rodada
trata as linhas do banco e sai com 1 (`PASTA_SEM_ACESSO`) — ligar o executor
`node` do RH antes da etapa 11 enche o journal de falhas de hora em hora,
sem apagar arquivo. A mesma hora do `cron.php` do PHP, que chama o `cron`
do módulo a cada execução.

**Reenvio da senha padrão acima de 800 contas**: a tela recusa (o tempo do
bcrypt passaria dos 300 s do Nginx); o RH pede ao suporte, que roda no
servidor o comando do mesmo build da API (`webapp/docs/porte-rh.md` DR20, o
porte de `scripts/senhas-reenviar.php`, que a etapa 11 arquiva). Combine com
o RH como avisar as pessoas e faça o backup antes de `--aplicar`:

```bash
# o webapp.env é do root (0600): o systemd o lê e roda o Node como o usuário da API
sudo systemd-run --quiet --pipe --wait --collect \
    -p User=unificar-webapp -p EnvironmentFile=/etc/unificar/webapp.env \
    -p WorkingDirectory=/srv/unificar/webapp/atual/api \
    /opt/unificar/node/atual/bin/node dist/rh-senhas-reenviar.js [--todos]   # prévia (nada é gravado)
# a mesma linha com --aplicar no fim: grava numa transação, audita e derruba as sessões
```

A regra é a da tela (mesma trava: tela e comando não rodam juntos); a saída
e a auditoria (`employee_access.reset` por conta e `reset_bulk`, origem
`script`, sem usuário) só têm ids e contagens. Códigos: 0 ok, 1 falhou ou
recusado (nada gravado), 2 opção desconhecida.

**Nginx**: os limites da API do RH (acima). O bloco do PHP já nega a pasta
privada antiga; a etapa 11 ("Nginx sem PHP") tem de manter essas negações
(`/uploads/rh/` fora das imagens públicas e `/storage/`).

**Pendente para a etapa 11**: passar as duas raízes do RH ao Node no modo
"sem PHP" do `permissoes.sh`; tirar a varredura da raiz pública legada
quando ela estiver vazia; manter as negações do Nginx.

### RH parte (c) no servidor (etapa 6c)

O que a etapa 6c (RH parte c: canal de denúncias, comunicados, pesquisas,
recrutamento com as páginas públicas, banco de talentos, onboarding e
aniversariantes; `webapp/docs/porte-rh-parte-c.md` §16) prepara no VPS,
**sem ligar nada em produção**: o executor continua `php`, o timer da
`rh-rotina` fica desligado como os outros (`TAREFAS_NODE=1` liga) e o `/app`
só existe onde a seção 20 foi seguida.

**Banco**: as 16 tabelas da parte (c) entram no objeto `schema` do Drizzle e
em `webapp-privilegios.txt` **por coluna**, com origem `drizzle` (antes
`sql-opcional`): a falta de uma delas no banco agora para o
`webapp_sql_privilegios`, como as outras do app. O canal de denúncias:

- `rh_complaints`: SELECT das colunas que as telas e a apuração leem,
  INSERT só das colunas da abertura e UPDATE só de `status`,
  `internal_notes`, `response`, `handled_by`, `responded_at` e `closed_at`;
  **sem DELETE** (RHC84: denúncia não se apaga pela tela) e sem reescrever
  protocolo, chave, relato, anexo ou data;
- `rh_complaint_messages`: SELECT e INSERT; **sem UPDATE nem DELETE**.

Nenhum INSERT do canal tem coluna de IP, navegador ou usuário do
denunciante (não existem: anonimato estrutural, seção 15); o
`rh_public_submissions` grava `ip_address` (o teto por IP da candidatura
pública, apagado pela `rh-rotina` depois de 30 dias). O
`usuario-do-banco.test.ts` percorre a parte (c) inteira — comunicados com
capa e anexo, pesquisas anônima e identificada, vaga, candidaturas públicas,
banco de talentos, onboarding, aniversariantes, o canal (bilhete, abertura
com anexo, consulta, resposta, comissão, apuração e mensagens), a
anonimização de um desligado e a `rh-rotina` — com um usuário de banco que
só tem as linhas do arquivo, e confere que apagar denúncia, reescrever
relato, chave ou mensagem e apagar resposta de pesquisa são recusados.

**Nginx** (`unificar-app.conf`, blocos "parte (c)"):

- canal sem rastro: a abertura (`/app/api/sem-rastro/rh/denuncias`) até
  6 MB, com o 413 em JSON da tela (`@unificar_canal_grande`, também sem
  log); a consulta e a resposta mandam ao Node o endereço da conexão num
  cabeçalho só do canal (`X-Unificar-Canal-Origem`, para o teto de falhas da
  chave, que o Node guarda só como HMAC com sal de 15 minutos) e apagam os
  demais cabeçalhos que identificam quem pede;
- o bilhete (`/app/api/rh/denuncias/bilhete`, autenticado, emitido pela tela
  do RH) e as telas `/app/canal/denuncia` e `/app/canal/acompanhar` (o shell
  do app por uma rota do Node com `logLevel: silent`, sem cookie, Referer,
  navegador nem endereço; só GET/HEAD): sem access log e com `error_log
/dev/null`, como o sem rastro;
- comunicados (`/app/api/rh/comunicados[/<id>]`) até 14 MB; o resto do RH
  continua em 1 MB;
- recrutamento público (`/app/api/publico/rh/`): 1 MB, e 10 MB só na
  candidatura; o teto por IP (`RH_CANDIDATURAS_POR_HORA`, 3 por hora) usa o
  `X-Forwarded-For $remote_addr` herdado do `/app/` — um X-Forwarded-For
  forjado pelo cliente não muda nada (o ensaio confere);
- nenhuma CSP do Nginx e nenhum host novo: o app continua sem CDN.

O `implantacao.test.ts` amarra os tetos e os textos do 413 ao código, confere
que o bilhete e as telas do canal estão fora do `^~ /app/`, sem log e sem os
cabeçalhos do cliente, e que o service worker não guarda a API (o sem rastro
incluso) nem as telas do canal.

**Atrás de uma CDN ou outro proxy**: o `$remote_addr` passa a ser o do
proxy; o teto por IP da candidatura e o teto de falhas do canal viram tetos
do proxy inteiro. Ligue o `real_ip` do Nginx só com a lista dos endereços do
proxy (`set_real_ip_from`) e confira de novo no ensaio. Hoje não há proxy.

**Rotina**: a `rh-rotina` (de hora em hora, aos 5 minutos, `TimeoutStartSec`
de 55 minutos e a trava `GET_LOCK` do núcleo) roda dois passos novos **no
começo**, nesta ordem: `canal` (os avisos da comissão das horas cheias já
encerradas — sem Redis na tarefa, olha as últimas 72 e confere o aviso já
gravado antes de gravar, então uma hora perdida com a máquina desligada não
some e uma repetição não duplica) e `aniversarios` (o `check_birthdays.php`:
um aviso por dia, com os aniversariantes ativos do dia, a quem tem
`rh:birthdays.view`; a repetição no mesmo dia não duplica). Depois
seguem os da parte (b) e a limpeza da parte (a). Os dois são consultas
curtas (as horas encerradas desde o marcador `tarefas.rh-rotina.canal_ate_hora`,
por índice — `created_at` das denúncias e `user_id IN (...)` com intervalo em
`notifications` — e um aviso por denúncia por hora; revisão 1): cabem com
folga na hora e na trava. A saída tem só contagens (`canal: N denúncia(s), N
resposta(s), N notificação(ões)` e `aniversarios: N aniversariante(s), N
aviso(s)`); sem os privilégios do canal (o arquivo ainda não aplicado), o
passo conta `canalSemAcesso` e segue.

**Arquivos**: as subpastas da raiz privada do RH que a parte (c) usa —
`complaints/` (anexos da denúncia, só a comissão baixa), `announcement_files/`
(anexos dos comunicados) e `resumes/` (currículos) — já estavam no
`permissoes.sh` (`RH_PRIVADAS`) e nas `ReadWritePaths` da unit; as capas dos
comunicados vão para a pública `uploads/rh/announcements`. Nada mudou
nesta etapa: até o modo "sem PHP" (etapa 11), as pastas são do PHP e o Node
não grava nelas (o envio de anexo, capa e currículo pelo app falha de
propósito no VPS de testes, como na parte a).

**Restauração**: nada do canal a apagar no Redis: o bilhete não é gravado
(revisão 1, seg1-01), os bilhetes gastos e o sal do HMAC do endereço ficam
só na memória do processo (revisão 2, seg2-01 e seg2-03) e o contador de
falhas da consulta (`rh:canal:falhas:*`, o único do canal no Redis) vence
sozinho em 15 min; o reinício do app troca a chave que assina os bilhetes e
o sal (os bilhetes não gastos deixam de valer e a tela pede outro).

**Revisão 1 da etapa 6c (o que mudou na publicação)**:

- **Nginx**: a abertura de denúncia (`/app/api/sem-rastro/rh/denuncias`)
  tem `limit_req` próprio (zona `unificar_canal_abertura` em memória, 10/min
  por IP, rajada 20, sem atraso); a recusa sai 429 em JSON
  (`@unificar_canal_muitos`) e não vai para log nenhum (o bloco do canal tem
  `error_log /dev/null` e `access_log off`). O ensaio (`webapp-testar`)
  manda 30 aberturas seguidas e confere o 429 em JSON e os dois logs.
- **Anexos do canal**: o anexo chega a `storage/uploads/rh/complaints/.espera/`
  e a `rh-rotina` (passo `canal`) o recria na pasta final (sem o `ctime` do
  envio); a unit da rotina escreve em `complaints/` (`ReadWritePaths`). O
  `backup.sh` exclui `.espera/` do `restic` (o `ctime` preservado pelo
  backup ligaria o anexo ao minuto do envio). Até a troca das raízes da
  etapa 11 (DR221) o Node do VPS não escreve em `complaints/`: o passo
  registra `canalAnexosSemAcesso` e o anexo continua na espera (o download o
  acha lá).
- **Tetos novos** (`webapp.env`): `RH_CANAL_BILHETES_POR_CONTA` (12 por conta
  e hora, contador em memória do processo, sem gravar a conta) e
  `RH_CANAL_BILHETES_POR_HORA` (500, global, a partir do segundo bilhete de
  cada conta).
- **Prévia do cartaz de aniversariantes**: uma por pessoa no Redis
  (`rh:cartaz:previa:<conta>`), até 256 KiB e 5 min; com `noeviction`, o
  pior caso é uma prévia por conta com a permissão do cartaz.

**Revisão 2 da etapa 6c (o que mudou na publicação)**:

- **Redis** (`redis/unificar.conf`): `OBJECT` e `MONITOR` desligados
  (`rename-command ... ""`). O app não usa nenhum dos dois; com eles, quem
  tem a senha lia ao vivo o `OBJECT IDLETIME` de cada chave (o segundo do
  último acesso a uma sessão ou a um contador do canal) e cada comando com
  os argumentos. O envio da denúncia já não toca o Redis (os bilhetes
  gastos ficam na memória do processo), então isto é defesa em
  profundidade. O ensaio (`validar_redis`) confere que os dois respondem
  "unknown command".
- **Nginx**: as rotas da comissão do canal (`/app/api/rh/denuncias`: lista,
  apuração e mensagens) saem do access log e do error log, como o deploy do
  PHP faz com as telas da comissão; o Node fora do ar nelas responde pelo
  `@unificar_comissao_fora` (o mesmo 503, sem log). A linha
  "POST .../denuncias/3/mensagens" com o horário punha a resposta do
  denunciante entre duas mensagens da comissão; o Node também não loga
  essas rotas, e o id das mensagens passou a ser sorteado por denúncia. O
  ensaio (`testar_canal_rh_parte_c`) pede a lista e uma mensagem sem sessão
  válida (401/403) e com o Node parado (503) e confere que nada disso
  chegou ao access log nem ao error log.
- **Privilégios** (`mariadb/webapp-privilegios.txt`): o INSERT de
  `rh_complaint_messages` ganhou a coluna `id` (o id sorteado); a visão nova
  `unificar_webapp_fila_anonimizada` (`mariadb/webapp-visoes.sql`, SELECT e
  DELETE) deixa a anonimização apagar da fila de e-mail as mensagens
  endereçadas à pessoa, depois de marcá-las `failed`/`ANONIMIZADO` (o Node
  continua sem DELETE direto em `mail_queue`; a anonimização usa a visão
  quando `DB_CONFIGURACOES_PELA_VISAO=1`, como a limpeza). As duas entram
  pelo passo do banco do `provisionar.sh` (visões antes dos GRANT), como as
  outras linhas do arquivo.
- **Despacho dos comunicados e pesquisas**: a fila de e-mail entra em
  lotes de 200 linhas, fora de transação, com o corpo sem imagens embutidas
  e com teto de 24 KiB por linha (acima disso, o aviso de que o texto está
  no portal); a leitura do comunicado não espera mais o despacho. Nada a
  configurar.

**Risco que fica (DR221, para a etapa 11)**: as telas do canal saem dos
logs, mas os arquivos que elas carregam não — `/app/assets/...`, as folhas
da marca, o manifesto e o `sw.js` entram no access log do Nginx (pelo bloco
comum do app) e no log do Node (o "incoming request" do contexto estático),
com IP e hora. Os nomes não dizem qual tela foi aberta (as telas do canal
estão no pacote principal; o formato do log não grava o Referer), mas numa
abertura completa da tela sobra uma **lacuna**: as linhas dos arquivos sem
nenhuma linha de página nem de API depois, o que as outras telas sempre
deixam. Cruzada com a hora da denúncia, ela estreita a lista de quem
denunciou. É o risco que o bloco "ESTÁTICOS" do `unificar.conf` já fecha no
PHP (estáticos sem access log). Antes de o canal ir para o app (etapa 11):
servir os arquivos do app sem log no Nginx (um bloco de estáticos dentro do
`^~ /app/`, sem `access_log` e com `error_log /dev/null`) e no Node (as
rotas de arquivo do contexto estático em `logLevel: 'silent'`). Detalhes em
`webapp/docs/porte-rh-parte-c.md` (DR221).

### Publicar, voltar atrás, desligar

Com `WEBAPP=1` no `publicar.conf`, o `unificar-publicar` ganha dois passos:
**2b** constrói `versoes/<commit>` ANTES de tocar em qualquer coisa (build
quebrado = nada publicado, nem o PHP; versão já construída é reaproveitada) e
confere que o Chromium que ela pede está instalado; **7b**, depois do PHP,
troca o link `atual`, reinicia o `unificar-webapp` e espera o `/healthz`, a
conferência do gerador de PDF (`/app/api/healthz/pdf`, só no loopback: abre o
Chromium com o sandbox e gera uma página) E a da pasta dos Documentos
(`/app/api/healthz/documentos`, só no loopback: o Node cria e apaga um
temporário em `uploads/documentos` e em cada `hospital_<id>`) — se uma das
três falhar, o link volta para a versão anterior e o serviço é reiniciado
nela. A da pasta pega o que só apareceria no primeiro envio de alguém:
grupo, setgid ou `ReadWritePaths` errados, ou uma pasta de unidade criada
pelo PHP com 0755 (o `mkdir` do `save_upload`, que não muda) — o passo 5
(`unificar-permissoes`) acerta essa pasta antes. Uma versão anterior aos
Documentos (404 sem `"ok"`) passa com aviso. O smoke test do
fim ganha `--app --app-porta` (nos Documentos: a tela, 401 sem sessão nas
rotas da API e nos downloads, o 413 em JSON acima de 55 MB, 2 MB passando
só na rota de envio, `/uploads/documentos/` negado e, com `--raiz`, grupo e
3770, nenhuma pasta aberta a outros, o Node gravando em cada pasta e o
`www-data` sem atravessar — um arquivo 0644 gravado pelo PHP não conta: as
pastas não dão nada aos outros e o `unificar-permissoes` o deixa 0640). O
Node nunca migra banco. Os mapas de código (`*.map`) do build ficam fora da
versão publicada (e o Node e o Nginx os negam).

- **Só o PHP desta vez**: `unificar-publicar --sem-webapp`.
- **Voltar o app novo**: `unificar-publicar --ref <commit anterior>` (a
  versão ainda está em `versoes/`: sem build). À mão, em emergência:
  `ln -sfn versoes/<commit> /srv/unificar/webapp/atual && sudo systemctl restart unificar-webapp`.
- **Desligar**: `WEBAPP_PUBLICAR=0` e
  `sudo provisionar.sh --somente webapp,nginx,sudoers,scripts,pastas`: o
  serviço para, `/app/` volta ao 404 e `uploads/layouts` e
  `uploads/documentos` voltam a ser só do PHP (0750/0640
  `unificar:unificar`, sem setgid nem sticky). O grupo
  `unificar-documentos` fica, sem pasta nenhuma (`groupdel` à mão, se for
  definitivo). Versões, `webapp.env` e o usuário do banco ficam (apague à
  mão, se for definitivo: `DROP USER 'unificar_webapp'@'localhost'`).
- Um restart deixa `/app/` fora por ~1 s (medido no ensaio: da partida ao
  `/healthz` ok, 1,1 s; nesse meio tempo o Nginx responde o 503 de "fora do
  ar"); o PHP não percebe.

### Diagnóstico do app novo

| Sintoma                                                                                     | Onde olhar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/app/` mostra "O app novo está fora do ar"                                                 | `systemctl status unificar-webapp`; `journalctl -u unificar-webapp -n 80` (configuração inválida aparece aqui, com a chave)                                                                                                                                                                                                                                                                                                                                                                                       |
| `/healthz` com `"banco":false`                                                              | o usuário do banco: `sudo provisionar.sh --somente webapp`; senha do `webapp.env` × `ALTER USER`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| erro 500 e "command denied" no journal                                                      | uma rota nova toca tabela fora de `webapp-privilegios.txt`: acrescente a linha (com o motivo) e rode `--somente webapp`                                                                                                                                                                                                                                                                                                                                                                                           |
| PDF falha com "No usable sandbox"                                                           | perfil AppArmor: `sudo aa-status \| grep unificar-chromium`; `--somente webapp` recarrega                                                                                                                                                                                                                                                                                                                                                                                                                         |
| logo dos layouts não grava                                                                  | `ls -ld /srv/unificar/portal/uploads/layouts` (tem de ser `unificar:unificar-webapp 775`): `sudo unificar-permissoes`                                                                                                                                                                                                                                                                                                                                                                                             |
| envio de documento falha com "Erro ao salvar o arquivo."                                    | `curl -s http://127.0.0.1:3000/app/api/healthz/documentos` diz a pasta; `ls -ld /srv/unificar/portal/uploads/documentos{,/hospital_*}` (tem de ser `unificar:unificar-documentos 3770`) e `id unificar-webapp` (no grupo): `sudo unificar-permissoes`; grupo faltando: `sudo provisionar.sh --somente webapp`                                                                                                                                                                                                     |
| o PHP não abre um arquivo enviado pelo app novo (ou o inverso)                              | o pool do FPM sem o grupo: `grep Groups /proc/$(pgrep -f 'php-fpm: pool unificar' \| head -1)/status` tem de ter o gid de `unificar-documentos`; `sudo systemctl reload php8.4-fpm`                                                                                                                                                                                                                                                                                                                               |
| envio grande dá "O envio passa do limite de 55 MB."                                         | esperado: o mesmo teto do PHP (`post_max_size` 55M), aplicado pelo Nginx e pelo Node                                                                                                                                                                                                                                                                                                                                                                                                                              |
| build falha no publicar                                                                     | a saída do pnpm acima do erro; `--sem-webapp` publica só o PHP enquanto isso                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| quem roda as rotinas?                                                                       | `sudo unificar-executor` (executor, timers dos dois lados, PHP-FPM, usuário do PHP travado; sai com 1 se puderem rodar nos dois lados)                                                                                                                                                                                                                                                                                                                                                                            |
| `unificar-tarefa@<nome>` em `failed`                                                        | `journalctl -u unificar-tarefa@<nome> -n 50` (só ids e contagens); saída 3 na limpeza = sem o comprovante do backup do dia: `cat /var/lib/unificar/backup-comprovante/ultimo.json` e `journalctl -u unificar-backup`                                                                                                                                                                                                                                                                                              |
| fila de e-mail parada com o executor `node`                                                 | "executor é o PHP" no journal: `cron.executor` não é `node`; `codigo=CONEXAO` ou `TEMPO_ESGOTADO`: o `IPAddressAllow` do `smtp.conf` × o servidor da tela (`sudo provisionar.sh --somente webapp`); `retidos` subindo (`codigo=AUTENTICACAO`, `SEM_SERVIDOR`…): a configuração do e-mail ou o `APP_KEY` diferente da `app.key`; zeros com `esperando=N`: as mensagens esperam a próxima tentativa (60 min, XN31), não estão perdidas — a consulta em "Mensagens esperando a próxima tentativa" acima              |
| `unificar-tarefa@chat-retencao` em `failed` com `erro=RetencaoChat`                         | `codigo=PASTA_SEM_GRAVACAO` (com `codigo=EACCES` na linha antes): a pasta ainda é do PHP — `ls -ld /srv/unificar/portal/uploads/chat/attachments`; o dono passa ao Node só no modo sem PHP do `permissoes.sh`; `codigo=EROFS`: falta o complemento `anexos.conf` (`sudo provisionar.sh --somente webapp`); `SEM_PASTA`: `UPLOADS_DIR` vazio no `webapp.env`; nenhuma linha foi apagada                                                                                                                            |
| certificado de calibração ou foto de limpeza, de inspeção ou de OS recusado ("não gravado") | `grep STORAGE_DIR /etc/unificar/webapp.env` (tem de ser `<raiz>/storage`); `grep ReadWritePaths /etc/systemd/system/unificar-webapp.service` (tem de ter `-<raiz>/storage/uploads/manutencao`; senão `sudo provisionar.sh --somente webapp`); `ls -ld <raiz>/storage{,/uploads,/uploads/manutencao}` (`unificar:unificar-webapp 710` nas duas primeiras, `unificar-webapp 750` na última: `sudo unificar-permissoes` e reiniciar o `unificar-webapp`, porque a pasta criada depois da partida não entra na caixa) |
| certificado de 1 a 6 MB dá "Erro 413" em vez da mensagem                                    | o `unificar-app.conf` instalado é anterior à parte (b) da Manutenção: `sudo provisionar.sh --somente nginx`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `unificar-tarefa@rh-rotina` em `failed` com `codigo=PASTA_SEM_ACESSO`                       | esperado antes da etapa 11: as pastas do RH são do PHP (`ls -ld /srv/unificar/portal/storage/uploads/rh/*`); as linhas do banco foram tratadas. `ORFAOS_NAO_APAGADOS`: o `rh.conf` falta (`sudo provisionar.sh --somente webapp`) ou um arquivo é de outro dono                                                                                                                                                                                                                                                   |
| envio de arquivo do RH falha no `/app` (ou erro 500)                                        | esperado antes da etapa 11 (as pastas do RH são do PHP; "RH no servidor" acima)                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| tarefa diz "já há uma execução de <nome> em andamento"                                      | outra rodada segura o `GET_LOCK`: espere; se persistir, `SELECT IS_USED_LOCK(CONCAT('unificar:tarefa:<nome>', ':', LEFT(MD5(DATABASE()), 7)))`, no banco da instalação, mostra a conexão                                                                                                                                                                                                                                                                                                                          |

### Ensaio local do app novo

```bash
sudo deploy/vps/ensaio/ensaio-local.sh subir
sudo deploy/vps/ensaio/ensaio-local.sh validar        # + unit, Nginx com e sem /app/, Redis, AppArmor
sudo deploy/vps/ensaio/ensaio-local.sh webapp         # instala, constrói e sobe o Node (3103)
sudo deploy/vps/ensaio/ensaio-local.sh webapp-testar  # e2e + smoke --app + conferências
sudo deploy/vps/ensaio/ensaio-local.sh tarefas        # tarefas agendadas, executor e ACCOUNT LOCK
sudo deploy/vps/ensaio/ensaio-local.sh parar
# ou tudo de uma vez: ensaio-local.sh tudo-webapp
```

O repositório tem de estar numa pasta que o usuário `deploy` atravesse (o
build e o `publicar.sh` rodam como ele e leem `deploy/vps/lib` dali): um clone
em `~pessoa` (`HOME_MODE 0750` no Ubuntu 24.04) ou numa pasta `0700` não
serve. O `webapp` e o `publicar` conferem isso antes de criar ou instalar
qualquer coisa e dizem qual pasta o `deploy` não atravessa.

O `webapp` faz o que a etapa `webapp` e o `publicar.sh` fazem no VPS, com as
mesmas funções (`lib/webapp.sh`): baixa e confere o Node, o pnpm e o Chromium
(`ENSAIO_DOWNLOADS` aceita uma pasta com os arquivos já baixados — conferidos
de novo), cria o usuário do banco com a lista de privilégios, gera o
`webapp.env` do mesmo modelo, aplica o `permissoes.sh` com o app ligado,
constrói a versão como o `deploy` (a árvore de trabalho do `webapp/`, sem
`node_modules` nem nada fora do git) e sobe o Node **na imitação da caixa da
unit**: raiz somente leitura menos as `ReadWritePaths`, `/tmp` próprio,
`/home` e `/root` vazios, o `EnvironmentFile` lido como root e o ambiente
limpo, o usuário da unit sem capability e com `no_new_privs`. O Nginx do
ensaio passa a incluir o `unificar-app.conf`.

O `webapp-testar` roda, contra `https://portal.ensaio.test:18443` (com
`ENSAIO_E2E_ARGS="rh-parte-c"`, o e2e roda só os arquivos que casam — para
repetir uma parte depois de uma rodada inteira; com `--no-deps
--project=rh` antes dos arquivos, sem a faixa dos exclusivos no fim; as
outras conferências rodam iguais, menos a do sandbox do PDF, que fica para
a rodada inteira quando o e2e filtrado não criou documento da Intranet):

| Conferência                                         | O que prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| e2e do Playwright (o `pnpm e2e` inteiro, `E2E_URL`) | as telas da Intranet, dos layouts e dos **Documentos** (DOC-xx do roteiro, envio e download, versões, fluxo, ciência, papel, CSV, configuração, notificações; da parte 2, o Dashboard, os indicadores, o lançamento, a importação CSV, os modelos e os planos de ação), o PDF, a cópia pública e a interoperação com o PHP de verdade (no FPM do ensaio, gravando e lendo a MESMA `uploads/documentos`), atrás do Nginx, com o usuário do banco restrito e o Node na caixa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| sandbox do Chromium                                 | durante um PDF, o processo de renderização está em user/pid/net próprios (só esses: os de `RestrictNamespaces`) e com seccomp; nenhum `--no-sandbox`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `smoke-test.sh --app`                               | cabeçalhos sem duplicata (CSP do Node, HSTS do Nginx igual ao do PHP), cache, gzip, `/healthz`, CSRF por origem através do proxy, caminhos que escapam de `/app/` negados, canal sem rastro fora do access log, `/app/api/healthz/pdf` e `/healthz/documentos` 404 pelo domínio e (com `--app-porta`) o gerador de PDF e a gravação na pasta dos Documentos de verdade no loopback, nenhum `.map` servido; nos Documentos, 401 sem sessão, o 413 em JSON acima de 55 MB, 1 MB no resto da API, a pasta (grupo, 3770, o Node grava, o `www-data` não lista); na parte 2, as telas (Dashboard, indicadores, planos), 401 sem sessão no painel, nos indicadores, na série, no CSV da exportação e nos planos, a importação CSV de 2 MB chegando ao Node e o 413 em JSON acima de 2 MB + o envelope; na Manutenção, 401 sem sessão com `no-store`, a etiqueta aberta pelo navegador indo à entrada com a volta e a query, a pública sem token em 404, o 413 em JSON acima de 6 MB (OS com foto e chamado pelo QR; na parte b, calibração, limpeza e inspeção, com 2 MB chegando ao Node) e 1 MB no resto, as telas da parte b e a API dela só com sessão e, com `--raiz`, a raiz privada `storage/uploads/manutencao` (do Node, 0750, ele grava em cada subpasta e não lista `storage/`, o `www-data` não chega); no chat, `/app/chat` com o shell, 401 sem sessão nas rotas da API (canais, pulso, mensagens, anexo, busca, configuração), o 413 em JSON acima de 11 MB no anexo, 1 MB no resto, `/uploads/chat/attachments/` negado; no RH, as telas do shell, 401 sem sessão com `no-store` (inclusive download e exportação), o 413 em JSON acima de 10 MB nas rotas multipart, 2 MB chegando ao Node no envio da ficha e 1 MB no resto; na parte (c) do RH, o bilhete e as telas do canal (`/app/canal/`) fora do access log e o 413 em JSON do comunicado (14 MB), da candidatura pública (10 MB) e da abertura de denúncia (6 MB) |
| isolamento                                          | o Node só no loopback; o usuário dele não lê `config.php`, `webapp.env`, `storage/`, anexos do chat, backups; grava em `uploads/layouts`, `uploads/documentos` e nas `hospital_<id>`, e em nenhuma outra pasta; o `www-data` não atravessa `uploads/documentos`; o banco recusa apagar denúncia ou mensagem do canal do RH e reescrever a abertura ou a mensagem (`rh_complaints`, `rh_complaint_messages`, parte c) e o que os Documentos e o núcleo deixam de fora (IP da ciência, reescrever o link de uma notificação, excluir documento, reescrever ou apagar a linha do tempo, trocar a unidade, o `details` da auditoria, gravar em `settings` direto, reescrever uma mensagem da fila; da parte 2, excluir indicador, lançamento ou ação, trocar a unidade de um indicador, reescrever uma ação, ler a causa e a verificação das ações)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| pasta criada pelo PHP                               | uma `hospital_99` criada como o `save_upload` (0755): `/healthz/documentos` reprova com `sem_gravacao`; depois do `permissoes.sh`, passa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `X-Forwarded-For` forjado                           | um login errado com o cabeçalho inventado deixa em `login_attempts` o IP real                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| canal sem rastro × error_log                        | 413 (corpo > 1 MB) e 502 (Node derrubado de propósito) no canal: nada no error_log nem no access log; os controles na rota comum aparecem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| canal de denúncias do RH (parte c) × logs           | o bilhete, as telas `/app/canal/denuncia` e `/app/canal/acompanhar` (pedidas com cookie), a abertura com 7 MB (413 em JSON, `"erro":"grande"`), a consulta e a resposta com 2 MB (413) e com chave errada, e o 502 de cada uma com o Node derrubado: nada no error_log, no access log nem no log do Node; o controle (`/app/api/healthz` com o Node fora) aparece no error_log; e o access log do `webapp-testar` inteiro (o canal aberto pelo navegador no e2e, o service worker incluso, e o smoke) sem nenhum caminho do canal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| teto por IP da candidatura pública                  | numa vaga aberta de ensaio, 4 candidaturas do mesmo endereço com um `X-Forwarded-For` inventado diferente em cada: a 4ª dá 429 (`RH_CANDIDATURAS_POR_HORA=3`) e os envios gravam o endereço da conexão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

O `tarefas` preenche as units das tarefas com os valores do ensaio
(`webapp_renderizar_tarefas`, a mesma função do `provisionar.sh`), passa no
`systemd-analyze verify`, confere que toda tarefa do `dist/tarefas.js
--listar` tem timer e roda o `ExecStart` da unit modelo como o usuário do
Node, na mesma imitação da caixa, contra o banco do ensaio com o usuário de
banco de produção:

| Passo                                      | O que prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| executor `php` (e sem `cron.executor`)     | a tarefa sai com 0, "executor é o PHP", sem registro e sem enviar nada; a `documentos-vencimentos` não avisa um documento fictício que vence em 10 dias                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `unificar-executor node`                   | a `fila-email` entrega uma mensagem fictícia a um SMTP de teste local (que só conta); o registro passa pela visão; o journal sem destinatário, assunto ou corpo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `documentos-vencimentos` (executor `node`) | um aviso por gestor ativo com `documents.approve` (o de um gestor fictício com o marcador `[doc_id=N]`, o título "Documento vence em 10 dias: …" e o link no formato antigo) e o e-mail na fila com o link **absoluto** pela origem do `APP_URL`; registro `ok` pela visão; journal só com contagens; a rodada seguinte (a hora seguinte do timer) não repete nada; a `fila-email` entrega esses e-mails ao SMTP de teste                                                                                                                                                                                                                                         |
| trava                                      | com o `GET_LOCK` ocupado por outra conexão, a segunda execução não faz nada (a `fila-email` e a `documentos-vencimentos`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| limpeza                                    | com uma linha fictícia vencida em cada tabela (auditoria, notificação lida, fila, teste de e-mail, tentativa de login, pedido de senha): sem o comprovante do dia sai com 3, registra `recusada` e não apaga nenhuma; com o comprovante do `backup` do ensaio, apaga as seis pelo usuário de banco de produção, sem erro de privilégio                                                                                                                                                                                                                                                                                                                            |
| retenção do chat                           | o complemento só com `uploads/chat/attachments`; com uma mensagem antiga num canal com prazo de 7 dias, uma recente e uma excluída (texto e anexo; arquivos fictícios gravados como o PHP): executor `php` não toca em nada; `node` com a pasta ainda do PHP sai com 1 (`EACCES`, `PASTA_SEM_GRAVACAO`) e não apaga linha; com a pasta do Node (o modo sem PHP imitado) e sem o complemento, sai com 1 (`EROFS`); com os dois, apaga a antiga e limpa a excluída (linhas e arquivos), não toca num arquivo de controle em `uploads/chat/emojis`, registro com `arquivosApagados`, journal sem texto nem nome de arquivo; o `permissoes.sh` devolve a pasta ao PHP |
| Manutenção (rotina inteira)                | com dados fictícios (um gestor `@example.com`, um plano vencido, uma calibração vencida, uma peça no mínimo, uma notificação lida antiga do módulo): 1 OS, 4 avisos e 4 e-mails na fila, a lida antiga apagada, a auditoria `cron_run` só com números, journal e registro sem nomes; a segunda rodada não dobra nada; duas rodadas ao mesmo tempo deixam 1 OS nova (com o aviso e o e-mail dela); tudo pelo usuário de banco de produção, na caixa da unit                                                                                                                                                                                                        |
| `smoke-test.sh --tarefas`                  | o executor único, as units (e o complemento da retenção só com a pasta dos anexos), um timer para cada tarefa que o `dist/tarefas.js` publicado declara (no mínimo `fila-email`, `limpeza`, `manutencao-rotina`, `documentos-vencimentos`, `chat-retencao` e `rh-rotina`) e os registros (situação e frescor); sem url-base, só isso                                                                                                                                                                                                                                                                                                                              |
| `rh-rotina`                                | com dados fictícios (notificação lida e velha do RH, vencimento renovado ainda marcado, envio velho do formulário público, dois órfãos velhos — um em cada raiz —, um órfão de hoje e um nome estranho): com o executor `php` não faz nada; com o `node` e as pastas do PHP trata as 3 linhas, não apaga arquivo e sai com 1 (`PASTA_SEM_ACESSO`); com as pastas do Node (o modo "sem PHP" imitado) mas sem o `rh.conf`, EROFS e sai com 1 (`ORFAOS_NAO_APAGADOS`); com o `rh.conf`, apaga só os 2 órfãos velhos (o de hoje e o estranho ficam, 1 "na dúvida"); journal só com contagens; o `permissoes.sh` devolve as pastas ao PHP                              |
| `rh-rotina`, parte (c)                     | uma denúncia fictícia aberta na hora cheia anterior: com o executor `php` a saída não tem o canal nem os aniversários; com o `node` (antes da limpeza, mesmo com ela falhando) `canal: 1 denúncia(s), ...` e `aniversarios: ...` com os privilégios do usuário de produção (sem `canalSemAcesso`); as rodadas seguintes não repetem o aviso da comissão                                                                                                                                                                                                                                                                                                           |
| `ACCOUNT LOCK`                             | `travar-php`: o `cron.php` real é recusado pelo banco ("account is locked") e não grava nada; `destravar-php` volta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `unificar-executor php`                    | a tarefa volta a não fazer nada (um aviso apagado da `documentos-vencimentos` não volta: quem avisaria é o `cron.php`; na `manutencao-rotina`, o plano vencido de novo não vira OS e nada é avisado); o `estado` fecha com "executor único: o PHP"                                                                                                                                                                                                                                                                                                                                                                                                                |

O que o ensaio **não** imita (não há systemd no contêiner): `MemoryMax`,
`TasksMax`, `IPAddressDeny`, `RestrictNamespaces` e `RestrictAddressFamilies`
são conferidos pelo `systemd-analyze verify`/`security`, e os namespaces que
o Chromium usa, pelos processos. O perfil AppArmor é compilado pelo
`apparmor_parser` (sem carregar: o contêiner não tem AppArmor no kernel).
