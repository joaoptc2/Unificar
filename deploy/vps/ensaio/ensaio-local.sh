#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — ensaio local do VPS (Nginx + PHP-FPM + cron + backup)
#
#  Sobe o sistema PHP ATUAL atrás do Nginx usando OS MESMOS MODELOS da
#  produção (nginx/, php-fpm/, php/, systemd/), preenchidos pela MESMA função
#  (lib/comum.sh: renderizar) e copiado pela MESMA regra (publicar.filtro).
#  Só mudam portas, caminhos e a versão do PHP (o local tem 8.3; a produção,
#  8.4). Se um modelo tiver marcador órfão ou regra quebrada, aparece aqui.
#
#  Uso (root, numa máquina de teste — cria os usuários unificar e deploy):
#      ensaio-local.sh subir      # banco, cópia do código, config, Nginx e FPM
#      ensaio-local.sh testar     # smoke-test + login + telas + .php plantado
#      ensaio-local.sh cron       # o ExecStart do cron, com a caixa do systemd imitada
#      ensaio-local.sh backup     # backup.sh + --conferir + restaurar-ensaio.sh
#      ensaio-local.sh publicar   # publicar.sh --simular, como o usuário de deploy
#      ensaio-local.sh validar    # nginx -t, php-fpm -t, systemd-analyze, visudo, shellcheck
#      ensaio-local.sh webapp     # o app novo: Node, pnpm e Chromium conferidos, build
#                                 # como o deploy, Node (porta 3103) na caixa da unit,
#                                 # atrás do Nginx do ensaio em /app/
#      ensaio-local.sh webapp-testar  # e2e do Playwright e smoke-test --app contra
#                                 # https://portal.ensaio.test:18443/app/, mais as
#                                 # conferências do canal sem rastro e do sandbox;
#                                 # ENSAIO_E2E_ARGS="rh-parte-c" (opcional) roda só os
#                                 # arquivos do e2e que casam, e o resto igual
#      ensaio-local.sh tarefas    # as tarefas agendadas do Node (unificar-tarefa@)
#                                 # na caixa da unit, contra o banco do ensaio com o
#                                 # usuário de banco de produção: executor php (não
#                                 # roda), node (roda), trava, ACCOUNT LOCK do PHP
#      ensaio-local.sh administracao  # Conta e Administração no servidor: unificar-migrar e
#                                 # unificar-contas (usuário e contas do MariaDB do operador),
#                                 # instalador de banco novo, status do backup e checkup pela
#                                 # API, rede da unit e unificar-restaurar no banco do ensaio
#                                 # (depois de "webapp" e de "backup")
#      ensaio-local.sh instalado  # o T-7 da virada: o Node instalado e construído, a unit
#                                 # parada, /app/ no 404, o smoke do PHP verde; voltar a
#                                 # publicar reaproveita a versão (depois de "webapp")
#      ensaio-local.sh virada     # o T0 do runbook no modo SEM PHP, na ordem e cronometrado
#                                 # (webapp/docs/virada.md §7.3): conferir, manutenção,
#                                 # retrato, executor node, FPM fora e ACCOUNT LOCK,
#                                 # permissões sem PHP, Nginx/units/sudoers sem PHP,
#                                 # migrações do D, schema-confere, GRANT do D, a unit,
#                                 # smoke --raiz --log-acesso, rotinas à mão e timers
#                                 # (depois de "webapp" e "tarefas"); os subcomandos
#                                 # seguintes (webapp-testar, backup) ficam no modo sem PHP
#      ensaio-local.sh r2         # a contingência R2 inteira, cronometrada (virada.md §8, V39),
#                                 # depois de "virada": dado gerado no app, o navegador com o
#                                 # service worker, os passos 1 a 11 do §8.12; deixa o modo PHP
#      ensaio-local.sh limpeza    # a limpeza de D+1 (unificar-limpeza-virada, V40), depois de
#                                 # "virada", com o apt e o systemctl imitados
#      ensaio-local.sh parar      # para o Nginx, o PHP-FPM e o Node do ensaio
#      ensaio-local.sh limpar     # parar + apagar pasta, banco e usuário do banco
#      ensaio-local.sh tudo [--recriar-banco]   # subir validar testar cron backup publicar parar
#      ensaio-local.sh tudo-webapp [--recriar-banco]  # subir validar webapp webapp-testar tarefas
#                                 # backup administracao parar
#      ensaio-local.sh tudo-virada [--recriar-banco]  # subir validar webapp instalado tarefas
#                                 # virada webapp-testar (sem PHP) backup parar
#      ensaio-local.sh tudo-r2 [--recriar-banco]  # subir webapp instalado tarefas virada r2
#                                 # virada limpeza parar
#
#  Portas altas (18080/18443) e um Nginx/FPM PRÓPRIOS (nginx -c, php-fpm -y):
#  nada do /etc/nginx nem do /etc/php é alterado, e as portas comuns que
#  outros serviços da máquina usam ficam livres. O nome do site é
#  portal.ensaio.test, resolvido para 127.0.0.1 pelo próprio curl (--resolve):
#  nada de mexer no /etc/hosts.
# ============================================================================
set -euo pipefail

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
VPS=$(cd "$AQUI/.." && pwd)
REPO=$(cd "$VPS/../.." && pwd)
# shellcheck source=SCRIPTDIR/../lib/comum.sh
source "$VPS/lib/comum.sh"

EB=${ENSAIO_BASE:-/srv/unificar-ensaio}
DOMINIO=portal.ensaio.test
PORTA_HTTP=${ENSAIO_PORTA_HTTP:-18080}
PORTA_HTTPS=${ENSAIO_PORTA_HTTPS:-18443}
URL="https://$DOMINIO:$PORTA_HTTPS"
PHP_VERSAO=${ENSAIO_PHP:-8.3}
PHP_BIN=/usr/bin/php$PHP_VERSAO
FPM_BIN=/usr/sbin/php-fpm$PHP_VERSAO
DB=${UNIFICAR_DB_NAME:-unificar_vps_ensaio}
DB_USUARIO=unificar_ensaio
USUARIO_APP=unificar
USUARIO_DEPLOY=deploy
USUARIO_WEB=www-data
RAIZ=$EB/portal
CONFIG_DIR=$EB/portal-config
ETC=$EB/etc
RUN=$EB/run
LOG=$EB/log
SOCK=$RUN/php-fpm-unificar.sock
ACESSO_DIR=$ETC/nginx/acesso.d
export PHP_INI_SCAN_DIR=:$ETC/php-conf.d
# App novo (subcomandos webapp e webapp-testar): os mesmos nomes da produção,
# a porta 3103 e tudo o que é do root em $EB/opt (no VPS, /opt/unificar).
USUARIO_WEBAPP=unificar-webapp
GRUPO_DOCUMENTOS=unificar-documentos
# O modo do ensaio (etapa 11, webapp/docs/virada.md V13–V23): 1 = com o PHP (o
# de hoje e do R2), 0 = sem o PHP (o subcomando "virada" grava 0 em
# $EB/etc/modo-php, e os subcomandos seguintes o leem). Os modelos são os
# mesmos da produção, preenchidos pelas mesmas funções (nginx_modo,
# sudoers_do_modo, webapp_api_escrita).
MODO_ARQ=${ENSAIO_BASE:-/srv/unificar-ensaio}/etc/modo-php
PHP_PUBLICAR_ENSAIO=$(cat "$MODO_ARQ" 2>/dev/null || echo 1)
[[ $PHP_PUBLICAR_ENSAIO == 0 || $PHP_PUBLICAR_ENSAIO == 1 ]] || PHP_PUBLICAR_ENSAIO=1
MANUTENCAO_DIR_ENSAIO=${ENSAIO_BASE:-/srv/unificar-ensaio}/manutencao
WEBAPP_PORTA=${ENSAIO_WEBAPP_PORTA:-3103}
# O SMTP de teste local das tarefas (nunca um SMTP de verdade). Num endereço
# de rede interna posto no lo só durante o ensaio, e declarado no
# EMAIL_REDES_PERMITIDAS: em produção o Node nunca conecta em loopback
# (porte-administracao.md XA17), então o 127.0.0.1 seria recusado — e o
# ensaio confere o caminho do relay interno da instituição.
SMTP_PORTA=${ENSAIO_SMTP_PORTA:-18025}
SMTP_IP=${ENSAIO_SMTP_IP:-10.254.25.25}
DB_USUARIO_WEBAPP=unificar_webapp_ens
WEBAPP_BASE=$EB/webapp
OPT=$EB/opt
PW_BROWSERS=$OPT/pw-browsers
NODE_DIR=$OPT/node/atual
PNPM_CJS=$OPT/pnpm/atual/package/bin/pnpm.cjs
# Downloads conferidos (Node, pnpm, Chromium): o cache pode ser uma pasta com
# os arquivos já baixados — eles são conferidos de novo, pelo mesmo resumo.
DOWNLOADS=${ENSAIO_DOWNLOADS:-$EB/cache-downloads}
# shellcheck source=SCRIPTDIR/../lib/webapp.sh
source "$VPS/lib/webapp.sh"
# shellcheck source=SCRIPTDIR/../webapp/versoes.conf
source "$VPS/webapp/versoes.conf"

[[ $EUID -eq 0 ]] || erro "rode como root (o ensaio cria usuários e sobe Nginx/FPM)."

# ---------------------------------------------------------------------------
preparar_usuarios() {
    msg "Usuários (os mesmos nomes da produção)"
    if ! id "$USUARIO_APP" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_APP"
    fi
    if ! id "$USUARIO_DEPLOY" >/dev/null 2>&1; then
        useradd --create-home --shell /bin/bash "$USUARIO_DEPLOY"
    fi
    ok "$USUARIO_APP (executa o PHP) e $USUARIO_DEPLOY (dono do código)"
}

preparar_banco() {
    local recriar=$1
    local senha_arq=$ETC/db.senha
    if [[ ! -s $senha_arq ]]; then
        (umask 077; openssl rand -base64 24 | tr -d '/+=' >"$senha_arq")
    fi
    DB_SENHA=$(<"$senha_arq")
    local existe
    existe=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$DB'")
    if [[ $recriar -eq 1 || $existe -eq 0 ]]; then
        msg "Banco $DB (php scripts/banco-local.php $DB --recriar)"
        (cd "$REPO" && UNIFICAR_DB_NAME=$DB "$PHP_BIN" scripts/banco-local.php "$DB" --recriar | tail -3)
    else
        ok "banco $DB já existe (use 'subir --recriar-banco' para recriar)"
    fi
    # Usuário próprio, só em localhost, só neste banco — como o provisionar.sh
    # faz na produção. O FPM roda como "unificar", que não é root no SO: entra
    # por senha, não pelo socket do root.
    mariadb <<SQL
CREATE USER IF NOT EXISTS '$DB_USUARIO'@'localhost' IDENTIFIED BY '$(escapar_sql "$DB_SENHA")';
ALTER USER '$DB_USUARIO'@'localhost' IDENTIFIED BY '$(escapar_sql "$DB_SENHA")';
GRANT ALL PRIVILEGES ON \`$DB\`.* TO '$DB_USUARIO'@'localhost';
SQL
    ok "usuário $DB_USUARIO@localhost com acesso só a $DB"
}

escrever_config() {
    # Mesmo formato do config.example.php, com o que muda no VPS (README,
    # "O que muda em config/config.php"). A senha do banco e a app.key são
    # do ensaio, geradas aqui.
    local chave
    chave=$(openssl rand -hex 32)
    local tmp
    tmp=$(mktemp)
    cat >"$tmp" <<PHP
<?php
// Configuração do ENSAIO LOCAL do VPS — gerada por deploy/vps/ensaio/ensaio-local.sh.
return [
    'app' => [
        'name'     => 'Portal Corporativo (ensaio VPS)',
        'base_url' => '$URL',
        'timezone' => 'America/Sao_Paulo',
        'debug'    => false,
        'key'      => '$chave',
    ],
    'db' => [
        'host'     => 'localhost',
        'port'     => 3306,
        // O pool do ensaio define env[UNIFICAR_DB_NAME]; a CLI (cron, scripts)
        // cai no nome fixo — os dois apontam para o mesmo banco.
        'name'     => getenv('UNIFICAR_DB_NAME') ?: '$DB',
        'user'     => '$DB_USUARIO',
        'pass'     => '$DB_SENHA',
        'charset'  => 'utf8mb4',
        'timezone' => 'app',
    ],
    'moodle' => ['enabled' => false, 'url' => '', 'service' => 'moodle_mobile_app', 'admin_token' => '', 'default_access' => [], 'link_label' => null],
    'mail' => ['enabled' => false, 'host' => '', 'port' => 587, 'user' => '', 'pass' => '', 'encryption' => 'tls',
               'from' => 'nao-responda@ensaio.test', 'from_name' => 'Ensaio', 'reply_to' => '', 'ehlo' => '', 'timeout' => 15,
               'fallback_mail' => false, 'dkim_selector' => ''],
    'security' => [
        'session_name'       => 'portal_sess',
        'session_lifetime'   => 60 * 60 * 8,
        'login_max_attempts' => 5,
        'login_window_min'   => 10,
        'login_lockout_min'  => 15,
        // Nginx + FastCGI no mesmo servidor não é proxy reverso: o PHP recebe
        // HTTPS=on direto do Nginx (unificar-php.conf). Ligar isto seria um furo.
        'trust_proxy'        => false,
    ],
    'paths'  => ['storage' => ''],
    // Fixa a pasta dos pacotes do backup interno FORA da raiz servida, para
    // a tela e o cron nunca discordarem sobre onde eles estão.
    'backup' => ['path' => '$EB/backups'],
    // Vazio = cron por URL desligado (o cron roda pelo systemd, em CLI).
    'cron_secret' => '',
];
PHP
    install -o root -g "$USUARIO_APP" -m 0640 "$tmp" "$CONFIG_DIR/config.php"
    rm -f "$tmp"
    ok "config.php em $CONFIG_DIR (fora da raiz servida, 0640 root:$USUARIO_APP)"
}

renderizar_tudo() {
    msg "Preenchendo os modelos da produção com os valores do ensaio"
    install -d -m 0755 "$ETC/nginx" "$ETC/php-conf.d" "$ETC/pool.d" "$ETC/systemd" "$ETC/sudoers.d" "$ETC/outros" "$EB/sbin"
    local v6="# (ensaio: sem IPv6)"
    renderizar "$VPS/nginx/unificar-php.conf" "$ETC/nginx/unificar-php.conf" \
        FPM_SOCKET="$SOCK" HSTS_SEGUNDOS=300 || true
    # Os pontos de entrada pelo modo (nginx_modo do lib/comum.sh), e a página
    # de manutenção na pasta do ensaio.
    nginx_modo "$PHP_PUBLICAR_ENSAIO"
    # O código do desvio do canal sem PHP, do webapp.env do ensaio, como o
    # provisionar (302 até a limpeza de D+1; virada.md V27, V29).
    local codigo_enderecos
    codigo_enderecos=$(codigo_enderecos_antigos "$(valor_env "$ETC/webapp.env" ENDERECOS_ANTIGOS_PERMANENTE)")
    renderizar "$VPS/nginx/$NGINX_MODO_ENTRADA" "$ETC/nginx/unificar-entrada.conf" \
        NGINX_PHP="$ETC/nginx/unificar-php.conf" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 \
        CODIGO_ENDERECOS_ANTIGOS="$codigo_enderecos" || true
    install -d -m 0755 "$MANUTENCAO_DIR_ENSAIO"
    install -m 0644 "$VPS/nginx/manutencao.html" "$MANUTENCAO_DIR_ENSAIO/manutencao.html"
    # O app novo entra no site do ensaio só pelo subcomando "webapp"
    # (APP_NOVO_ENSAIO); "subir" deixa /app/ no 404, como na produção com
    # WEBAPP_PUBLICAR=0.
    # A pasta da restrição de rede da TI (no VPS, /etc/unificar/nginx-acesso.d):
    # vazia no ensaio; o "testar" grava e apaga um arquivo nela.
    install -d -m 0700 "$ACESSO_DIR"
    renderizar "$VPS/nginx/unificar.conf" "$ETC/nginx/unificar.conf" \
        PORTA_HTTP="$PORTA_HTTP" PORTA_HTTPS="$PORTA_HTTPS" ACESSO_DIR="$ACESSO_DIR" \
        APP_NOVO="${APP_NOVO_ENSAIO:-# (app novo desligado no ensaio: rode ensaio-local.sh webapp)}" \
        LISTEN_HTTP_V6_PADRAO="$v6" LISTEN_HTTPS_V6_PADRAO="$v6" LISTEN_HTTP_V6="$v6" LISTEN_HTTPS_V6="$v6" \
        DOMINIO="$DOMINIO" DOMINIOS_EXTRAS="" SUFIXO_PORTA_HTTPS=":$PORTA_HTTPS" \
        LOG_DIR="$LOG" ACME_RAIZ="$EB/acme" RAIZ="$RAIZ" NGINX_ENTRADA="$ETC/nginx/unificar-entrada.conf" \
        LOG_FORMATO="$NGINX_MODO_LOG" UPLOADS_MANUTENCAO="$NGINX_MODO_UPLOADS_MANUTENCAO" MANUTENCAO_DIR="$MANUTENCAO_DIR_ENSAIO" \
        CERT="$EB/tls/cert.pem" CHAVE="$EB/tls/chave.pem" HSTS_SEGUNDOS=300 || true
    renderizar "$VPS/php-fpm/unificar.conf" "$ETC/pool.d/unificar.conf" \
        POOL=unificar USUARIO_APP="$USUARIO_APP" USUARIO_WEB="$USUARIO_WEB" FPM_SOCKET="$SOCK" \
        PHP_VERSAO="$PHP_VERSAO" FPM_MAX_CHILDREN=6 FPM_LOG_DIR="$LOG" \
        FPM_ENV="env[UNIFICAR_DB_NAME] = $DB" SESSOES_DIR="$EB/sessoes" RAIZ="$RAIZ" || true
    renderizar "$VPS/php/90-unificar.ini" "$ETC/php-conf.d/90-unificar.ini" || true
    local u
    for u in unificar-cron.service unificar-cron.timer unificar-backup.service unificar-backup.timer \
             unificar-restic-check.service unificar-restic-check.timer; do
        renderizar "$VPS/systemd/$u" "$ETC/systemd/$u" \
            USUARIO_APP="$USUARIO_APP" RAIZ="$RAIZ" PHP_BIN="$PHP_BIN" BACKUPS_DIR="$EB/backups" \
            BACKUP_BIN="$EB/sbin/unificar-backup" BACKUP_TRABALHO="$EB/trabalho" RESTIC_CACHE="$EB/restic-cache" \
            BACKUP_COMPROVANTE_DIR="$EB/backup-comprovante" || true
    done
    install -m 0755 "$VPS/backup.sh" "$EB/sbin/unificar-backup"
    # Com a linha do app novo (a forma mais longa do modelo do modo, para o
    # visudo -c), pelo sudoers_do_modo do lib/comum.sh.
    sudoers_do_modo "$PHP_PUBLICAR_ENSAIO" 1 "$USUARIO_DEPLOY" "$USUARIO_APP" "$PHP_VERSAO" "$PHP_BIN"
    renderizar "$VPS/sudoers/unificar-deploy" "$ETC/sudoers.d/unificar-deploy" \
        USUARIO_DEPLOY="$USUARIO_DEPLOY" USUARIO_APP="$USUARIO_APP" SUDO_SERVICOS="$SUDOERS_SERVICOS" \
        SUDO_PHP_CLI="$SUDOERS_PHP_CLI" SUDO_WEBAPP="$SUDOERS_WEBAPP" || true
    renderizar "$VPS/fail2ban/unificar.local" "$ETC/outros/fail2ban-unificar.local" IPS_CONFIAVEIS="" SSH_PORTA=22 || true
    renderizar "$VPS/mariadb/50-unificar.cnf" "$ETC/outros/50-unificar.cnf" INNODB_BUFFER_POOL=256M || true
    renderizar "$VPS/apt/52unificar-unattended-upgrades" "$ETC/outros/52unificar-unattended-upgrades" || true

    cat >"$ETC/nginx/nginx.conf" <<NGX
# Nginx PRÓPRIO do ensaio: só o site do portal, pid e temporários na pasta do
# ensaio. Espelha o /etc/nginx/nginx.conf do Ubuntu no que importa.
user $USUARIO_WEB;
worker_processes 2;
pid $RUN/nginx.pid;
error_log $LOG/nginx.error.log;
events { worker_connections 512; }
http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    sendfile on;
    tcp_nopush on;
    types_hash_max_size 2048;
    client_body_temp_path $RUN/nginx-corpo;
    fastcgi_temp_path     $RUN/nginx-fastcgi;
    proxy_temp_path       $RUN/nginx-proxy;
    uwsgi_temp_path       $RUN/nginx-uwsgi;
    scgi_temp_path        $RUN/nginx-scgi;
    include $ETC/nginx/unificar.conf;
}
NGX
    cat >"$ETC/php-fpm.conf" <<FPM
; PHP-FPM PRÓPRIO do ensaio (mestre como root, pool como $USUARIO_APP).
[global]
pid = $RUN/php-fpm.pid
error_log = $LOG/php-fpm.log
daemonize = yes
include = $ETC/pool.d/*.conf
FPM
    ok "modelos preenchidos em $ETC (nenhum marcador sobrou)"
}

subir() {
    local recriar=0
    [[ ${1:-} == --recriar-banco ]] && recriar=1
    preparar_usuarios
    msg "Pastas do ensaio em $EB (mesmo desenho de /srv/unificar)"
    install -d -m 0755 "$EB" "$ETC" "$RUN" "$LOG" "$EB/acme" "$EB/sbin" "$EB/backup-comprovante"
    install -d -m 0700 "$EB/tls" "$EB/trabalho" "$EB/restic-cache"
    install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0755 "$RAIZ"
    install -d -o root -g "$USUARIO_APP" -m 0750 "$CONFIG_DIR"
    # Só root lê etc/ (senha do banco e do restic do ensaio): os mestres do
    # Nginx e do FPM leem a configuração como root, antes de trocar de usuário.
    chmod 0700 "$ETC"

    preparar_banco "$recriar"

    msg "Copiando o código como o publicar.sh faria (rsync + publicar.filtro)"
    # Na produção a origem é um clone limpo (o publicar.sh recusa arquivo
    # fora do git). Aqui a origem é a árvore de trabalho, que pode ter de
    # tudo — a primeira revisão achou um dump.rdb do Redis sendo servido
    # pelo ensaio. Arquivo fora do git (não rastreado ou ignorado) não vai.
    local fora_do_git=$RUN/fora-do-git.filtro
    install -d -m 0755 "$RUN"
    git -c safe.directory="$REPO" -C "$REPO" ls-files --others --directory \
        | sed 's#^#- /#' >"$fora_do_git"
    sincronizar_codigo "$REPO" "$RAIZ" --chown="$USUARIO_DEPLOY:$USUARIO_DEPLOY" --exclude-from="$fora_do_git"
    local nao=0 f
    for f in deploy webapp tests install.php .git config/config.php; do
        [[ -e $RAIZ/$f ]] && { aviso "$f foi copiado e não deveria"; nao=1; }
    done
    [[ $nao -eq 0 ]] && ok "deploy/, webapp/, tests/, install.php, .git e config.php ficaram de fora"

    escrever_config

    msg "Permissões (permissoes.sh, o mesmo da produção)"
    UNIFICAR_ENV=/nao-existe BASE="$EB" RAIZ="$RAIZ" CONFIG_DIR="$CONFIG_DIR" SESSOES_DIR="$EB/sessoes" \
        BACKUPS_DIR="$EB/backups" USUARIO_APP="$USUARIO_APP" USUARIO_DEPLOY="$USUARIO_DEPLOY" \
        bash "$VPS/permissoes.sh"

    if [[ ! -f $EB/tls/cert.pem ]]; then
        msg "Certificado autoassinado para $DOMINIO"
        openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=$DOMINIO" \
            -addext "subjectAltName=DNS:$DOMINIO" \
            -keyout "$EB/tls/chave.pem" -out "$EB/tls/cert.pem" 2>/dev/null
        chmod 0600 "$EB/tls/chave.pem"
    fi

    renderizar_tudo
    parar >/dev/null 2>&1 || true
    : >"$LOG/unificar.access.log"

    msg "Subindo PHP-FPM $PHP_VERSAO e Nginx do ensaio"
    "$FPM_BIN" -t -y "$ETC/php-fpm.conf" 2>&1 | tail -1
    "$FPM_BIN" -y "$ETC/php-fpm.conf"
    nginx -t -c "$ETC/nginx/nginx.conf" 2>&1 | tail -1
    nginx -c "$ETC/nginx/nginx.conf"
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        [[ -S $SOCK ]] && break
        sleep 0.3
    done
    ok "no ar: $URL (http em $PORTA_HTTP) — pids $(cat "$RUN/php-fpm.pid") (fpm) e $(cat "$RUN/nginx.pid") (nginx)"
}

parar() {
    local p
    for p in "$RUN/nginx.pid" "$RUN/php-fpm.pid" "$RUN/monitor.pid" "$RUN/webapp.pid" "$RUN/smtp.pid"; do
        if [[ -f $p ]] && kill -0 "$(cat "$p")" 2>/dev/null; then
            kill "$(cat "$p")"
        fi
    done
    sleep 1
    for p in "$RUN/nginx.pid" "$RUN/php-fpm.pid" "$RUN/monitor.pid" "$RUN/webapp.pid" "$RUN/smtp.pid"; do
        rm -f "$p"
    done
    # O endereço do SMTP de teste sai do lo (só se foi o ensaio que o pôs).
    if [[ -f $RUN/smtp-ip ]]; then
        ip addr del "$(cat "$RUN/smtp-ip")/32" dev lo 2>/dev/null || true
        rm -f "$RUN/smtp-ip"
    fi
    ok "Nginx, PHP-FPM, Node, monitor e SMTP de teste do ensaio parados"
}

# ---------------------------------------------------------------------------
# Os mesmos modelos com os valores da PRODUÇÃO (portas 80/443, IPv6, caminhos
# de /srv/unificar e /etc/letsencrypt), só para nginx -t, php-fpm -t e
# systemd-analyze. Nada sobe com isto: é a conferência de que o que o
# provisionar.sh vai gravar no VPS é sintaticamente válido.
validar_producao() {
    local P=$ETC/producao rc=0
    install -d -m 0700 "$P" "$P/systemd" "$P/pool.d"
    msg "Modelos com os valores de PRODUÇÃO (só validação)"
    # O trecho do PHP vai para $P (e não para /etc/nginx/snippets, que não é
    # desta máquina): é a única outra linha, além das "listen", que difere do
    # que o provisionar.sh grava.
    renderizar "$VPS/nginx/unificar-php.conf" "$P/unificar-php.conf" \
        FPM_SOCKET=/run/php/php8.4-fpm-unificar.sock HSTS_SEGUNDOS=31536000 || true
    renderizar "$VPS/nginx/unificar.conf" "$P/site.conf" \
        PORTA_HTTP=80 PORTA_HTTPS=443 ACESSO_DIR=/etc/unificar/nginx-acesso.d \
        LISTEN_HTTP_V6_PADRAO="listen [::]:80 default_server;" LISTEN_HTTPS_V6_PADRAO="listen [::]:443 ssl default_server;" \
        LISTEN_HTTP_V6="listen [::]:80;" LISTEN_HTTPS_V6="listen [::]:443 ssl http2;" \
        DOMINIO=portal.exemplo.com.br DOMINIOS_EXTRAS="www.portal.exemplo.com.br" SUFIXO_PORTA_HTTPS="" \
        LOG_DIR="$P" ACME_RAIZ=/var/www/acme RAIZ=/srv/unificar/portal NGINX_ENTRADA="$P/entrada-php.conf" \
        LOG_FORMATO=unificar_sem_args UPLOADS_MANUTENCAO="# (modo PHP)" MANUTENCAO_DIR=/usr/local/share/unificar/manutencao \
        CERT="$EB/tls/cert.pem" CHAVE="$EB/tls/chave.pem" HSTS_SEGUNDOS=31536000 \
        APP_NOVO="# (app novo desligado: WEBAPP_PUBLICAR=0 no .env — /app/ cai no 404)" || true
    renderizar "$VPS/nginx/unificar-entrada-php.conf" "$P/entrada-php.conf" \
        NGINX_PHP="$P/unificar-php.conf" HSTS_SEGUNDOS=31536000 || true
    renderizar "$VPS/nginx/unificar-entrada-node.conf" "$P/entrada-node.conf" \
        WEBAPP_PORTA=3000 HSTS_SEGUNDOS=31536000 CODIGO_ENDERECOS_ANTIGOS=302 || true
    # O mesmo site com o app novo LIGADO (WEBAPP_PUBLICAR=1): o trecho do
    # proxy para o Node incluído no servidor HTTPS.
    renderizar "$VPS/nginx/unificar-app.conf" "$P/unificar-app.conf" WEBAPP_PORTA=3000 HSTS_SEGUNDOS=31536000 || true
    sed "s|^    # (app novo desligado: WEBAPP_PUBLICAR=0 no .env — /app/ cai no 404)$|    include $P/unificar-app.conf;|" \
        "$P/site.conf" >"$P/site-app.conf"
    grep -q "include $P/unificar-app.conf;" "$P/site-app.conf" || { aviso "não achei a linha do app novo no site"; rc=1; }
    # O site SEM o PHP (etapa 11, PHP_PUBLICAR=0): o app ligado, os pontos de
    # entrada do Node, o log só com o caminho e as pastas antigas da
    # Manutenção negadas — o nginx -t sem nenhum socket do PHP-FPM.
    nginx_modo 0
    sed -e "s#include $P/entrada-php.conf;#include $P/entrada-node.conf;#" \
        -e "s#unificar.access.log unificar_sem_args #unificar.access.log $NGINX_MODO_LOG #" \
        -e "s|^        # (modo PHP)$|        $NGINX_MODO_UPLOADS_MANUTENCAO|" \
        "$P/site-app.conf" >"$P/site-sem-php.conf"
    grep -q "include $P/entrada-node.conf;" "$P/site-sem-php.conf" || { aviso "não achei a entrada no site sem PHP"; rc=1; }
    sed "s#include $ETC/nginx/unificar.conf;#include $P/site-teste.conf;#; s#pid $RUN/nginx.pid;#pid $P/nginx.pid;#" \
        "$ETC/nginx/nginx.conf" >"$P/nginx.conf"
    # O nginx -t abre (bind) as portas de verdade. Para o teste não encostar
    # em 80/443 desta máquina, e porque o contêiner do ensaio não tem IPv6,
    # a cópia testada troca só as linhas "listen"; o resto é o arquivo que
    # vai para o VPS, byte a byte (site.conf e site-app.conf).
    local modo
    for modo in site site-app site-sem-php; do
        sed -E 's/listen 80( |;)/listen 18081\1/; s/listen 443 /listen 18444 /; s/^( *)listen \[::\].*$/\1# (IPv6 fora do teste local)/' \
            "$P/$modo.conf" >"$P/site-teste.conf"
        printf '    nginx -t (%s): ' "$(case $modo in site) echo 'app novo desligado' ;; site-app) echo 'app novo ligado' ;; *) echo 'sem o PHP' ;; esac)"
        nginx -t -c "$P/nginx.conf" 2>&1 | tail -1 || rc=1
    done
    renderizar "$VPS/php-fpm/unificar.conf" "$P/pool.d/unificar.conf" \
        POOL=unificar USUARIO_APP="$USUARIO_APP" USUARIO_WEB="$USUARIO_WEB" \
        FPM_SOCKET="$P/teste.sock" PHP_VERSAO=8.4 FPM_MAX_CHILDREN=24 FPM_LOG_DIR=/var/log \
        FPM_ENV="; (nenhuma variável: o config.php é achado na pasta irmã /srv/unificar/portal-config)" \
        SESSOES_DIR=/var/lib/php/sessoes-unificar RAIZ=/srv/unificar/portal || true
    printf '[global]\npid = %s/fpm.pid\nerror_log = %s/fpm.log\ninclude = %s/pool.d/*.conf\n' "$P" "$P" "$P" >"$P/php-fpm.conf"
    "$FPM_BIN" -t -y "$P/php-fpm.conf" 2>&1 | tail -1 || rc=1
    local u
    for u in unificar-cron.service unificar-cron.timer unificar-backup.service unificar-backup.timer \
             unificar-restic-check.service unificar-restic-check.timer unificar-smoke.service unificar-smoke.timer; do
        # PHP_BIN do ensaio: o verify confere se o executável existe, e o 8.4
        # não está instalado nesta máquina. SMOKE_BIN: o do repositório.
        renderizar "$VPS/systemd/$u" "$P/systemd/$u" \
            USUARIO_APP="$USUARIO_APP" RAIZ=/srv/unificar/portal PHP_BIN="$PHP_BIN" BACKUPS_DIR=/srv/unificar/backups \
            BACKUP_BIN="$EB/sbin/unificar-backup" BACKUP_TRABALHO=/var/lib/unificar/backup-trabalho \
            RESTIC_CACHE=/var/cache/unificar-restic BACKUP_COMPROVANTE_DIR=/var/lib/unificar/backup-comprovante \
            SMOKE_BIN="$VPS/smoke-test.sh" SMOKE_ESTADO_DIR=/var/lib/unificar/smoke DOMINIO=portal.exemplo.com.br \
            WEBAPP_PORTA=3000 ENV_ARQ=/etc/unificar/unificar.env || true
    done
    # As duas raízes do RH com os caminhos de produção (webapp_rh_escrita lê
    # do webapp.env; aqui, um arquivo só com as duas chaves).
    printf 'STORAGE_DIR=/srv/unificar/portal/storage\nUPLOADS_DIR=/srv/unificar/portal/uploads\n' >"$P/rh-pastas.env"
    # As tarefas agendadas do Node com os valores de produção: a unit modelo,
    # o aviso de falha, um timer por tarefa e os complementos (a rede da
    # fila-email com um SMTP de exemplo; a limpeza com as pastas do modo sem
    # PHP, a forma mais longa do complemento). O verify carrega cada instância
    # pelo timer, com os complementos e o OnFailure=.
    webapp_renderizar_tarefas "$VPS/systemd" "$P/systemd" \
        USUARIO_WEBAPP=unificar-webapp WEBAPP_ENV=/etc/unificar/webapp.env WEBAPP_ATUAL=/srv/unificar/webapp/atual \
        NODE_BIN="$(command -v node)" SMTP_REDE=$'# smtp.exemplo.com.br (exemplo)\nIPAddressAllow=192.0.2.25 2001:db8::25' \
        LIMPEZA_ESCRITA='ReadWritePaths=-/srv/unificar/portal/storage/logs -/srv/unificar/backups/tmp' \
        CHAT_ESCRITA='ReadWritePaths=-/srv/unificar/portal/uploads/chat/attachments' \
        RH_ESCRITA="$(webapp_rh_escrita "$P/rh-pastas.env" rotina)" \
        TAREFA_FALHOU_BIN="$EB/sbin/unificar-tarefa-falhou"
    install -m 0755 "$VPS/tarefa-falhou.sh" "$EB/sbin/unificar-tarefa-falhou"
    # A unit do app novo com os valores de produção. NODE_BIN: um node que
    # exista NESTA máquina (o verify confere o executável), como o PHP_BIN.
    # Nos dois modos (webapp_api_escrita e webapp_api_cpu; V15): o de hoje e o
    # sem PHP, cada um num arquivo que o verify carrega.
    local mp
    for mp in php sem-php; do
        renderizar "$VPS/systemd/unificar-webapp.service" "$P/systemd/unificar-webapp-$mp.service" \
            USUARIO_WEBAPP=unificar-webapp WEBAPP_ENV=/etc/unificar/webapp.env WEBAPP_ATUAL=/srv/unificar/webapp/atual \
            NODE_BIN="$(command -v node)" WEBAPP_PORTA=3000 \
            WEBAPP_ESCRITA="$(webapp_api_escrita "$P/rh-pastas.env" "$mp" /srv/unificar/portal/uploads)" \
            WEBAPP_CPU="$(webapp_api_cpu "$mp")" \
            WEBAPP_MEMORIA_ALTA=1G WEBAPP_MEMORIA_MAX=1536M \
            WEBAPP_REDE=$'IPAddressDeny=any\nIPAddressAllow=localhost' || true
    done
    cp "$P/systemd/unificar-webapp-php.service" "$P/systemd/unificar-webapp.service"
    if SYSTEMD_UNIT_PATH="$P/systemd:" systemd-analyze verify "$P"/systemd/*.service "$P"/systemd/*.timer; then
        ok "units de produção sem erro (inclusive unificar-webapp.service)"
    else
        rc=1
    fi
    # Nota de exposição do systemd para a unit do Node (informativa: o
    # sandbox do Chromium impede alguns itens; ver o comentário na unit).
    systemd-analyze security --offline=true "$P/systemd/unificar-webapp.service" 2>/dev/null \
        | grep -E 'Overall exposure level' | sed 's/^/    unificar-webapp.service: /' || true
    systemd-analyze security --offline=true "$P/systemd/unificar-tarefa@.service" 2>/dev/null \
        | grep -E 'Overall exposure level' | sed 's/^/    unificar-tarefa@.service: /' || true
    validar_redis "$P" || rc=1
    validar_apparmor "$P" || rc=1
    # O modelo do webapp.env preenche sem sobrar marcador (o pnpm test confere
    # que o resultado é uma configuração de produção válida).
    renderizar "$VPS/webapp/webapp.env.modelo" "$P/webapp.env" \
        WEBAPP_PORTA=3000 APP_URL=https://portal.exemplo.com.br DB_USUARIO_WEBAPP=unificar_webapp \
        DB_SENHA_WEBAPP=x DB_NOME=portal_unificado REDIS_URL=redis://:x@127.0.0.1:6379 REDIS_PREFIXO=unificar: \
        SESSION_SECRET=x RATE_LIMIT_LOGIN=20 RATE_LIMIT_PUBLICO=120 WEBAPP_ATUAL=/srv/unificar/webapp/atual \
        UPLOADS_DIR=/srv/unificar/portal/uploads STORAGE_DIR=/srv/unificar/portal/storage \
        PW_BROWSERS=/opt/unificar/pw-browsers \
        BACKUP_COMPROVANTE=/var/lib/unificar/backup-comprovante/ultimo.json \
        BACKUP_ESTADO=/var/lib/unificar/backup-comprovante/estado.json \
        SMOKE_ESTADO=/var/lib/unificar/smoke/ultimo.json APP_KEY="" || true
    [[ -s $P/webapp.env ]] && ok "webapp.env.modelo preenchido sem marcador sobrando"
    return $rc
}

# O Redis aceita o unificar.conf? Um redis-server descartável numa porta alta,
# com o arquivo de produção: responde com a senha, recusa sem ela, e os
# valores valem.
validar_redis() {
    local P=$1 senha rc=0
    msg "Redis lê o redis/unificar.conf (redis-server descartável na porta 16399)"
    senha=$(openssl rand -hex 16)
    renderizar "$VPS/redis/unificar.conf" "$P/redis-unificar.conf" REDIS_SENHA="$senha" || true
    redis-server "$P/redis-unificar.conf" --port 16399 --daemonize yes --dir "$P" \
        --pidfile "$P/redis.pid" --logfile "$P/redis.log" --save '' || { aviso "redis-server recusou o arquivo"; return 1; }
    local i
    for i in 1 2 3 4 5 6 7 8 9 10; do [[ -s $P/redis.pid ]] && break; sleep 0.3; done
    if REDISCLI_AUTH=$senha redis-cli -p 16399 ping 2>/dev/null | grep -q PONG; then ok "PONG com a senha"; else aviso "sem PONG com a senha"; rc=1; fi
    if redis-cli -p 16399 ping 2>&1 | grep -q NOAUTH; then ok "sem a senha: NOAUTH"; else aviso "respondeu sem senha"; rc=1; fi
    local politica
    politica=$(REDISCLI_AUTH=$senha redis-cli -p 16399 config get maxmemory-policy 2>/dev/null | tail -1)
    if [[ $politica == noeviction ]]; then ok "maxmemory-policy noeviction"; else aviso "maxmemory-policy: $politica"; rc=1; fi
    if REDISCLI_AUTH=$senha redis-cli -p 16399 config set dir /tmp 2>&1 | grep -qi 'protected'; then
        ok "CONFIG SET dir recusado (enable-protected-configs no)"
    else
        aviso "CONFIG SET dir não foi recusado"; rc=1
    fi
    # parte (c) do RH, revisão 2 (seg2-01): sem OBJECT (IDLETIME) nem MONITOR.
    local cmd
    for cmd in "object idletime x" "monitor"; do
        # shellcheck disable=SC2086 # o comando e os argumentos, separados de propósito
        if REDISCLI_AUTH=$senha timeout 3 redis-cli -p 16399 $cmd 2>&1 | grep -qi 'unknown command'; then
            ok "${cmd%% *} desligado (rename-command)"
        else
            aviso "${cmd%% *} ainda responde"; rc=1
        fi
    done
    REDISCLI_AUTH=$senha redis-cli -p 16399 shutdown nosave >/dev/null 2>&1 || true
    return $rc
}

# O perfil AppArmor do Chromium: se esta máquina tem o apparmor_parser, ele
# compila o perfil sem carregar no kernel (-Q -K). Sem o parser, só avisa.
validar_apparmor() {
    local P=$1
    msg "Perfil AppArmor do Chromium (apparmor/unificar-chromium)"
    renderizar "$VPS/apparmor/unificar-chromium" "$P/apparmor-unificar-chromium" PW_BROWSERS=/opt/unificar/pw-browsers || true
    if command -v apparmor_parser >/dev/null; then
        if apparmor_parser -Q -K -T "$P/apparmor-unificar-chromium"; then
            ok "apparmor_parser aceitou o perfil (compilado, não carregado)"
        else
            aviso "apparmor_parser recusou o perfil"; return 1
        fi
    else
        aviso "apparmor_parser não está nesta máquina: perfil não compilado (o provisionar.sh compila e carrega no VPS)"
    fi
}

validar() {
    local rc=0
    validar_producao || rc=1
    msg "nginx -t"
    nginx -t -c "$ETC/nginx/nginx.conf" || rc=1
    msg "php-fpm$PHP_VERSAO -t"
    "$FPM_BIN" -t -y "$ETC/php-fpm.conf" || rc=1
    msg "systemd-analyze verify (units preenchidas)"
    if command -v systemd-analyze >/dev/null; then
        # SYSTEMD_UNIT_PATH: o timer acha o service ao lado; ":" no fim mantém
        # o caminho padrão (para mariadb.service, network-online.target...).
        if SYSTEMD_UNIT_PATH="$ETC/systemd:" systemd-analyze verify "$ETC"/systemd/*.service "$ETC"/systemd/*.timer; then
            ok "units sem erro"
        else
            rc=1
        fi
    else
        aviso "systemd-analyze não disponível"
    fi
    msg "visudo -c (sudoers do deploy)"
    visudo -cf "$ETC/sudoers.d/unificar-deploy" || rc=1
    msg "MariaDB lê o 50-unificar.cnf (mariadbd --help com o arquivo)"
    if /usr/sbin/mariadbd --defaults-file="$ETC/outros/50-unificar.cnf" --user=mysql --verbose --help 2>&1 \
        | grep -qE '^collation-server +utf8mb4_unicode_ci'; then
        ok "aceito por $(/usr/sbin/mariadbd --version | awk '{print $3}'), colação utf8mb4_unicode_ci"
    else
        aviso "o mariadbd recusou o 50-unificar.cnf"; rc=1
    fi
    msg "apt lê o 52unificar-unattended-upgrades"
    if apt-config -c "$ETC/outros/52unificar-unattended-upgrades" dump 2>/dev/null | grep -q 'LP-PPA-ondrej-php'; then
        ok "Origins-Pattern com o PPA do PHP"
    else
        aviso "apt-config não leu o arquivo"; rc=1
    fi
    msg "shellcheck em todos os .sh de deploy/vps"
    if LC_ALL=C.UTF-8 shellcheck -x "$VPS"/*.sh "$VPS"/ensaio/*.sh "$VPS"/lib/*.sh; then
        ok "shellcheck sem avisos"
    else
        rc=1
    fi
    return $rc
}

testar() {
    local rc=0
    [[ -S $SOCK ]] || erro "o ensaio não está no ar (rode: $0 subir)"
    msg "smoke-test.sh contra $URL"
    # O resultado da rodada com --raiz (o que o checkup do app mostra) fica
    # na pasta do ensaio, nunca no /var/lib da máquina.
    SMOKE_ESTADO=$EB/smoke/ultimo.json UNIFICAR_ENV=/nao-existe \
        bash "$VPS/smoke-test.sh" --ip 127.0.0.1 -k --http-base "http://$DOMINIO:$PORTA_HTTP" \
        --raiz "$RAIZ" --log-acesso "$LOG/unificar.access.log" "$URL" || rc=1

    msg "teste.php plantado em uploads/ (à mão, além do smoke-test)"
    printf '%s\n' '<?php echo "EXECUTOU-" . (6 * 7);' >"$RAIZ/uploads/teste.php"
    local cod corpo
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o "$RUN/teste.out" \
          -w '%{http_code}' "$URL/uploads/teste.php" || true)
    corpo=$(head -c 200 "$RUN/teste.out" | tr -d '\n')
    rm -f "$RAIZ/uploads/teste.php" "$RUN/teste.out"
    if [[ ($cod == 403 || $cod == 404) && $corpo != *EXECUTOU-42* && $corpo != *"<?php"* ]]; then
        ok "GET /uploads/teste.php → HTTP $cod; não executou e não entregou o fonte"
    else
        aviso "GET /uploads/teste.php → HTTP $cod, corpo: $corpo"; rc=1
    fi

    msg "Login como admin e telas dos módulos (conferir-telas.sh)"
    UNIFICAR_SENHA='Admin@12345' bash "$VPS/conferir-telas.sh" --ip 127.0.0.1 -k \
        --log-php "$RAIZ/storage/logs/php_errors.log" "$URL" || rc=1

    testar_denuncia_error_log || rc=1
    testar_restricao_rede || rc=1
    return $rc
}

# Restrição de rede do VPS de testes (docs/ambiente-de-testes.md §5, item 6):
# um arquivo da TI na pasta incluída pelo site (no VPS,
# /etc/unificar/nginx-acesso.d) tem de valer para o portal, inclusive para
# quem já sabe a senha das contas de teste, e tem de SOBREVIVER a um novo
# provisionamento, que regrava o arquivo do site a partir do modelo (antes
# desta pasta, uma linha "allow" posta no site sumia na rodada seguinte).
# O cliente "de fora" é o mesmo curl saindo por 127.0.0.2 (--interface): o
# Nginx vê outro endereço de origem, como veria o IP de alguém na internet.
testar_restricao_rede() {
    local rc=0 arq=$ACESSO_DIR/90-ensaio.conf senhas=$RUN/acesso-ensaio.senhas cod
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}')
    recarregar() { nginx -t -c "$ETC/nginx/nginx.conf" >/dev/null 2>&1 && kill -HUP "$(cat "$RUN/nginx.pid")" && sleep 1; }
    msg "Restrição de rede da TI (allow/deny e senha básica) sobrevive ao provisionamento"

    cod=$("${c[@]}" --interface 127.0.0.2 "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 200 ]]; then ok "sem arquivo da TI: 127.0.0.2 entra (HTTP $cod), como na produção"
    else aviso "sem arquivo da TI, 127.0.0.2 recebeu HTTP $cod (esperado 200)"; rc=1; fi

    printf '%s\n' '# ensaio: só a máquina (no VPS: o IP de saída do hospital)' \
        'allow 127.0.0.1;' 'allow ::1;' 'deny all;' >"$arq"
    # O provisionamento roda de novo (como o --somente webapp,nginx do README
    # §20): o site é regravado do modelo. A restrição tem de continuar. O app
    # novo, se o "webapp" já o pôs no site, continua (como WEBAPP_PUBLICAR=1).
    local app=""
    grep -qF "include $ETC/nginx/unificar-app.conf;" "$ETC/nginx/unificar.conf" 2>/dev/null \
        && app="include $ETC/nginx/unificar-app.conf;"
    APP_NOVO_ENSAIO=$app renderizar_tudo >/dev/null 2>&1 || true
    recarregar || { aviso "nginx -t recusou o site com o arquivo de restrição"; rc=1; }
    cod=$("${c[@]}" --interface 127.0.0.2 "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 403 ]]; then ok "allow/deny, depois de regravar o site: 127.0.0.2 recusado (HTTP $cod)"
    else aviso "allow/deny depois de regravar o site: 127.0.0.2 recebeu HTTP $cod (esperado 403)"; rc=1; fi
    cod=$("${c[@]}" --interface 127.0.0.2 "$URL/assets/core/app.css" || true)
    if [[ $cod == 403 ]]; then ok "allow/deny vale também para os arquivos estáticos (HTTP $cod)"
    else aviso "allow/deny: /assets/core/app.css de 127.0.0.2 recebeu HTTP $cod (esperado 403)"; rc=1; fi
    cod=$("${c[@]}" "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 200 ]]; then ok "allow/deny: 127.0.0.1 (a lista) entra (HTTP $cod)"
    else aviso "allow/deny: 127.0.0.1 recebeu HTTP $cod (esperado 200)"; rc=1; fi

    # Senha básica na frente, com a máquina isenta (o smoke-test e o
    # conferir-telas rodam no próprio servidor).
    (umask 027; printf 'testes:%s\n' "$(openssl passwd -apr1 'Ensaio-Basica-1')" >"$senhas")
    chgrp "$USUARIO_WEB" "$senhas"
    printf '%s\n' 'satisfy any;' 'allow 127.0.0.1;' 'allow ::1;' 'deny all;' \
        'auth_basic "Portal de testes";' "auth_basic_user_file $senhas;" >"$arq"
    recarregar || { aviso "nginx -t recusou o site com a senha básica"; rc=1; }
    cod=$("${c[@]}" --interface 127.0.0.2 "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 401 ]]; then ok "senha básica: 127.0.0.2 sem a senha recebe HTTP $cod"
    else aviso "senha básica: 127.0.0.2 sem a senha recebeu HTTP $cod (esperado 401)"; rc=1; fi
    cod=$("${c[@]}" --interface 127.0.0.2 -u 'testes:Ensaio-Basica-1' "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 200 ]]; then ok "senha básica: 127.0.0.2 com a senha entra (HTTP $cod)"
    else aviso "senha básica: 127.0.0.2 com a senha recebeu HTTP $cod (esperado 200)"; rc=1; fi

    rm -f "$arq" "$senhas"
    recarregar || true
    cod=$("${c[@]}" --interface 127.0.0.2 "$URL/index.php?m=auth&a=login" || true)
    if [[ $cod == 200 ]]; then ok "arquivo apagado: volta ao normal (HTTP $cod)"
    else aviso "arquivo apagado: 127.0.0.2 recebeu HTTP $cod (esperado 200)"; rc=1; fi
    return $rc
}

# O error_log do Nginx grava IP e a requisição inteira quando há erro, e não
# aceita condição como o access_log. O site desvia o canal de denúncias para
# um bloco com error_log /dev/null (ver nginx/unificar.conf). Aqui se PROVOCA
# o erro de verdade, nas duas formas que mais acontecem: o 413 de quem anexa
# um arquivo grande demais, e o 502 de quando o PHP-FPM está fora (este
# teste derruba o FPM do ensaio e o sobe de novo no fim).
testar_denuncia_error_log() {
    local rc=0 elog=$LOG/unificar.error.log m corpo novo
    msg "Canal de denúncias fora do error_log do Nginx (413 e 502 provocados)"
    m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    local antes
    antes=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}')
    # Corpo de 56 MB, esparso (não ocupa disco): passa do client_max_body_size.
    corpo=$RUN/corpo-grande.bin
    truncate -s 56M "$corpo"
    local cod
    cod=$("${c[@]}" --data-binary "@$corpo" "$URL/index.php?m=rh&page=complaints&action=store&marca=den-$m" || true)
    printf '    413 no envio da denúncia: HTTP %s\n' "$cod"
    cod=$("${c[@]}" --data-binary "@$corpo" "$URL/index.php?m=rh&page=employees&marca=ctl-$m" || true)
    printf '    413 numa tela comum (controle): HTTP %s\n' "$cod"
    rm -f "$corpo"

    kill "$(cat "$RUN/php-fpm.pid")" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -S $SOCK ]] || break; sleep 0.3; done
    local u
    for u in "index.php?m=rh&page=complaint_track&protocol=DEN-X&key=chave-$m&marca=den-$m" \
             "?m=rh&page=my&tab=denuncias&marca=den-$m" \
             "index.php?m=rh&p%61ge=complaint%5Ftrack&marca=den-$m" \
             "index.php?m=rh&page=complaints&action=receipt&marca=den-$m"; do
        cod=$("${c[@]}" "$URL/$u" || true)
        printf '    502 com o FPM fora, %s: HTTP %s\n' "${u%%&marca=*}" "$cod"
    done
    cod=$("${c[@]}" "$URL/index.php?m=rh&page=dashboard&marca=ctl-$m" || true)
    printf '    502 numa tela comum (controle): HTTP %s\n' "$cod"
    "$FPM_BIN" -y "$ETC/php-fpm.conf"
    for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -S $SOCK ]] && break; sleep 0.3; done

    novo=$(tail -c +"$((antes + 1))" "$elog" 2>/dev/null || true)
    if [[ $(grep -c "ctl-$m" <<<"$novo") -ge 2 ]]; then
        ok "o 413 e o 502 da tela comum ESTÃO no error_log (o log certo está sendo lido)"
    else
        aviso "os controles não apareceram no error_log: o teste não prova nada"; rc=1
    fi
    if grep -qE "den-$m|complaint|denuncia|chave-$m" <<<"$novo"; then
        aviso "uma requisição do canal de denúncias apareceu no error_log:"
        grep -E "den-$m|complaint|denuncia|chave-$m" <<<"$novo" | sed 's/^/      /' >&2
        rc=1
    else
        ok "nenhuma das requisições do canal (413 e 502) foi para o error_log"
    fi
    if [[ -S $SOCK ]]; then ok "PHP-FPM do ensaio de volta"; else aviso "o PHP-FPM do ensaio não voltou"; rc=1; fi
    return $rc
}

# executar_na_caixa UNIT USUARIO RW_EXTRA -- comando...
#
# Imita o essencial do sandbox da unit, sem systemd: num namespace de
# montagem próprio, o sistema de arquivos inteiro fica SOMENTE LEITURA
# (ProtectSystem=strict), menos as ReadWritePaths LIDAS DA PRÓPRIA UNIT
# preenchida; /tmp vira privado (PrivateTmp); o processo roda sem poder
# ganhar privilégio (NoNewPrivileges), com o usuário e a umask da unit. Se o
# cron precisasse gravar em algum lugar fora da lista, é aqui que falharia.
executar_na_caixa() {
    local unit=$1 usuario=$2
    shift 2
    local extra=()
    while [[ $1 != -- ]]; do extra+=("$1"); shift; done
    shift
    local rw=() linha p
    while IFS= read -r linha; do
        for p in ${linha#ReadWritePaths=}; do
            rw+=("${p#-}")
        done
    done < <(grep '^ReadWritePaths=' "$ETC/systemd/$unit")
    rw+=("${extra[@]}")
    local umask_unit dir_trab
    umask_unit=$(grep '^UMask=' "$ETC/systemd/$unit" | cut -d= -f2)
    dir_trab=$(grep '^WorkingDirectory=' "$ETC/systemd/$unit" | cut -d= -f2 || true)
    printf '    caixa: somente leitura, menos: %s\n' "${rw[*]}"
    unshare -m -- bash -s -- "$usuario" "${umask_unit:-0022}" "${dir_trab:-/}" "${#rw[@]}" "${rw[@]}" "$@" <<'CAIXA'
set -euo pipefail
usuario=$1 umask_unit=$2 dir_trab=$3 n=$4
shift 4
rw=("${@:1:$n}")
shift "$n"
mount --make-rprivate /
for p in "${rw[@]}"; do
    [[ -d $p ]] && mount --bind "$p" "$p"
done
mount -t tmpfs -o mode=1777,size=256m tmpfs /tmp
mount -o remount,bind,ro /
# Prova de que a caixa está fechada: gravar fora da lista TEM de falhar.
if touch /var/tmp/.teste-caixa-$$ 2>/dev/null; then
    rm -f /var/tmp/.teste-caixa-$$
    echo "    ERRO: a caixa não ficou somente leitura" >&2
    exit 97
fi
cd "$dir_trab"
umask "$umask_unit"
if [[ $usuario == root ]]; then
    exec setpriv --no-new-privs -- "$@"
fi
exec setpriv --reuid="$usuario" --regid="$usuario" --init-groups --no-new-privs -- "$@"
CAIXA
}

cron() {
    local unit=$ETC/systemd/unificar-cron.service
    [[ -f $unit ]] || erro "rode '$0 subir' antes"
    local cmd
    cmd=$(grep '^ExecStart=' "$unit" | cut -d= -f2-)
    msg "Cron: o ExecStart da unit, como $USUARIO_APP, dentro da caixa"
    printf '    ExecStart=%s\n' "$cmd"
    local antes depois saida rc=0
    antes=$(mariadb -N -B -e "SELECT setting_value FROM settings WHERE setting_key='cron.last_run_at'" "$DB" 2>/dev/null || true)
    # shellcheck disable=SC2086  # o ExecStart é dividido em palavras, como o systemd faz
    saida=$(executar_na_caixa unificar-cron.service "$USUARIO_APP" -- $cmd 2>&1) || rc=$?
    printf '%s\n' "$saida" | sed 's/^/      /'
    depois=$(mariadb -N -B -e "SELECT setting_value FROM settings WHERE setting_key='cron.last_run_at'" "$DB" 2>/dev/null || true)
    if [[ $rc -eq 0 ]]; then ok "saiu com código 0"; else aviso "saiu com código $rc"; fi
    if [[ -n $depois && $depois != "$antes" ]]; then ok "cron.last_run_at gravado: $depois"; else aviso "cron.last_run_at não mudou (${antes:-vazio})"; rc=1; fi
    local m
    for m in rh manutencao documentos; do
        if grep -q "^\[$m\] executando" <<<"$saida" && ! grep -q "^\[$m\] ERRO" <<<"$saida"; then
            ok "módulo $m rodou (subprocesso isolado)"
        else
            aviso "módulo $m não rodou limpo"; rc=1
        fi
    done
    if grep -q 'AVISO: este servidor não permite abrir subprocesso' <<<"$saida"; then
        aviso "o cron ficou sem isolamento de processo"; rc=1
    fi
    local trava=$RAIZ/storage/cron.lock
    if [[ -f $trava ]]; then
        ok "trava $(stat -c '%n %U:%G %a' "$trava")"
    else
        aviso "a trava storage/cron.lock não foi criada"; rc=1
    fi
    msg "Segunda execução ao mesmo tempo: a trava (flock) precisa barrar"
    (
        exec 8>"$trava"
        flock 8
        # shellcheck disable=SC2086
        runuser -u "$USUARIO_APP" -- $cmd 2>&1 | tail -1 | sed 's/^/      /'
    )
    return $rc
}

backup() {
    local envarq=$ETC/unificar.env senha=$ETC/restic.senha
    [[ -s $senha ]] || (umask 077; openssl rand -base64 48 >"$senha")
    install -d -m 0755 "$RUN/monitor"
    : >"$RUN/monitor/ping-ensaio"
    if [[ ! -f $RUN/monitor.pid ]] || ! kill -0 "$(cat "$RUN/monitor.pid")" 2>/dev/null; then
        (cd "$RUN/monitor" && exec python3 -m http.server 18099 --bind 127.0.0.1 >"$LOG/monitor.log" 2>&1) &
        echo $! >"$RUN/monitor.pid"
        sleep 1
    fi
    (umask 077; cat >"$envarq" <<ENV
# .env do ENSAIO (mesmas chaves do .env.example da produção)
DOMINIO=$DOMINIO
BASE=$EB
RAIZ=$RAIZ
CONFIG_DIR=$CONFIG_DIR
DB_NOME=$DB
RESTIC_REPOSITORY=$EB/restic-repo
RESTIC_PASSWORD_FILE=$senha
RESTIC_HOST=unificar-ensaio
RESTIC_CACHE_DIR=$EB/restic-cache
BACKUP_TRABALHO=$EB/trabalho
PHP_BIN=$PHP_BIN
MONITOR_URL=http://127.0.0.1:18099/ping-ensaio
BACKUP_COMPROVANTE=$EB/backup-comprovante/ultimo.json
PHP_PUBLICAR=$PHP_PUBLICAR_ENSAIO
WEBAPP_ENV=$ETC/webapp.env
ENV
    )
    chown root:root "$envarq"
    # Arquivos de mentira nas pastas de dados, para a restauração ter o que
    # conferir além do banco (um público, dois privados), do dono do modo.
    local dono=$USUARIO_APP
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] && dono=$USUARIO_WEBAPP
    install -d -o "$dono" -g "$dono" -m 0750 "$RAIZ/storage/uploads/rh/documents"
    head -c 4096 /dev/urandom >"$RAIZ/storage/uploads/rh/documents/ensaio-atestado.pdf"
    head -c 2048 /dev/urandom >"$RAIZ/uploads/chat/attachments/ensaio-anexo.bin"
    head -c 1024 /dev/urandom >"$RAIZ/uploads/branding/ensaio-logo.png"
    chown "$dono:$dono" "$RAIZ/storage/uploads/rh/documents/ensaio-atestado.pdf" \
        "$RAIZ/uploads/chat/attachments/ensaio-anexo.bin" "$RAIZ/uploads/branding/ensaio-logo.png"
    local rc=0
    msg "backup.sh (dentro da caixa da unificar-backup.service + o repositório local)"
    install -d -m 0700 "$EB/restic-repo"
    UNIFICAR_ENV=$envarq UNIFICAR_LIB=$VPS/lib/comum.sh \
        executar_na_caixa unificar-backup.service root "$EB/restic-repo" -- \
        /usr/bin/env UNIFICAR_ENV="$envarq" UNIFICAR_LIB="$VPS/lib/comum.sh" "$EB/sbin/unificar-backup" >"$LOG/backup-1.log" 2>&1 || rc=1
    cat "$LOG/backup-1.log"
    if [[ $PHP_PUBLICAR_ENSAIO == 0 ]]; then
        # O modo sem PHP (V20, DV19): o aviso do cofre, o snapshot sem o
        # webapp.env e o dump do trabalho 0600 (o backup.sh roda com umask 077).
        msg "backup no modo sem PHP: o webapp.env fora da cópia externa"
        if grep -q 'modo sem PHP: o /etc/unificar/webapp.env' "$LOG/backup-1.log"; then ok "o backup avisa que o webapp.env vive no cofre"; else aviso "o backup no modo sem PHP não deu o aviso do webapp.env"; rc=1; fi
        if RESTIC_REPOSITORY=$EB/restic-repo RESTIC_PASSWORD_FILE=$senha RESTIC_CACHE_DIR=$EB/restic-cache restic ls latest 2>/dev/null | grep -q 'webapp\.env'; then
            aviso "o snapshot tem um webapp.env"; rc=1
        else
            ok "o snapshot não tem o webapp.env (APP_KEY e SESSION_SECRET ficam no cofre)"
        fi
        local modo_dump
        modo_dump=$(RESTIC_REPOSITORY=$EB/restic-repo RESTIC_PASSWORD_FILE=$senha RESTIC_CACHE_DIR=$EB/restic-cache \
            restic ls --long latest 2>/dev/null | awk -v a="/banco/$DB.sql" 'index($0, a) { print $1; exit }')
        if [[ $modo_dump == -rw------- ]]; then ok "o dump do banco no snapshot: $modo_dump (0600)"; else aviso "o dump do banco no snapshot: '${modo_dump:-ausente}' (esperado -rw-------)"; rc=1; fi
    fi
    msg "Segundo backup (incremental: quase nada novo sobe)"
    UNIFICAR_ENV=$envarq UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-backup" 2>&1 | grep -E 'Added to the repo|snapshot .* saved|concluído' | sed 's/^/      /' || rc=1
    if grep -q 'GET /ping-ensaio ' "$LOG/monitor.log"; then ok "o monitoramento recebeu o ping"; else aviso "o ping de monitoramento não chegou"; rc=1; fi
    # O comprovante do backup do dia (a limpeza do Node só apaga diante dele):
    # gravado de dentro da caixa da unit, com a data de hoje em São Paulo.
    local comp=$EB/backup-comprovante/ultimo.json
    if [[ -f $comp ]] && grep -qE "^\{\"fim\":\"$(TZ=America/Sao_Paulo date +%F) [0-9:]{8}\",\"snapshot\":\"[0-9a-f]{8,64}\"\}$" "$comp" \
        && [[ $(stat -c '%a' "$comp") == 644 ]]; then
        ok "comprovante do backup do dia: $(cat "$comp") (0644)"
    else
        aviso "comprovante do backup do dia ausente ou fora do formato: $(cat "$comp" 2>/dev/null || echo nenhum)"; rc=1
    fi
    msg "backup.sh --conferir (restic check)"
    UNIFICAR_ENV=$envarq UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-backup" --conferir || rc=1
    UNIFICAR_ENV=$envarq UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-backup" --listar || rc=1
    msg "restaurar-ensaio.sh (banco e pasta de ensaio, contagens por tabela)"
    UNIFICAR_ENV=$envarq UNIFICAR_LIB=$VPS/lib/comum.sh bash "$VPS/restaurar-ensaio.sh" \
        --banco unificar_vps_restauro_ensaio --pasta "$EB-restauro" || rc=1
    return $rc
}

# O publicar.sh de verdade, em --simular, como o usuário de deploy: fetch,
# checkout, php -l em todos os .php e o rsync em modo de ensaio contra a
# pasta servida. Os passos com sudo/systemctl ficam de fora (não há systemd
# aqui), mas são os mesmos comandos que o sudoers validado acima libera.
publicar() {
    # "sem-php" (V19, depois do subcomando virada): PHP=0 no publicar.conf e o
    # php do PATH e o PHP_BIN trocados por um alarme que só anota se for
    # chamado — o modo sem PHP não pode abrir nenhum processo do PHP.
    local modo=${1:-php}
    # shellcheck disable=SC2031  # o PATH mudado em outro subshell não é este
    local clone=$EB/repo conf=$EB/publicar.conf php_conf=$PHP_BIN caminho=$PATH alarme=$RUN/sem-php-bin
    # O publicar.sh, a lib e o filtro instalado são lidos do repositório pelo
    # deploy — conferido antes de qualquer passo que apague ou crie (carga-05).
    conferir_leitura "$USUARIO_DEPLOY" "$VPS/publicar.sh" "$VPS/lib/webapp.sh" "$VPS/publicar.filtro"
    if [[ $modo == sem-php ]]; then
        rm -rf -- "$alarme"; install -d -m 0755 "$alarme"
        : >"$RUN/php-chamado"; chmod 0666 "$RUN/php-chamado"
        local nome
        for nome in php "php$PHP_VERSAO" php8.4 php8.3; do
            printf '#!/bin/sh
echo "%s $*" >>%q
exit 1
' "$nome" "$RUN/php-chamado" >"$alarme/$nome"
            chmod 0755 "$alarme/$nome"
        done
        php_conf=$alarme/php
        # shellcheck disable=SC2031
        caminho=$alarme:$PATH
    fi
    msg "Clone do repositório em $clone (como no VPS: $USUARIO_DEPLOY é o dono)"
    rm -rf -- "$clone" "$EB/origem.git"
    # "origin" é um espelho nu do repositório, do deploy — como o GitHub
    # seria no VPS (o git recusa buscar de um repositório de outro dono).
    git clone --quiet --bare --no-hardlinks "$REPO" "$EB/origem.git"
    git clone --quiet --no-hardlinks "$EB/origem.git" "$clone"
    # deploy/vps ainda pode não estar commitado no repositório de origem:
    # copia o da árvore de trabalho e faz um commit LOCAL, só no clone.
    rsync -a --delete "$REPO/deploy/" "$clone/deploy/"
    git -C "$clone" add -A deploy
    if [[ -n $(git -C "$clone" status --porcelain -- deploy) ]]; then
        git -C "$clone" -c user.name=ensaio -c user.email=ensaio@ensaio.test -c commit.gpgsign=false \
            commit --quiet -m "ensaio: deploy/vps da árvore de trabalho"
    fi
    local alvo
    alvo=$(git -C "$clone" rev-parse HEAD)
    git -C "$clone" push --quiet origin "HEAD:refs/heads/ensaio"
    chown -R "$USUARIO_DEPLOY:$USUARIO_DEPLOY" "$clone" "$EB/origem.git"
    cat >"$conf" <<CONF
BASE=$EB
RAIZ=$RAIZ
REPO=$clone
RAMO=main
DOMINIO=$DOMINIO:$PORTA_HTTPS
PHP_VERSAO=$PHP_VERSAO
PHP_BIN=$php_conf
USUARIO_APP=$USUARIO_APP
USUARIO_DEPLOY=$USUARIO_DEPLOY
# O app novo ligado, como no VPS com WEBAPP_PUBLICAR=1: a simulação passa
# pelo passo 2b (build) e diz o que faria.
WEBAPP=1
PHP=$([[ $modo == sem-php ]] && echo 0 || echo 1)
WEBAPP_BASE=$WEBAPP_BASE
WEBAPP_PORTA=$WEBAPP_PORTA
NODE_DIR=$NODE_DIR
PNPM_CJS=$PNPM_CJS
PW_BROWSERS=$PW_BROWSERS
CONF
    chmod 0644 "$conf"
    msg "unificar-publicar --simular --ref ${alvo:0:7} (como $USUARIO_DEPLOY; modo $modo)"
    if [[ $modo == sem-php ]]; then
        local saida_pub rc_pub=0
        saida_pub=$(sudo -u "$USUARIO_DEPLOY" env PATH="$caminho" UNIFICAR_PUBLICAR_CONF="$conf" \
            HOME="$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)" UNIFICAR_WEBAPP_LIB="$VPS/lib/webapp.sh" \
            bash "$VPS/publicar.sh" --simular --ref "$alvo" 2>&1) || rc_pub=$?
        printf '%s\n' "$saida_pub" | grep -E 'Modo SEM PHP|^ +[0-9]+b?\. |Nada foi alterado' | sed 's/^ */    /'
        if [[ $rc_pub -ne 0 ]]; then
            printf '%s\n' "$saida_pub" | tail -5 | sed 's/^/    /'; aviso "publicar --simular no modo sem PHP saiu com $rc_pub"; return 1
        fi
        if [[ -s $RUN/php-chamado ]]; then
            aviso "o publicar no modo sem PHP chamou o PHP: $(head -3 "$RUN/php-chamado" | tr '\n' ';')"; return 1
        fi
        ok "nenhum processo do PHP (o alarme no PATH e no PHP_BIN não foi chamado)"
        # Só a lista dos passos (a linha do modo diz "sem php -l" e "sem reload").
        local passos_pub
        passos_pub=$(grep -E '^ +[0-9]+b?\. ' <<<"$saida_pub" || true)
        if grep -q 'unificar-backup --dump-publicar' <<<"$passos_pub" && grep -q 'unificar-migrar --aplicar' <<<"$passos_pub" \
            && ! grep -qiE 'php -l|migrate\.php|backup\.php|php[0-9.]*-fpm' <<<"$passos_pub"; then
            ok "os passos do modo sem PHP: dump 0600 pelo unificar-backup, migrações pelo unificar-migrar, sem php -l nem reload do FPM"
        else
            aviso "os passos do publicar no modo sem PHP não são os esperados"; return 1
        fi
        return 0
    fi
    sudo -u "$USUARIO_DEPLOY" env UNIFICAR_PUBLICAR_CONF="$conf" HOME="$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)" \
        UNIFICAR_WEBAPP_LIB="$VPS/lib/webapp.sh" bash "$VPS/publicar.sh" --simular --ref "$alvo"
    # O primeiro deploy leva a versão da hospedagem, que pode ser anterior a
    # deploy/vps: o publicar.sh tem de cair no filtro instalado.
    local antigo
    antigo=$(git -c safe.directory="$clone" -C "$clone" log --format=%H -1 -- index.php)
    if [[ -n $antigo ]] && ! git -c safe.directory="$clone" -C "$clone" cat-file -e "$antigo:deploy/vps/publicar.filtro" 2>/dev/null; then
        msg "unificar-publicar --simular --ref ${antigo:0:7} (commit SEM deploy/vps)"
        sudo -u "$USUARIO_DEPLOY" env UNIFICAR_PUBLICAR_CONF="$conf" UNIFICAR_LIB_DIR="$VPS" \
            UNIFICAR_WEBAPP_LIB="$VPS/lib/webapp.sh" HOME="$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)" \
            bash "$VPS/publicar.sh" --simular --ref "$antigo"
    fi
}

# ---------------------------------------------------------------------------
# App novo: o que o provisionar.sh (etapa webapp) e o publicar.sh fazem no
# VPS, com as MESMAS funções (lib/webapp.sh) e os MESMOS modelos, nas pastas
# do ensaio. Sem systemd aqui: o Node roda na imitação da caixa da unit
# (subir_node_na_caixa), lendo dela o usuário, as ReadWritePaths, a UMask,
# o EnvironmentFile e o ExecStart.

# subir_node_na_caixa — o ExecStart da unificar-webapp.service preenchida,
# em segundo plano, como o systemd o rodaria:
#  - namespace de montagem próprio com a raiz SOMENTE LEITURA, menos as
#    ReadWritePaths da unit (ProtectSystem=strict);
#  - /tmp e /var/tmp próprios (PrivateTmp); /home e /root vazios (ProtectHome);
#  - o EnvironmentFile lido como root, ANTES de trocar de usuário, e o
#    ambiente limpo (env -i), como o systemd entrega;
#  - o usuário da unit, sem poder ganhar privilégio (NoNewPrivileges) e sem
#    nenhuma capability (CapabilityBoundingSet= vazio).
# O PID gravado é o do próprio Node (cada passo faz exec do seguinte).
subir_node_na_caixa() {
    local unit=$ETC/systemd/unificar-webapp.service
    [[ -f $unit ]] || erro "rode '$0 webapp' antes"
    local rw=() linha p usuario dir_trab umask_unit envarq exec_start
    while IFS= read -r linha; do
        for p in ${linha#ReadWritePaths=}; do rw+=("${p#-}"); done
    done < <(grep '^ReadWritePaths=' "$unit")
    usuario=$(grep '^User=' "$unit" | cut -d= -f2)
    dir_trab=$(grep '^WorkingDirectory=' "$unit" | cut -d= -f2-)
    umask_unit=$(grep '^UMask=' "$unit" | cut -d= -f2)
    envarq=$(grep '^EnvironmentFile=' "$unit" | cut -d= -f2-)
    exec_start=$(grep '^ExecStart=' "$unit" | cut -d= -f2-)
    : >"$LOG/webapp.log"
    chmod 0600 "$LOG/webapp.log"
    # shellcheck disable=SC2086  # o ExecStart é dividido em palavras, como o systemd faz
    (
        exec unshare -m -- bash -s -- "$usuario" "$umask_unit" "$dir_trab" "$envarq" "${#rw[@]}" "${rw[@]}" $exec_start <<'CAIXA'
set -euo pipefail
usuario=$1 umask_unit=$2 dir_trab=$3 envarq=$4 n=$5
shift 5
rw=("${@:1:$n}")
shift "$n"
mount --make-rprivate /
for p in "${rw[@]}"; do
    [[ -d $p ]] && mount --bind "$p" "$p"
done
mount -t tmpfs -o mode=1777,size=512m tmpfs /tmp
mount -t tmpfs -o mode=1777,size=64m tmpfs /var/tmp
mount -t tmpfs -o mode=0755,size=1m tmpfs /home
mount -t tmpfs -o mode=0700,size=1m tmpfs /root
mount -o remount,bind,ro /
if touch /var/lib/.teste-caixa-$$ 2>/dev/null; then
    rm -f /var/lib/.teste-caixa-$$
    echo "ERRO: a caixa não ficou somente leitura" >&2
    exit 97
fi
# EnvironmentFile: CHAVE=valor, aspas duplas retiradas, sem expansão.
mapfile -t vars < <(grep -E '^[A-Z0-9_]+=' "$envarq" | sed -E 's/^([A-Z0-9_]+)="(.*)"$/\1=\2/')
cd "$dir_trab"
umask "$umask_unit"
exec setpriv --reuid="$usuario" --regid="$usuario" --init-groups --no-new-privs \
    --bounding-set=-all --inh-caps=-all -- \
    env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    HOME=/nonexistent USER="$usuario" LOGNAME="$usuario" LANG=C.UTF-8 "${vars[@]}" "$@"
CAIXA
    ) >>"$LOG/webapp.log" 2>&1 &
    echo $! >"$RUN/webapp.pid"
    if webapp_esperar_saude "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz" 30; then
        ok "Node no ar na caixa da unit: pid $(cat "$RUN/webapp.pid"), $(ps -o user= -p "$(cat "$RUN/webapp.pid")") em 127.0.0.1:$WEBAPP_PORTA"
    else
        tail -20 "$LOG/webapp.log" >&2
        erro "o Node não respondeu no /healthz (log acima: $LOG/webapp.log)"
    fi
}

parar_node() {
    local pid
    pid=$(cat "$RUN/webapp.pid" 2>/dev/null || true)
    if [[ -n $pid ]] && kill -0 "$pid" 2>/dev/null; then
        kill "$pid"
        for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    fi
    rm -f "$RUN/webapp.pid"
}

# O permissoes.sh do VPS com o app novo ligado, nas pastas do ensaio.
permissoes_com_webapp() {
    UNIFICAR_ENV=/nao-existe BASE="$EB" RAIZ="$RAIZ" CONFIG_DIR="$CONFIG_DIR" SESSOES_DIR="$EB/sessoes" \
        BACKUPS_DIR="$EB/backups" USUARIO_APP="$USUARIO_APP" USUARIO_DEPLOY="$USUARIO_DEPLOY" \
        WEBAPP_PUBLICAR=1 USUARIO_WEBAPP="$USUARIO_WEBAPP" GRUPO_DOCUMENTOS="$GRUPO_DOCUMENTOS" \
        bash "$VPS/permissoes.sh"
}

webapp() {
    [[ -S $SOCK ]] || erro "o ensaio não está no ar (rode: $0 subir)"
    # O build roda como o deploy e lê deploy/vps/lib direto do repositório:
    # conferido antes de criar usuário, instalar o Node ou mexer no banco.
    conferir_leitura "$USUARIO_DEPLOY" "$VPS/lib/comum.sh" "$VPS/lib/webapp.sh"
    msg "App novo: usuário $USUARIO_WEBAPP (o mesmo nome da produção)"
    if ! id "$USUARIO_WEBAPP" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_WEBAPP"
    fi
    ok "$USUARIO_WEBAPP: sem shell, sem casa"

    msg "Node, pnpm e Chromium com os resumos de webapp/versoes.conf (instalar_* do lib/webapp.sh)"
    install -d -m 0755 "$OPT" "$OPT/node" "$OPT/pnpm" "$PW_BROWSERS"
    install -d -m 0700 "$DOWNLOADS"
    instalar_node "$OPT" "$DOWNLOADS"
    instalar_pnpm "$OPT" "$DOWNLOADS"
    instalar_chromium "$PW_BROWSERS" "$DOWNLOADS"

    msg "Usuário $DB_USUARIO_WEBAPP@localhost com SÓ os privilégios de mariadb/webapp-privilegios.txt"
    local senha_db=$ETC/db-webapp.senha
    [[ -s $senha_db ]] || (umask 077; openssl rand -hex 24 >"$senha_db")
    mariadb <<SQL
CREATE USER IF NOT EXISTS '$DB_USUARIO_WEBAPP'@'localhost' IDENTIFIED BY '$(<"$senha_db")';
ALTER USER '$DB_USUARIO_WEBAPP'@'localhost' IDENTIFIED BY '$(<"$senha_db")' WITH MAX_USER_CONNECTIONS 20;
SQL
    local sql
    sql=$(webapp_sql_privilegios "$VPS/mariadb/webapp-privilegios.txt" "$DB" "$DB_USUARIO_WEBAPP")
    mariadb <<<"$sql"
    printf '%s\n' "$sql" | sed 's/^/    /'

    msg "webapp.env do ensaio (o mesmo modelo, segredos gerados aqui)"
    local sessao
    sessao=$(openssl rand -hex 32)
    # Os tetos por IP do contexto público contam o e2e inteiro, todo vindo de
    # 127.0.0.1 (o mesmo ajuste do playwright.config.ts); o resto é o da
    # produção. O Redis é o desta máquina (sem senha), com prefixo próprio.
    (
        umask 077
        renderizar "$VPS/webapp/webapp.env.modelo" "$ETC/webapp.env" \
            WEBAPP_PORTA="$WEBAPP_PORTA" APP_URL="$URL" \
            DB_USUARIO_WEBAPP="$DB_USUARIO_WEBAPP" DB_SENHA_WEBAPP="$(<"$senha_db")" DB_NOME="$DB" \
            REDIS_URL="redis://127.0.0.1:6379" REDIS_PREFIXO="unificar-ensaio-$(openssl rand -hex 3):" \
            SESSION_SECRET="$sessao" RATE_LIMIT_LOGIN=300 RATE_LIMIT_PUBLICO=600 \
            WEBAPP_ATUAL="$WEBAPP_BASE/atual" UPLOADS_DIR="$RAIZ/uploads" STORAGE_DIR="$RAIZ/storage" \
            PW_BROWSERS="$PW_BROWSERS" \
            BACKUP_COMPROVANTE="$EB/backup-comprovante/ultimo.json" \
            BACKUP_ESTADO="$EB/backup-comprovante/estado.json" SMOKE_ESTADO="$EB/smoke/ultimo.json" \
            APP_KEY=""
    ) || true
    [[ -s $ETC/webapp.env ]] || erro "não consegui gerar $ETC/webapp.env"
    chown root:root "$ETC/webapp.env"
    chmod 0600 "$ETC/webapp.env"
    # APP_KEY = a app.key do config.php do ensaio (o passo manual do VPS),
    # copiada pelo próprio PHP para o arquivo: o valor não passa por argumento
    # de processo nem pela saída. E o e-mail do ensaio: o SMTP de teste local
    # da subcomando "tarefas" (MAIL_LOCK=1: o settings do banco não vale), no
    # endereço interno declarado em EMAIL_REDES_PERMITIDAS (XA17). E a cota
    # de bilhetes do canal por conta e por hora cheia (RH_CANAL_BILHETES_POR_CONTA,
    # 12 na produção): o webapp-testar roda o e2e inteiro contra o mesmo Node,
    # e a conta 'func' da parte (c) passa de 12 bilhetes quando a rodada cabe
    # numa hora cheia (o mesmo ajuste do playwright.config.ts). E, como lá, a
    # marca sem o cache de 2 s (MARCA_CACHE_MS=0: os e2e da Aparência gravam a
    # marca direto no banco e abrem a página em seguida; pela tela, a gravação
    # renova o cache na hora) e o teto das folhas da marca acima do e2e
    # inteiro, todo vindo de 127.0.0.1.
    # shellcheck disable=SC2016  # código PHP, não do shell
    "$PHP_BIN" -r '
        $c = require $argv[1];
        $env = file_get_contents($argv[2]);
        $env = preg_replace("/^APP_KEY=.*$/m", "APP_KEY=" . $c["app"]["key"], $env, 1);
        $env = preg_replace("/^MAIL_ENABLED=.*$/m", "MAIL_ENABLED=1", $env, 1);
        $env = preg_replace("/^MAIL_HOST=.*$/m", "MAIL_HOST=" . $argv[4], $env, 1);
        $env = preg_replace("/^MAIL_PORT=.*$/m", "MAIL_PORT=" . $argv[3], $env, 1);
        $env = preg_replace("/^EMAIL_REDES_PERMITIDAS=.*$/m", "EMAIL_REDES_PERMITIDAS=" . $argv[4] . "/32", $env, 1);
        $env = preg_replace("/^MAIL_ENCRYPTION=.*$/m", "MAIL_ENCRYPTION=nenhuma", $env, 1);
        $env = preg_replace("/^MAIL_FROM=.*$/m", "MAIL_FROM=nao-responda@example.com", $env, 1);
        $env = preg_replace("/^MAIL_TIMEOUT=.*$/m", "MAIL_TIMEOUT=5", $env, 1);
        $env = preg_replace("/^MAIL_LOCK=.*$/m", "MAIL_LOCK=1", $env, 1);
        $env = preg_replace("/^RH_CANAL_BILHETES_POR_CONTA=.*$/m", "RH_CANAL_BILHETES_POR_CONTA=200", $env, 1);
        $env = preg_replace("/^RATE_LIMIT_ESTATICO_PER_MIN=.*$/m", "RATE_LIMIT_ESTATICO_PER_MIN=100000", $env, 1);
        $env = preg_replace("/^MARCA_CACHE_MS=.*$/m", "MARCA_CACHE_MS=0", $env, 1);
        file_put_contents($argv[2], $env);' "$CONFIG_DIR/config.php" "$ETC/webapp.env" "$SMTP_PORTA" "$SMTP_IP"
    if webapp_conferir_app_key "$CONFIG_DIR/config.php" "$ETC/webapp.env" "$PHP_BIN"; then
        ok "$ETC/webapp.env (root, 0600); APP_KEY igual à app.key do config.php (webapp_conferir_app_key)"
    else
        erro "APP_KEY do webapp.env do ensaio não confere com a app.key do config.php"
    fi

    msg "Unit unificar-webapp.service preenchida (para a caixa do ensaio e o systemd-analyze)"
    renderizar_unit_webapp
    if SYSTEMD_UNIT_PATH="$ETC/systemd:" systemd-analyze verify "$ETC/systemd/unificar-webapp.service"; then
        ok "systemd-analyze verify sem erro"
    else
        erro "systemd-analyze verify reclamou da unit do app novo"
    fi

    msg "uploads/documentos dividida com o PHP-FPM (grupo $GRUPO_DOCUMENTOS, webapp_grupo_documentos do lib/webapp.sh)"
    webapp_grupo_documentos "$GRUPO_DOCUMENTOS" "$USUARIO_APP" "$USUARIO_WEBAPP"
    if [[ $WEBAPP_GRUPO_PHP_MUDOU -eq 1 && -f $RUN/php-fpm.pid ]]; then
        # O mesmo reload que o provisionar.sh faz: os processos do pool só
        # ganham o grupo novo quando o FPM os cria de novo.
        kill -USR2 "$(cat "$RUN/php-fpm.pid")"
        sleep 2
        ok "PHP-FPM do ensaio recarregado: o pool entra no grupo $GRUPO_DOCUMENTOS"
    fi

    msg "uploads/layouts e uploads/documentos graváveis pelo Node (permissoes.sh com WEBAPP_PUBLICAR=1)"
    permissoes_com_webapp
    webapp_pastas_unidades "$RAIZ" "$DB" "$USUARIO_APP"
    ok "$(stat -c '%n %U:%G %a' "$RAIZ/uploads/layouts" "$RAIZ/uploads/documentos" "$RAIZ"/uploads/documentos/hospital_* | tr '\n' ';')"

    msg "Build como o $USUARIO_DEPLOY (webapp_construir, o mesmo do unificar-publicar)"
    install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0755 \
        "$WEBAPP_BASE" "$WEBAPP_BASE/versoes" "$WEBAPP_BASE/construcao" "$WEBAPP_BASE/pnpm-store"
    # A fonte: os arquivos do webapp/ que estão no git OU seriam commitados
    # (a árvore de trabalho pode ter mudança ainda sem commit), nunca
    # node_modules, dist ou um .env — como o git archive do publicar.sh.
    local hash nome fonte
    # As migrações do sql/migrations entram no resumo: vão junto na versão
    # (o unificar-migrar lê de lá, MIGRACOES_DIR), como no publicar.sh.
    hash=$(cd "$REPO" && git -c safe.directory="$REPO" ls-files -co --exclude-standard -z -- webapp sql/migrations \
        | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12)
    nome=ensaio-$hash
    fonte=$WEBAPP_BASE/construcao/$nome
    if [[ -f $WEBAPP_BASE/versoes/$nome/VERSAO ]]; then
        ok "versão $nome já construída (a mesma árvore de trabalho)"
    else
        rm -rf -- "$fonte" "$fonte.sql" "$WEBAPP_BASE/versoes/$nome"
        install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0755 "$fonte" "$fonte.sql"
        git -c safe.directory="$REPO" -C "$REPO/webapp" ls-files -co --exclude-standard -z \
            | rsync -a --from0 --files-from=- --chown="$USUARIO_DEPLOY:$USUARIO_DEPLOY" "$REPO/webapp/" "$fonte/"
        git -c safe.directory="$REPO" -C "$REPO" ls-files -co --exclude-standard -z -- sql/migrations \
            | rsync -a --from0 --files-from=- --chown="$USUARIO_DEPLOY:$USUARIO_DEPLOY" "$REPO/" "$fonte.sql/"
        # Se esta máquina sai por um proxy com CA própria (contêiner de teste),
        # o deploy precisa dos dois para baixar do registro do npm. No VPS a
        # saída é direta e nada disto existe.
        local ambiente=() v
        for v in HTTPS_PROXY https_proxy HTTP_PROXY http_proxy NO_PROXY no_proxy; do
            [[ -n ${!v:-} ]] && ambiente+=("$v=${!v}")
        done
        if [[ -n ${NODE_EXTRA_CA_CERTS:-} && -r $NODE_EXTRA_CA_CERTS ]]; then
            install -m 0644 "$NODE_EXTRA_CA_CERTS" "$RUN/ca-extra.crt"
            ambiente+=("NODE_EXTRA_CA_CERTS=$RUN/ca-extra.crt" "npm_config_cafile=$RUN/ca-extra.crt")
        fi
        local inicio=$SECONDS
        sudo -u "$USUARIO_DEPLOY" env "${ambiente[@]}" HOME="$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)" \
            NODE_DIR="$NODE_DIR" PNPM_CJS="$PNPM_CJS" PNPM_STORE="$WEBAPP_BASE/pnpm-store" \
            VPS="$VPS" FONTE="$fonte" DESTINO="$WEBAPP_BASE/versoes/$nome" \
            bash -c 'set -euo pipefail; source "$VPS/lib/comum.sh"; source "$VPS/lib/webapp.sh"; webapp_construir "$FONTE" "$DESTINO" "$FONTE.sql/sql/migrations"'
        printf '%s\n%s\n' "$nome" "árvore de trabalho de $(git -c safe.directory="$REPO" -C "$REPO" log -1 --format='%h %s')" \
            | sudo -u "$USUARIO_DEPLOY" tee "$WEBAPP_BASE/versoes/$nome/VERSAO" >/dev/null
        rm -rf -- "$fonte" "$fonte.sql"
        ok "versão $nome construída em $((SECONDS - inicio)) s ($(du -sh "$WEBAPP_BASE/versoes/$nome" | cut -f1))"
    fi
    NODE_DIR=$NODE_DIR webapp_conferir_chromium "$WEBAPP_BASE/versoes/$nome" "$PW_BROWSERS"
    sudo -u "$USUARIO_DEPLOY" ln -sfn "versoes/$nome" "$WEBAPP_BASE/atual.novo"
    sudo -u "$USUARIO_DEPLOY" mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
    ok "atual → $(readlink "$WEBAPP_BASE/atual")"

    # Etapa 11 (webapp/docs/virada.md V1, V6 e V9): o passo 10 do runbook —
    # as migrações do D pelo executor do Node com a conta de DDL, o
    # schema-confere e o GRANT do D — antes de o Node subir.
    migracoes_do_d_no_ensaio

    msg "Nginx do ensaio com o app novo (unificar-app.conf incluído no site)"
    renderizar "$VPS/nginx/unificar-app.conf" "$ETC/nginx/unificar-app.conf" \
        WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 || true
    APP_NOVO_ENSAIO="include $ETC/nginx/unificar-app.conf;" renderizar_tudo
    nginx -t -c "$ETC/nginx/nginx.conf" 2>&1 | tail -1
    nginx -s reload -c "$ETC/nginx/nginx.conf"
    sleep 1

    msg "Node na caixa da unit"
    parar_node
    subir_node_na_caixa
    local cod
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}' "$URL/app/api/healthz" || true)
    [[ $cod == 200 ]] || erro "pelo Nginx, $URL/app/api/healthz → HTTP $cod"
    ok "pelo Nginx: $URL/app/ → Node ($cod no /healthz)"
}

# renderizar_unit_webapp — a unit do Node do ensaio, pelo modo (V15): com o
# PHP, as pastas divididas; sem o PHP, uploads/ e storage/uploads.
renderizar_unit_webapp() {
    local mp=php
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] && mp=sem-php
    renderizar "$VPS/systemd/unificar-webapp.service" "$ETC/systemd/unificar-webapp.service" \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$ETC/webapp.env" WEBAPP_ATUAL="$WEBAPP_BASE/atual" \
        NODE_BIN="$NODE_DIR/bin/node" WEBAPP_PORTA="$WEBAPP_PORTA" \
        WEBAPP_ESCRITA="$(webapp_api_escrita "$ETC/webapp.env" "$mp" "$RAIZ/uploads")" \
        WEBAPP_CPU="$(webapp_api_cpu "$mp")" \
        WEBAPP_MEMORIA_ALTA=1G WEBAPP_MEMORIA_MAX=1536M \
        WEBAPP_REDE=$'IPAddressDeny=any\nIPAddressAllow=localhost' || true
}

# executar_como_webapp COMANDO... — como o usuário do Node, para conferir o
# que ele NÃO consegue ler.
como_webapp() {
    setpriv --reuid="$USUARIO_WEBAPP" --regid="$USUARIO_WEBAPP" --init-groups -- "$@"
}

webapp_testar() {
    local rc=0
    if [[ ! -f $RUN/webapp.pid ]] || ! kill -0 "$(cat "$RUN/webapp.pid")" 2>/dev/null; then
        erro "o Node do ensaio não está no ar (rode: $0 webapp)"
    fi
    : >"$LOG/unificar.access.log"

    msg "e2e do Playwright contra $URL/app/ (o Nginx do ensaio na frente do Node e do PHP-FPM)"
    # O mesmo e2e do pnpm e2e, sem subir servidor: E2E_URL aponta para o
    # ensaio (webapp/apps/web/e2e/apoio/externo.ts). O preparar.ts cria as
    # contas direto no banco do ensaio, como root (o Node usa o usuário dele).
    (
        cd "$REPO/webapp"
        export E2E_URL="$URL/app/" E2E_INSEGURO=1 E2E_RESOLVER="$DOMINIO:127.0.0.1" DB_NAME="$DB"
        # Depois do "virada" (o modo sem PHP): o e2e sem os desvios de
        # convivência e sem os testes que entram no PHP (e2e/apoio/externo.ts).
        [[ $PHP_PUBLICAR_ENSAIO == 0 ]] && export E2E_SEM_PHP=1
        export NO_PROXY="${NO_PROXY:+$NO_PROXY,}$DOMINIO" no_proxy="${no_proxy:+$no_proxy,}$DOMINIO"
        # ENSAIO_E2E_ARGS (opcional): os argumentos do Playwright para rodar só
        # parte do e2e (arquivos, --project; ex.: "--project=rh"); vazio, o e2e
        # inteiro.
        local -a filtro_e2e=()
        read -r -a filtro_e2e <<<"${ENSAIO_E2E_ARGS:-}"
        pnpm --filter @unificar/web exec playwright test --trace off "${filtro_e2e[@]}"
    ) || rc=1

    msg "O sandbox do Chromium do PDF, nos processos do Node da caixa"
    conferir_sandbox_chromium || rc=1

    msg "smoke-test.sh --app contra $URL"
    local modo_smoke=()
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] && modo_smoke=(--sem-php)
    SMOKE_ESTADO=$EB/smoke/ultimo.json UNIFICAR_ENV=/nao-existe \
        bash "$VPS/smoke-test.sh" --ip 127.0.0.1 -k --http-base "http://$DOMINIO:$PORTA_HTTP" \
        --raiz "$RAIZ" --log-acesso "$LOG/unificar.access.log" --app --app-porta "$WEBAPP_PORTA" "${modo_smoke[@]}" "$URL" || rc=1
    if [[ $PHP_PUBLICAR_ENSAIO == 0 ]]; then
        # O conferir-telas do modo sem PHP (V20): entra pelo app e abre as telas.
        msg "Login como admin e as telas do app (conferir-telas.sh --sem-php)"
        UNIFICAR_SENHA='Admin@12345' bash "$VPS/conferir-telas.sh" --ip 127.0.0.1 -k --sem-php "$URL" || rc=1
    fi

    conferir_webapp_isolamento || rc=1
    if [[ $PHP_PUBLICAR_ENSAIO == 0 ]]; then
        printf '    pulado: a pasta criada pelo PHP (o PHP está desligado no modo sem PHP)\n'
    else
        conferir_pasta_criada_pelo_php || rc=1
    fi
    conferir_xff || rc=1
    testar_sem_rastro_error_log || rc=1
    return $rc
}

# O sandbox do Chromium no Node da caixa, conferido nos PROCESSOS: entra
# como admin pela API, pede PDFs de um documento e, enquanto cada um é
# gerado, olha os processos de renderização do usuário do Node — eles têm de
# estar em user, pid e net próprios (e só esses: são os de RestrictNamespaces=
# da unit) e com seccomp ligado; nenhum processo com --no-sandbox.
conferir_sandbox_chromium() {
    local rc=0 pid_node jar=$RUN/cookies-sandbox.txt csrf doc
    pid_node=$(cat "$RUN/webapp.pid")
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1")
    # O limite conta por conta ('conta:<id>', correção L4) e por IP.
    mariadb "$DB" -e "DELETE FROM login_attempts WHERE identifier IN ('admin', '127.0.0.1') OR identifier = (SELECT CONCAT('conta:', id) FROM users WHERE username = 'admin')"
    csrf=$("${c[@]}" -c "$jar" -H 'Content-Type: application/json' -H "Origin: $URL" \
        --data '{"login":"admin","senha":"Admin@12345"}' "$URL/app/api/auth/login" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
    [[ -n $csrf ]] || { aviso "não consegui entrar como admin pela API"; return 1; }
    doc=$(mariadb -N -B "$DB" -e "SELECT id FROM intra_documents ORDER BY id DESC LIMIT 1")
    if [[ -z $doc && -n ${ENSAIO_E2E_ARGS:-} ]]; then
        # O e2e filtrado (ENSAIO_E2E_ARGS) pode não criar documento da
        # Intranet: a conferência fica para a rodada com o e2e inteiro.
        printf '    pulado: nenhum documento da Intranet (o e2e filtrado por ENSAIO_E2E_ARGS não cria um); o e2e inteiro confere o sandbox\n'
        return 0
    fi
    [[ -n $doc ]] || { aviso "nenhum documento para gerar PDF (o e2e rodou?)"; return 1; }
    local renderer="" cod
    for _ in 1 2 3 4 5 6 7 8; do
        "${c[@]}" -b "$jar" -o "$RUN/sandbox.pdf" -w '%{http_code}' "$URL/app/api/intranet/documentos/$doc/pdf" >"$RUN/sandbox.cod" &
        local pid_curl=$! i
        for ((i = 0; i < 400; i++)); do
            renderer=$(pgrep -u "$USUARIO_WEBAPP" -f -- '--type=renderer' | head -1 || true)
            [[ -n $renderer ]] && break
            kill -0 "$pid_curl" 2>/dev/null || break
            sleep 0.01
        done
        if [[ -n $renderer ]]; then
            local ns_r ns_n novos="" n seccomp
            seccomp=$(awk '/^Seccomp:/ {print $2}' /proc/"$renderer"/status 2>/dev/null || true)
            for n in user pid net mnt ipc uts cgroup; do
                ns_r=$(readlink /proc/"$renderer"/ns/$n 2>/dev/null || true)
                ns_n=$(readlink /proc/"$pid_node"/ns/$n)
                [[ -n $ns_r && $ns_r != "$ns_n" ]] && novos+="$n "
            done
            wait "$pid_curl" || true
            cod=$(cat "$RUN/sandbox.cod")
            if [[ -n $seccomp ]]; then
                if [[ ${novos% } == "user pid net" && $seccomp == 2 ]]; then
                    ok "renderização do PDF (HTTP $cod) em namespaces próprios: ${novos% } (= RestrictNamespaces da unit), seccomp $seccomp"
                else
                    aviso "renderização do PDF: namespaces novos '${novos% }', seccomp '$seccomp'"; rc=1
                fi
                break
            fi
            renderer=""
        else
            wait "$pid_curl" || true
        fi
    done
    [[ -n $renderer ]] || { aviso "não peguei um processo de renderização em 8 PDFs (HTTP $(cat "$RUN/sandbox.cod" 2>/dev/null))"; rc=1; }
    if [[ $(head -c4 "$RUN/sandbox.pdf" 2>/dev/null) == %PDF ]]; then ok "o PDF saiu ($(stat -c %s "$RUN/sandbox.pdf") bytes)"; else aviso "a resposta não é um PDF"; rc=1; fi
    if pgrep -u "$USUARIO_WEBAPP" -f -- '--no-sandbox' >/dev/null; then
        aviso "há Chromium com --no-sandbox"; rc=1
    else
        ok "nenhum processo do Chromium com --no-sandbox"
    fi
    rm -f -- "$jar" "$RUN/sandbox.pdf" "$RUN/sandbox.cod"
    return $rc
}

conferir_webapp_isolamento() {
    local rc=0 f
    msg "Isolamento do Node: porta, arquivos e banco"
    if ss -ltnpH "sport = :$WEBAPP_PORTA" | awk '{print $4}' | grep -qvx "127.0.0.1:$WEBAPP_PORTA"; then
        aviso "o Node escuta fora do loopback: $(ss -ltnH "sport = :$WEBAPP_PORTA" | awk '{print $4}')"; rc=1
    else
        ok "o Node escuta só em 127.0.0.1:$WEBAPP_PORTA"
    fi
    # Sem o PHP (V14), uploads/chat/attachments é do Node: sai da lista.
    local nao_le=("$CONFIG_DIR/config.php" "$ETC/webapp.env" "$RAIZ/storage/logs" "$EB/backups")
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] || nao_le+=("$RAIZ/uploads/chat/attachments")
    for f in "${nao_le[@]}"; do
        if como_webapp ls "$f" >/dev/null 2>&1 || como_webapp head -c1 "$f" >/dev/null 2>&1; then
            aviso "o usuário do Node lê $f"; rc=1
        else
            ok "o usuário do Node NÃO lê $f"
        fi
    done
    if como_webapp touch "$RAIZ/uploads/layouts/.teste-$$" 2>/dev/null; then
        rm -f "$RAIZ/uploads/layouts/.teste-$$"
        ok "o usuário do Node grava em uploads/layouts (grupo $USUARIO_WEBAPP, 0775)"
    else
        aviso "o usuário do Node não grava em uploads/layouts"; rc=1
    fi
    local h como_doc="grupo $GRUPO_DOCUMENTOS, 3770"
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] && como_doc="do $USUARIO_WEBAPP, 0750, sem o PHP"
    for h in "$RAIZ/uploads/documentos" "$RAIZ"/uploads/documentos/hospital_*; do
        if como_webapp touch "$h/.teste-$$" 2>/dev/null; then
            rm -f "$h/.teste-$$"
            ok "o usuário do Node grava em ${h#"$RAIZ"/} ($como_doc)"
        else
            aviso "o usuário do Node não grava em ${h#"$RAIZ"/}"; rc=1
        fi
    done
    # Com o PHP, as pastas dele: o Node não grava. Sem o PHP (V14), são do
    # Node: ele grava (é o que os envios de arquivo do e2e acabaram de usar).
    for f in "$RAIZ/uploads/branding" "$RAIZ/uploads/chat/attachments" "$RAIZ/uploads/rh" "$RAIZ/storage/uploads"; do
        [[ -d $f ]] || continue
        if como_webapp touch "$f/.teste-$$" 2>/dev/null; then
            rm -f "$f/.teste-$$"
            if [[ $PHP_PUBLICAR_ENSAIO == 0 ]]; then ok "o usuário do Node grava em ${f#"$RAIZ"/} (sem o PHP)"; else aviso "o usuário do Node grava em ${f#"$RAIZ"/}"; rc=1; fi
        elif [[ $PHP_PUBLICAR_ENSAIO == 0 ]]; then
            aviso "o usuário do Node NÃO grava em ${f#"$RAIZ"/} no modo sem PHP"; rc=1
        else
            ok "o usuário do Node NÃO grava em ${f#"$RAIZ"/}"
        fi
    done
    if setpriv --reuid="$USUARIO_WEB" --regid="$USUARIO_WEB" --init-groups -- ls "$RAIZ/uploads/documentos" >/dev/null 2>&1; then
        aviso "o $USUARIO_WEB (Nginx) lista uploads/documentos"; rc=1
    else
        ok "o $USUARIO_WEB (Nginx) não atravessa uploads/documentos"
    fi
    local senha resp
    senha=$(<"$ETC/db-webapp.senha")
    # parte (c) do RH: início — o canal de denúncias tem colunas próprias
    # (webapp-privilegios.txt); apagar denúncia ou reescrever a abertura e a
    # mensagem continua recusado.
    local q
    for q in 'DELETE FROM rh_complaints WHERE id = 0' "UPDATE rh_complaints SET body = '' WHERE id = 0" \
             "UPDATE rh_complaint_messages SET body = '' WHERE id = 0" 'DELETE FROM rh_complaint_messages WHERE id = 0'; do
        resp=$(MYSQL_PWD=$senha mariadb -u"$DB_USUARIO_WEBAPP" "$DB" -N -e "$q" 2>&1 || true)
        if [[ $resp == *"command denied"* ]]; then ok "usuário do banco do Node: '${q%% WHERE*}' recusado"; else aviso "canal: $q → $resp"; rc=1; fi
    done
    # parte (c) do RH: fim
    local cmd
    # O link das notificações o Node lê desde os serviços do núcleo (para
    # traduzi-lo); o que continua de fora: reescrevê-lo, o details da
    # auditoria, gravar em settings direto (o cron.executor!), reescrever uma
    # mensagem da fila, apagar a linha do tempo dos Documentos e (seg1-06)
    # apagar auditoria ou fila direto — a limpeza passa pelas visões com piso.
    # Da parte 2 dos Documentos: excluir indicador, lançamento ou ação (as
    # exclusões são lógicas), trocar a unidade de um indicador, reescrever uma
    # ação e ler a causa (root_cause) e a verificação das ações, que o Node só
    # grava.
    for cmd in 'SELECT ip_address FROM doc_document_acknowledgments LIMIT 1' "UPDATE notifications SET link = 'x' WHERE id = 0" \
               'DELETE FROM doc_documents WHERE id = 0' "UPDATE doc_document_history SET summary = 'x' WHERE id = 0" \
               'UPDATE doc_documents SET hospital_id = 2 WHERE id = 0' 'DELETE FROM doc_indicators WHERE id = 0' \
               'SELECT details FROM audit_log LIMIT 1' "UPDATE settings SET setting_value = 'node' WHERE setting_key = 'cron.executor'" \
               "UPDATE mail_queue SET to_email = 'x' WHERE id = 0" 'DELETE FROM doc_document_history WHERE id = 0' \
               'DELETE FROM audit_log WHERE created_at > NOW() - INTERVAL 1 DAY' 'DELETE FROM mail_queue WHERE id = 0' \
               'UPDATE doc_indicators SET hospital_id = 2 WHERE id = 0' 'DELETE FROM doc_indicator_data WHERE id = 0' \
               'DELETE FROM doc_indicator_actions WHERE id = 0' "UPDATE doc_indicator_actions SET title = 'x' WHERE id = 0" \
               'SELECT root_cause FROM doc_indicator_actions LIMIT 1' 'SELECT verification FROM doc_indicator_actions LIMIT 1'; do
        resp=$(MYSQL_PWD=$senha mariadb -u"$DB_USUARIO_WEBAPP" "$DB" -N -e "$cmd" 2>&1 || true)
        if [[ $resp == *"command denied"* ]]; then ok "usuário do banco do Node: recusado — $cmd"; else aviso "$cmd: $resp"; rc=1; fi
    done
    # RH parte (d) (webapp/docs/porte-rh-parte-d.md §8 e §16): a solicitação
    # e o resgate nunca são apagados pelo Node (só pelo CASCADE da ficha) nem
    # mudam de funcionário; o resgate não muda de brinde nem de custo depois
    # de pedido; o brinde não troca de autor.
    for cmd in 'DELETE FROM rh_requests WHERE id = 0' 'UPDATE rh_requests SET employee_id = 0 WHERE id = 0' \
               'DELETE FROM rh_reward_redemptions WHERE id = 0' 'UPDATE rh_reward_redemptions SET employee_id = 0 WHERE id = 0' \
               'UPDATE rh_reward_redemptions SET reward_id = 0 WHERE id = 0' 'UPDATE rh_reward_redemptions SET points_spent = 0 WHERE id = 0' \
               'UPDATE rh_rewards SET created_by = 0 WHERE id = 0'; do
        resp=$(MYSQL_PWD=$senha mariadb -u"$DB_USUARIO_WEBAPP" "$DB" -N -e "$cmd" 2>&1 || true)
        if [[ $resp == *"command denied"* ]]; then ok "usuário do banco do Node: recusado — $cmd"; else aviso "$cmd: $resp"; rc=1; fi
    done
    return $rc
}

# A pasta de uma unidade criada pelo PHP no primeiro envio nasce 0755 (o
# mkdir do save_upload, que não muda): o Node não grava nela. A conferência
# do publicar.sh (/app/api/healthz/documentos) tem de pegar isso, e o
# unificar-permissoes tem de consertar — o que o publicar roda antes dela.
conferir_pasta_criada_pelo_php() {
    local rc=0 d=$RAIZ/uploads/documentos/hospital_99 r
    msg "Pasta de unidade criada pelo PHP (0755): a conferência reprova e o permissoes.sh conserta"
    rm -rf -- "$d"
    # O mesmo mkdir do save_upload (modules/documentos/includes/security.php).
    # shellcheck disable=SC2016  # código PHP, não do shell
    setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- \
        "$PHP_BIN" -r 'umask(022); mkdir($argv[1], 0755, true);' "$d"
    printf '    %s\n' "$(stat -c '%n %U:%G %a' "$d")"
    r=$(curl -sS --noproxy '*' --max-time 15 "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/documentos" || true)
    if [[ $r == *'"sem_gravacao"'*'hospital_99'* ]]; then ok "conferência reprova: $r"; else aviso "esperado sem_gravacao em hospital_99: $r"; rc=1; fi
    permissoes_com_webapp >/dev/null
    printf '    depois do permissoes.sh: %s\n' "$(stat -c '%n %U:%G %a' "$d")"
    r=$(curl -sS --noproxy '*' --max-time 15 "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/documentos" || true)
    if [[ $r == *'"ok":true'* ]]; then ok "conferência passa: $r"; else aviso "depois do permissoes.sh: $r"; rc=1; fi
    rmdir -- "$d"
    return $rc
}

# X-Forwarded-For forjado não chega ao Node: o Nginx manda $remote_addr. Um
# login errado com o cabeçalho inventado deixa em login_attempts o IP de
# verdade (127.0.0.1), e nunca o inventado.
conferir_xff() {
    local rc=0 falso=203.0.113.$((RANDOM % 200 + 20)) cod
    msg "X-Forwarded-For forjado pelo cliente (o Node tem de ver o IP real)"
    # A chave do login inexistente é 'login:<texto>' (L4/L9); a forma antiga
    # sem prefixo fica no IN para limpar bancos de ensaio anteriores.
    mariadb "$DB" -e "DELETE FROM login_attempts WHERE identifier IN ('127.0.0.1', '$falso', 'ninguem-ensaio-xff', 'login:ninguem-ensaio-xff')"
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}' \
        -H 'Content-Type: application/json' -H "Origin: $URL" -H "X-Forwarded-For: $falso" -H "X-Real-IP: $falso" \
        --data '{"login":"ninguem-ensaio-xff","senha":"errada"}' "$URL/app/api/auth/login" || true)
    printf '    login errado com X-Forwarded-For: %s → HTTP %s\n' "$falso" "$cod"
    local ips
    # Sem filtro de hora: o Node grava no fuso -03:00 da sessão dele, e o
    # NOW() deste cliente é o do servidor. As linhas foram zeradas acima.
    ips=$(mariadb -N -B "$DB" -e "SELECT identifier FROM login_attempts WHERE identifier IN ('127.0.0.1', '$falso')")
    if grep -qxF "$falso" <<<"$ips"; then
        aviso "o IP forjado $falso foi parar em login_attempts"; rc=1
    elif grep -qxF 127.0.0.1 <<<"$ips"; then
        ok "login_attempts registrou 127.0.0.1 (o \$remote_addr), não o $falso forjado"
    else
        aviso "nenhuma tentativa registrada (o teste não prova nada): $ips"; rc=1
    fi
    mariadb "$DB" -e "DELETE FROM login_attempts WHERE identifier IN ('127.0.0.1', 'ninguem-ensaio-xff', 'login:ninguem-ensaio-xff')"
    return $rc
}

# O canal sem rastro do app novo fora dos DOIS logs do Nginx, provocando os
# erros que mais acontecem: 413 (corpo grande demais) e 502 (Node fora). Os
# controles (a mesma coisa em /app/api/ comum) TÊM de aparecer no error_log.
testar_sem_rastro_error_log() {
    local rc=0 elog=$LOG/unificar.error.log m antes corpo cod
    msg "Canal sem rastro (/app/api/sem-rastro) fora do error_log: 413 e 502 provocados"
    m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    antes=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}')
    corpo=$RUN/corpo-grande.bin
    truncate -s 2M "$corpo"
    cod=$("${c[@]}" -H "Origin: $URL" --data-binary "@$corpo" "$URL/app/api/sem-rastro/rh/denuncia?marca=den-$m" || true)
    printf '    413 no canal (2 MB > 1m): HTTP %s\n' "$cod"
    [[ $cod == 413 ]] || { aviso "esperado 413"; rc=1; }
    truncate -s 73M "$corpo"
    cod=$("${c[@]}" -H "Origin: $URL" --data-binary "@$corpo" "$URL/app/api/intranet/documentos?marca=ctl-$m" || true)
    printf '    413 numa rota comum (73 MB > 72m, controle): HTTP %s\n' "$cod"
    rm -f "$corpo"

    parar_node
    local u
    for u in "app/api/sem-rastro/rh/denuncia?protocolo=X&chave=chave-$m&marca=den-$m" \
             "app/api/sem-rastro?marca=den-$m" "app/api/%73em-rastro/x?marca=den-$m"; do
        cod=$("${c[@]}" -A "ua-den-$m" "$URL/$u" || true)
        printf '    Node fora, /%s: HTTP %s\n' "${u%%\?*}" "$cod"
    done
    cod=$("${c[@]}" -D "$RUN/cab-fora.txt" "$URL/app/api/healthz?marca=ctl-$m" || true)
    printf '    Node fora, /app/api/healthz (controle): HTTP %s (%s)\n' "$cod" \
        "$(grep -i '^retry-after' "$RUN/cab-fora.txt" | tr -d '\r' || echo 'sem Retry-After')"
    [[ $cod == 503 ]] || { aviso "esperado 503 da página de 'fora do ar'"; rc=1; }
    rm -f "$RUN/cab-fora.txt"
    subir_node_na_caixa

    local novo
    novo=$(tail -c +"$((antes + 1))" "$elog" 2>/dev/null || true)
    if [[ $(grep -c "ctl-$m" <<<"$novo") -ge 2 ]]; then
        ok "o 413 e o 502 da rota comum ESTÃO no error_log (o log certo está sendo lido)"
    else
        aviso "os controles não apareceram no error_log: o teste não prova nada"; rc=1
    fi
    if grep -qE "den-$m|chave-$m|sem-rastro|%73em" <<<"$novo"; then
        aviso "um pedido do canal sem rastro apareceu no error_log:"
        grep -E "den-$m|chave-$m|sem-rastro|%73em" <<<"$novo" | sed 's/^/      /' >&2
        rc=1
    else
        ok "nenhum pedido do canal sem rastro (413 e 502) foi para o error_log"
    fi
    if grep -qE "den-$m|ua-den-$m" "$LOG/unificar.access.log"; then
        aviso "um pedido do canal sem rastro apareceu no access log"; rc=1
    else
        ok "nem para o access log"
    fi
    testar_canal_rh_parte_c || rc=1
    return $rc
}

# parte (c) do RH: início — as sondas do canal de denúncias da etapa Deploy
# (webapp/docs/porte-rh-parte-c.md §7.7 e §16): o bilhete, as telas, a
# abertura acima de 6 MB, a consulta e a resposta fora do access log e do
# error log (413 e 502 provocados), o 413 em JSON, o Node sem linha nenhuma
# do canal, e o teto por IP da candidatura pública atrás do Nginx (um
# X-Forwarded-For forjado não muda o endereço). Só marcadores aleatórios.
testar_canal_rh_parte_c() {
    local rc=0 elog=$LOG/unificar.error.log alog=$LOG/unificar.access.log m antes corpo cod resp u metodo
    msg "Canal de denúncias (parte c): bilhete, telas, abertura, consulta e resposta sem log"
    m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    antes=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -A "ua-canal-$m")
    corpo=$RUN/canal-grande.bin
    truncate -s 7M "$corpo"
    resp=$("${c[@]}" -o "$RUN/canal-413.json" -w '%{http_code}' -H "Origin: $URL" -F "anexo=@$corpo" \
        "$URL/app/api/sem-rastro/rh/denuncias?marca=den-$m" || true)
    printf '    abertura com 7 MB (> 6m): HTTP %s %s\n' "$resp" "$(head -c 200 "$RUN/canal-413.json" 2>/dev/null)"
    if [[ $resp != 413 ]] || ! grep -q '"erro":"grande"' "$RUN/canal-413.json"; then aviso "esperado 413 em JSON"; rc=1; fi
    truncate -s 2M "$corpo"
    for u in consulta resposta; do
        cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -H "Origin: $URL" -H 'Content-Type: application/json' \
            --data-binary "@$corpo" "$URL/app/api/sem-rastro/rh/denuncias/$u?marca=den-$m" || true)
        printf '    %s com 2 MB (> 1m): HTTP %s\n' "$u" "$cod"
        [[ $cod == 413 ]] || { aviso "esperado 413"; rc=1; }
        cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -H "Origin: $URL" -H 'Content-Type: application/json' \
            -H 'X-Unificar-Canal-Origem: 198.51.100.77' --data '{"protocolo":"X","chave":"chave-'"$m"'"}' \
            "$URL/app/api/sem-rastro/rh/denuncias/$u?marca=den-$m" || true)
        printf '    %s com chave errada: HTTP %s\n' "$u" "$cod"
    done
    rm -f "$corpo" "$RUN/canal-413.json"
    # Revisão 1 da etapa 6c (seg1-07): o limit_req da abertura (10 por minuto
    # por endereço, folga de 20). Trinta aberturas sem bilhete seguidas: o
    # Node recusa as primeiras (403/400) e o Nginx corta o resto com o 429 em
    # JSON, sem log (as conferências de log abaixo cobrem estes pedidos).
    local n429=0 json429=0
    for u in $(seq 1 30); do
        cod=$("${c[@]}" -o "$RUN/canal-429.json" -w '%{http_code}' -X POST -H "Origin: $URL" \
            -F categoria=outro "$URL/app/api/sem-rastro/rh/denuncias?marca=den-$m" || true)
        if [[ $cod == 429 ]]; then
            n429=$((n429 + 1))
            grep -q '"erro":"muitos"' "$RUN/canal-429.json" && json429=$((json429 + 1))
        fi
    done
    rm -f "$RUN/canal-429.json"
    printf '    30 aberturas seguidas do mesmo endereço: %s com 429 (%s em JSON)\n' "$n429" "$json429"
    if [[ $n429 -ge 5 && $json429 -eq $n429 ]]; then
        ok "o limit_req da abertura do canal corta com 429 em JSON"
    else
        aviso "esperado 429 em JSON depois da folga de 20 aberturas"; rc=1
    fi
    for u in "app/canal/denuncia?marca=den-$m" "app/canal/acompanhar?marca=den-$m"; do
        cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -H "Cookie: unificar_sessao=den-$m" "$URL/$u" || true)
        printf '    tela /%s: HTTP %s\n' "${u%%\?*}" "$cod"
        [[ $cod == 200 ]] || { aviso "esperado 200 (o shell)"; rc=1; }
    done
    cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -X POST -H "Origin: $URL" "$URL/app/api/rh/denuncias/bilhete?marca=den-$m" || true)
    printf '    bilhete sem sessão: HTTP %s\n' "$cod"
    # Revisão 2 da etapa 6c (seg2-02): as rotas da comissão (lista, apuração,
    # mensagens) também ficam fora do access log e do error log; as
    # conferências de log abaixo cobrem estes pedidos (mesmo navegador).
    for u in "GET app/api/rh/denuncias?marca=den-$m" "POST app/api/rh/denuncias/1/mensagens?marca=den-$m"; do
        metodo=${u%% *}; u=${u#* }
        cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -X "$metodo" -H "Origin: $URL" -H "Cookie: unificar_sessao=den-$m" "$URL/$u" || true)
        printf '    comissão sem sessão válida, %s /%s: HTTP %s\n' "$metodo" "${u%%\?*}" "$cod"
        [[ $cod =~ ^40[13]$ ]] || { aviso "esperado 401 ou 403"; rc=1; }
    done
    # O log do Node é zerado a cada subida: confere antes de derrubá-lo.
    if grep -qE "den-$m|chave-$m|/canal/|sem-rastro|denuncias/bilhete|denuncias/consulta|denuncias/resposta" "$LOG/webapp.log" 2>/dev/null; then
        aviso "o log do Node tem um pedido do canal:"; grep -cE "/canal/|sem-rastro|denuncias/" "$LOG/webapp.log" >&2; rc=1
    else
        ok "o log do Node não tem pedido do canal ($(wc -l <"$LOG/webapp.log" 2>/dev/null || echo 0) linha(s) no log)"
    fi
    parar_node
    # A tela vai com GET (o bloco só aceita GET e HEAD); o bilhete e a
    # consulta, com POST.
    for u in "POST app/api/rh/denuncias/bilhete?marca=den-$m" "GET app/canal/denuncia?marca=den-$m" \
             "POST app/api/sem-rastro/rh/denuncias/consulta?marca=den-$m" \
             "GET app/api/rh/denuncias?marca=den-$m" "POST app/api/rh/denuncias/1/mensagens?marca=den-$m"; do
        metodo=${u%% *}; u=${u#* }
        cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -X "$metodo" -H "Origin: $URL" "$URL/$u" || true)
        printf '    Node fora, %s /%s: HTTP %s\n' "$metodo" "${u%%\?*}" "$cod"
        if [[ $u == app/api/rh/denuncias\?* || $u == app/api/rh/denuncias/1/* ]] && [[ $cod != 503 ]]; then
            aviso "esperado 503 do @unificar_comissao_fora"; rc=1
        fi
    done
    # O controle com outro navegador: a linha dele vai para o access log (o
    # @unificar_app_fora é registrado) e não pode passar por pedido do canal.
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -A "ua-controle-$m" \
        -o /dev/null -w '%{http_code}' "$URL/app/api/healthz?marca=ctl2-$m" || true)
    printf '    Node fora, /app/api/healthz (controle): HTTP %s\n' "$cod"
    subir_node_na_caixa
    local novo
    novo=$(tail -c +"$((antes + 1))" "$elog" 2>/dev/null || true)
    if grep -q "ctl2-$m" <<<"$novo"; then ok "o 502 do controle está no error_log (o log certo está sendo lido)"; else aviso "controle ausente do error_log"; rc=1; fi
    if grep -qE "den-$m|chave-$m|ua-canal-$m|/canal/|denuncias" <<<"$novo"; then
        aviso "um pedido do canal apareceu no error_log:"; grep -E "den-$m|chave-$m|ua-canal-$m|/canal/|denuncias" <<<"$novo" | sed 's/^/      /' >&2; rc=1
    else
        ok "nenhum pedido do canal (413, 502, telas, bilhete) no error_log"
    fi
    if grep -qE "den-$m|ua-canal-$m" "$alog"; then
        aviso "um pedido do canal apareceu no access log:"; grep -E "den-$m|ua-canal-$m" "$alog" | sed 's/^/      /' >&2; rc=1
    else
        ok "nenhum pedido do canal no access log (bilhete, telas, abertura, consulta, resposta)"
    fi
    # O access log foi zerado no começo do webapp-testar: tem o e2e inteiro
    # (o canal pelo navegador, com o Nginx do ensaio na frente) e o smoke.
    # Nenhuma linha pode ter caminho do canal, de quem quer que seja.
    local linhas_canal
    linhas_canal=$(grep -cE '"[A-Z]+ /app/(canal/|api/rh/denuncias|api/sem-rastro)' "$alog" || true)
    if [[ ${linhas_canal:-0} -eq 0 ]]; then
        ok "o access log do webapp-testar inteiro (e2e e smoke) não tem caminho do canal"
    else
        aviso "o access log tem $linhas_canal linha(s) com caminho do canal"; rc=1
    fi
    # O teto por IP da candidatura pública (RH_CANDIDATURAS_POR_HORA=3): o
    # X-Forwarded-For forjado não muda o endereço que o Node vê.
    local i ip vaga
    vaga=$(mariadb "$DB" -N -e "INSERT INTO rh_recruitment_jobs (title, status) VALUES ('Vaga de ensaio $m', 'aberta'); SELECT LAST_INSERT_ID()" 2>/dev/null || true)
    if [[ $vaga =~ ^[0-9]+$ ]]; then
        mariadb "$DB" -e "DELETE FROM rh_public_submissions WHERE ip_address = '127.0.0.1'" 2>/dev/null || true
        for i in 1 2 3 4; do
            ip="203.0.113.$((RANDOM % 200 + 1))"
            cod=$("${c[@]}" -o /dev/null -w '%{http_code}' -H "Origin: $URL" -H "X-Forwarded-For: $ip" \
                -F "vagaId=$vaga" -F nome=Ficticia -F "email=cand$i-$m@example.com" -F aceite=1 \
                -F "carimbo=$(( $(date +%s) - 30 ))" "$URL/app/api/publico/rh/candidaturas" || true)
            printf '    candidatura %s (XFF forjado %s): HTTP %s\n' "$i" "$ip" "$cod"
        done
        if [[ $cod == 429 ]]; then ok "a 4ª candidatura do mesmo endereço → 429 (o XFF forjado não muda o endereço)"; else aviso "esperado 429 na 4ª candidatura"; rc=1; fi
        local n
        n=$(mariadb "$DB" -N -e "SELECT COUNT(*) FROM rh_public_submissions WHERE ip_address = '127.0.0.1' AND job_id = $vaga" 2>/dev/null || echo '?')
        printf '    envios gravados com o endereço da conexão (127.0.0.1): %s\n' "$n"
        mariadb "$DB" -e "DELETE FROM rh_public_submissions WHERE job_id = $vaga OR ip_address = '127.0.0.1'; DELETE FROM rh_candidates WHERE job_id = $vaga; DELETE FROM rh_recruitment_jobs WHERE id = $vaga" 2>/dev/null || true
    else
        aviso "não consegui criar a vaga de ensaio (rh_recruitment_jobs)"; rc=1
    fi
    return $rc
}
# parte (c) do RH: fim

# ---------------------------------------------------------------------------
# Tarefas agendadas do Node (unificar-tarefa@<nome>; webapp/docs/migracao-total.md
# §4.2 e §8.5): as units de deploy/vps/systemd preenchidas pela MESMA função do
# provisionar.sh (webapp_renderizar_tarefas), e cada tarefa rodada na imitação
# da caixa da unit — o ExecStart com o nome da instância, o usuário, a umask, o
# EnvironmentFile lido como root e as ReadWritePaths da unit e dos complementos —
# contra o banco do ensaio com o usuário de banco de produção (a lista de
# privilégios e as visões). A troca de executor e a trava do PHP são as do
# unificar-executor (deploy/vps/executor.sh), sem systemd: só os passos do banco.
# O que não dá para imitar sem systemd (IPAddressDeny/Allow, MemoryMax,
# OnFailure=) é conferido pelo systemd-analyze verify/security.

# smtp_de_teste — um SMTP local mínimo (só no $SMTP_IP do lo, sem TLS e sem AUTH) que
# aceita tudo e anota UMA linha por mensagem recebida, sem conteúdo nenhum:
# nunca um SMTP de verdade.
smtp_de_teste() {
    : >"$RUN/smtp-recebidas"
    if [[ -f $RUN/smtp.pid ]] && kill -0 "$(cat "$RUN/smtp.pid")" 2>/dev/null; then
        return 0
    fi
    cat >"$RUN/smtp-teste.py" <<'PY'
import socketserver, sys
porta, saida, ip = int(sys.argv[1]), sys.argv[2], sys.argv[3]
class Sessao(socketserver.StreamRequestHandler):
    def handle(self):
        def w(t):
            self.wfile.write((t + "\r\n").encode()); self.wfile.flush()
        w("220 ensaio.test ESMTP")
        dados = False
        para = "-"
        while True:
            linha = self.rfile.readline()
            if not linha:
                return
            if dados:
                if linha in (b".\r\n", b".\n"):
                    dados = False
                    with open(saida, "a") as f:
                        f.write("mensagem " + para + "\n")
                    w("250 2.0.0 recebida")
                continue
            c = linha.decode("latin-1").strip().upper()
            if c.startswith("EHLO"):
                w("250-ensaio.test"); w("250 8BITMIME")
            elif c.startswith("RCPT"):
                para = c.split(":", 1)[-1].strip(" <>").lower() or "-"
                w("250 ok")
            elif c.startswith(("HELO", "MAIL", "RSET", "NOOP")):
                w("250 ok")
            elif c == "DATA":
                w("354 termine com ."); dados = True
            elif c == "QUIT":
                w("221 tchau"); return
            else:
                w("502 comando desconhecido")
socketserver.ThreadingTCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer((ip, porta), Sessao) as s:
    s.serve_forever()
PY
    if ! ip -4 -o addr show dev lo | grep -qF " $SMTP_IP/"; then
        ip addr add "$SMTP_IP/32" dev lo
        echo "$SMTP_IP" >"$RUN/smtp-ip"
    fi
    python3 "$RUN/smtp-teste.py" "$SMTP_PORTA" "$RUN/smtp-recebidas" "$SMTP_IP" >"$LOG/smtp.log" 2>&1 &
    echo $! >"$RUN/smtp.pid"
    local i
    for i in 1 2 3 4 5 6 7 8 9 10; do
        (exec 3<>"/dev/tcp/$SMTP_IP/$SMTP_PORTA") 2>/dev/null && break
        sleep 0.3
    done
    [[ $i -lt 10 ]] || erro "o SMTP de teste não subiu na porta $SMTP_PORTA"
    ok "SMTP de teste em $SMTP_IP:$SMTP_PORTA (pid $(cat "$RUN/smtp.pid"); anota só a contagem)"
}

# executar_tarefa_na_caixa NOME — a unificar-tarefa@NOME.service preenchida,
# em primeiro plano, como o systemd a rodaria; devolve o código de saída do
# comando e a saída dele (o "journal").
executar_tarefa_na_caixa() {
    local nome=$1 unit=$ETC/systemd/unificar-tarefa@.service
    [[ -f $unit ]] || erro "rode '$0 tarefas' (as units não foram preenchidas)"
    local rw=() linha p usuario dir_trab umask_unit envarq exec_start
    while IFS= read -r linha; do
        for p in ${linha#ReadWritePaths=}; do rw+=("${p#-}"); done
    done < <(cat "$unit" "$ETC/systemd/unificar-tarefa@$nome.service.d"/*.conf 2>/dev/null | grep '^ReadWritePaths=' || true)
    usuario=$(grep '^User=' "$unit" | cut -d= -f2)
    dir_trab=$(grep '^WorkingDirectory=' "$unit" | cut -d= -f2-)
    umask_unit=$(grep '^UMask=' "$unit" | cut -d= -f2)
    envarq=$(grep '^EnvironmentFile=' "$unit" | cut -d= -f2-)
    exec_start=$(grep '^ExecStart=' "$unit" | cut -d= -f2-)
    exec_start=${exec_start//%i/$nome}
    # shellcheck disable=SC2086  # o ExecStart é dividido em palavras, como o systemd faz
    unshare -m -- bash -s -- "$usuario" "$umask_unit" "$dir_trab" "$envarq" "${#rw[@]}" "${rw[@]}" $exec_start <<'CAIXA'
set -euo pipefail
usuario=$1 umask_unit=$2 dir_trab=$3 envarq=$4 n=$5
shift 5
rw=("${@:1:$n}")
shift "$n"
mount --make-rprivate /
for p in "${rw[@]}"; do
    [[ -d $p ]] && mount --bind "$p" "$p"
done
mount -t tmpfs -o mode=1777,size=64m tmpfs /tmp
mount -t tmpfs -o mode=1777,size=16m tmpfs /var/tmp
mount -t tmpfs -o mode=0755,size=1m tmpfs /home
mount -t tmpfs -o mode=0700,size=1m tmpfs /root
mount -o remount,bind,ro /
if touch /var/lib/.teste-caixa-$$ 2>/dev/null; then
    rm -f /var/lib/.teste-caixa-$$
    echo "ERRO: a caixa não ficou somente leitura" >&2
    exit 97
fi
mapfile -t vars < <(grep -E '^[A-Z0-9_]+=' "$envarq" | sed -E 's/^([A-Z0-9_]+)="(.*)"$/\1=\2/')
cd "$dir_trab"
umask "$umask_unit"
exec setpriv --reuid="$usuario" --regid="$usuario" --init-groups --no-new-privs \
    --bounding-set=-all --inh-caps=-all -- \
    env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    HOME=/nonexistent USER="$usuario" LOGNAME="$usuario" LANG=C.UTF-8 "${vars[@]}" "$@"
CAIXA
}

# tarefas_chat — a retenção do chat (chat-retencao; webapp/docs/porte-chat.md
# §3.6 e §14) pela unit, na caixa imitada, com o usuário de banco de
# produção. Chamada de dentro de tarefas() (usa ex, rodar, registro, codigo e
# saida de lá), com o executor já em "node". Dados fictícios: um canal com
# prazo de 7 dias, uma mensagem vencida com anexo, uma recente, uma excluída
# (noutro canal, sem prazo) com texto e anexo, e um arquivo de controle nos
# emojis. Os arquivos são gravados pelo usuário do PHP, como o chat do PHP.
#   a. executor php: a unit roda e não faz nada;
#   b. executor node, pasta dos anexos como o permissoes.sh a deixa hoje (do
#      PHP, 0750): a rotina vê a pasta sem gravação (EACCES) e sai com 1
#      ANTES de apagar qualquer linha;
#   c. a pasta com o dono do modo "sem PHP" (etapa 11, plano §8.3; imitado
#      aqui com chown) mas a unit SEM o complemento anexos.conf: o disco é
#      somente leitura para ela (EROFS) e a rotina recusa do mesmo jeito;
#   d. com o complemento: apaga a vencida e os dois anexos, limpa o texto da
#      excluída, mantém a recente e não toca nos emojis; registro "ok";
#   e. o permissoes.sh devolve a pasta ao PHP.
tarefas_chat() {
    local rc=0 uid canal canal2 velha nova excl a1 a2 f1 f2 controle conf
    local anexos=$RAIZ/uploads/chat/attachments
    conf=$ETC/systemd/unificar-tarefa@chat-retencao.service.d/anexos.conf
    msg "5. Retenção do chat (chat-retencao): só com o executor node e só apagando na pasta dos anexos"
    if [[ -f $conf ]] && grep -qx "ReadWritePaths=-$anexos" "$conf"; then
        ok "complemento da unit: ReadWritePaths=-${anexos#"$EB"/} e nenhuma outra pasta"
    else
        aviso "complemento anexos.conf ausente ou com outra gravação: $(grep '^ReadWritePaths' "$conf" 2>/dev/null)"; rc=1
    fi
    uid=$(mariadb -N -B "$DB" -e "SELECT MIN(id) FROM users")
    a1=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n').txt
    a2=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n').txt
    f1=$anexos/$a1
    f2=$anexos/$a2
    controle=$RAIZ/uploads/chat/emojis/ensaio-controle.png
    # shellcheck disable=SC2016  # os "$1".."$3" são do sh -c
    setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- sh -c \
        'head -c 64 /dev/urandom >"$1"; head -c 64 /dev/urandom >"$2"; head -c 64 /dev/urandom >"$3"' sh "$f1" "$f2" "$controle"
    canal=$(mariadb -N -B "$DB" -e "INSERT INTO chat_channels (name, slug, type, created_by, retention_days)
        VALUES ('Ensaio retenção', 'ensaio-retencao-$a1', 'public', $uid, 7); SELECT LAST_INSERT_ID()")
    canal2=$(mariadb -N -B "$DB" -e "INSERT INTO chat_channels (name, slug, type, created_by)
        VALUES ('Ensaio sem prazo', 'ensaio-sem-prazo-$a1', 'public', $uid); SELECT LAST_INSERT_ID()")
    velha=$(mariadb -N -B "$DB" -e "INSERT INTO chat_messages (channel_id, user_id, content, type, created_at, updated_at)
        VALUES ($canal, $uid, 'Mensagem fictícia vencida', 'text', NOW() - INTERVAL 10 DAY, NOW() - INTERVAL 10 DAY); SELECT LAST_INSERT_ID()")
    nova=$(mariadb -N -B "$DB" -e "INSERT INTO chat_messages (channel_id, user_id, content, type)
        VALUES ($canal, $uid, 'Mensagem fictícia recente', 'text'); SELECT LAST_INSERT_ID()")
    excl=$(mariadb -N -B "$DB" -e "INSERT INTO chat_messages (channel_id, user_id, content, type, deleted_at)
        VALUES ($canal2, $uid, 'Mensagem fictícia excluída', 'text', NOW()); SELECT LAST_INSERT_ID()")
    mariadb "$DB" -e "INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
        VALUES ($velha, $uid, 'a.txt', 'uploads/chat/attachments/$a1', 'text/plain', 64),
               ($excl, $uid, 'b.txt', 'uploads/chat/attachments/$a2', 'text/plain', 64)"
    estado_chat() {
        # "linhas/anexos/texto ARQUIVOS" numa linha só (o mariadb termina com \n).
        local n
        n=$(mariadb -N -B "$DB" -e "SELECT CONCAT_WS('/',
              (SELECT COUNT(*) FROM chat_messages WHERE id IN ($velha, $nova, $excl)),
              (SELECT COUNT(*) FROM chat_message_attachments WHERE message_id IN ($velha, $excl)),
              (SELECT COUNT(*) FROM chat_messages WHERE id = $excl AND content <> ''))")
        printf '%s %s%s%s' "$n" "$([[ -f $f1 ]] && echo A || echo -)" "$([[ -f $f2 ]] && echo B || echo -)" "$([[ -f $controle ]] && echo C || echo -)"
    }
    local intacto="3/2/1 ABC"
    [[ $(estado_chat) == "$intacto" ]] || { aviso "dados fictícios do chat não ficaram como esperado: $(estado_chat)"; rc=1; }

    ex php --confirmar >/dev/null || rc=1
    rodar chat-retencao
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(estado_chat) == "$intacto" ]]; then
        ok "a. executor php: saiu com 0, 'executor é o PHP', nada apagado (linhas, anexos e arquivos intactos)"
    else
        aviso "a. executor php: código $codigo, estado $(estado_chat)"; rc=1
    fi
    ex node --confirmar >/dev/null || rc=1

    rodar chat-retencao
    if [[ $codigo -eq 1 && $saida == *'codigo=EACCES'* && $saida == *'erro=RetencaoChat codigo=PASTA_SEM_GRAVACAO'* \
        && $(estado_chat) == "$intacto" && $(registro chat-retencao) == *'"situacao":"falha"'* ]]; then
        ok "b. pasta dos anexos do PHP (0750): sem gravação (EACCES), saiu com 1 (a unit ficaria em failed) sem apagar nenhuma linha"
    else
        aviso "b. pasta do PHP: código $codigo, estado $(estado_chat), registro $(registro chat-retencao | head -c 120)"; rc=1
    fi

    chown -h "$USUARIO_WEBAPP:$USUARIO_WEBAPP" -- "$anexos" "$f1" "$f2"
    mv -f -- "$conf" "$conf.fora"
    rodar chat-retencao
    mv -f -- "$conf.fora" "$conf"
    if [[ $codigo -eq 1 && $saida == *'codigo=EROFS'* && $(estado_chat) == "$intacto" ]]; then
        ok "c. pasta do Node, unit SEM o complemento: disco somente leitura (EROFS), saiu com 1 sem apagar nada"
    else
        aviso "c. sem o complemento: código $codigo, estado $(estado_chat)"; rc=1
    fi

    rodar chat-retencao
    if [[ $codigo -eq 0 && $(estado_chat) == "2/0/0 --C" && $(registro chat-retencao) == *'"situacao":"ok"'* \
        && $(registro chat-retencao) == *'"arquivosApagados":2'* ]]; then
        ok "d. com o complemento: a vencida e os 2 anexos (linha e arquivo) apagados, o texto da excluída limpo, a recente e os emojis intactos; registro ok"
    else
        aviso "d. com o complemento: código $codigo, estado $(estado_chat), registro $(registro chat-retencao | head -c 200)"; rc=1
    fi
    if grep -qiE 'fictícia|ensaio|attachments|\.txt' <<<"$saida"; then
        aviso "o journal da retenção tem texto, nome de canal ou de arquivo"; rc=1
    else
        ok "o journal da retenção só com contagens: $(grep -o 'situacao=[a-z]*.*' <<<"$saida" | head -c 160)"
    fi

    permissoes_com_webapp >/dev/null
    if [[ $(stat -c '%U:%G %a' "$anexos") == "$USUARIO_APP:$USUARIO_APP 750" ]]; then
        ok "e. o permissoes.sh devolveu uploads/chat/attachments ao PHP (0750)"
    else
        aviso "e. uploads/chat/attachments ficou $(stat -c '%U:%G %a' "$anexos")"; rc=1
    fi
    rm -f -- "$controle"
    mariadb "$DB" -e "DELETE FROM chat_messages WHERE channel_id IN ($canal, $canal2); DELETE FROM chat_channels WHERE id IN ($canal, $canal2)"
    return $rc
}

# tarefas_rh — a rotina do RH (rh-rotina; webapp/docs/porte-rh.md §3.3 e
# §16) pela unit, na caixa imitada, com o usuário de banco de produção.
# Chamada de dentro de tarefas() (usa ex, rodar, registro, codigo e saida de
# lá), com o executor já em "node". Dados fictícios (nenhum dado de pessoa
# real): uma notificação lida e velha do módulo rh, um vencimento renovado
# ainda marcado como avisado (de um funcionário fictício), um envio velho do
# formulário público e, gravados pelo usuário do PHP como o Upload do PHP
# grava, dois órfãos velhos (um na raiz privada storage/uploads/rh/documents,
# outro na pública legada uploads/rh/certificates), um órfão de hoje (menos
# de 24 h) e um arquivo velho com nome que o upload do RH não gera.
#   a. executor php: a unit roda e não faz nada;
#   b. executor node, pastas como o permissoes.sh as deixa hoje (do PHP): as
#      linhas do banco são tratadas, a varredura de órfãos não lê as pastas
#      (EACCES), nada é apagado do disco e a tarefa sai com 1
#      (LimpezaRh PASTA_SEM_ACESSO; a unit ficaria em failed);
#   c. as pastas com o dono do modo "sem PHP" (etapa 11, plano §8.3; imitado
#      aqui com chown e o grupo do Node na travessia de storage/) mas a unit
#      SEM o complemento rh.conf: o disco é somente leitura para ela (EROFS),
#      nada sai e a tarefa sai com 1 (ORFAOS_NAO_APAGADOS);
#   d. com o complemento: os dois órfãos velhos saem, o de hoje e o de nome
#      estranho ficam (este contado "na dúvida"); registro "ok";
#   e. o permissoes.sh devolve as pastas ao PHP.
tarefas_rh() {
    local rc=0 uid fid conf criou_legada=0
    local privada=$RAIZ/storage/uploads/rh legada=$RAIZ/uploads/rh
    local f_priv f_leg f_hoje f_duvida
    conf=$ETC/systemd/unificar-tarefa@rh-rotina.service.d/rh.conf
    msg "5c. Rotina do RH (rh-rotina): só com o executor node e só apagando nas pastas de órfãos"
    # Revisão 1 da etapa 6c (seg1-04): mais a complaints/ da raiz privada (o
    # passo canal recria o anexo da área de espera na pasta final).
    local esperado="ReadWritePaths=-$privada/documents -$privada/certificates -$privada/resumes -$legada/documents -$legada/certificates -$legada/resumes -$privada/complaints"
    if [[ -f $conf ]] && [[ $(grep -c '^ReadWritePaths=' "$conf") -eq 1 ]] && grep -qxF "$esperado" "$conf"; then
        ok "complemento da unit: ReadWritePaths nas três pastas de órfãos das duas raízes e na complaints/ privada (nem a complaints/ legada nem as públicas)"
    else
        aviso "complemento rh.conf ausente ou com outra gravação: $(grep '^ReadWritePaths' "$conf" 2>/dev/null)"; rc=1
    fi
    if [[ ! -d $legada/certificates ]]; then
        criou_legada=1
        setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- mkdir -m 0750 "$legada/certificates"
    fi
    hex() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
    f_priv=$privada/documents/$(hex)_1.pdf
    f_leg=$legada/certificates/$(hex)_2.pdf
    f_hoje=$privada/documents/$(hex)_3.pdf
    f_duvida=$privada/documents/ensaio-duvida.txt
    # shellcheck disable=SC2016  # os "$1".."$4" são do sh -c
    setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- sh -c '
        for f in "$1" "$2" "$3" "$4"; do head -c 64 /dev/urandom >"$f"; done
        touch -d "3 days ago" "$1" "$2" "$4"' sh "$f_priv" "$f_leg" "$f_hoje" "$f_duvida"
    uid=$(mariadb -N -B "$DB" -e "SELECT MIN(id) FROM users")
    mariadb "$DB" -e "DELETE FROM notifications WHERE type = 'ensaio.rh';
        DELETE FROM rh_employees WHERE cpf = '000.000.091-91';
        DELETE FROM rh_public_submissions WHERE ip_address = '192.0.2.91'"
    fid=$(mariadb -N -B "$DB" -e "INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date)
        VALUES ('Funcionário fictício do ensaio', '000.000.091-91', '1990-01-01', 'O', CURDATE()); SELECT LAST_INSERT_ID()")
    mariadb "$DB" <<SQL
INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
    VALUES ($uid, 'rh', 'ensaio.rh', 'Ensaio da rotina do RH', NOW() - INTERVAL 91 DAY, NOW() - INTERVAL 91 DAY);
INSERT INTO rh_expirations (employee_id, type, title, expiry_date, notified_expired_at)
    VALUES ($fid, 'outro', 'Ensaio da rotina', CURDATE() + INTERVAL 60 DAY, NOW() - INTERVAL 1 DAY);
INSERT INTO rh_public_submissions (ip_address, submitted_at) VALUES ('192.0.2.91', NOW() - INTERVAL 31 DAY);
SQL
    estado_rh() {
        # "notificação/marca/envio ARQUIVOS" numa linha só.
        local n
        n=$(mariadb -N -B "$DB" -e "SELECT CONCAT_WS('/',
              (SELECT COUNT(*) FROM notifications WHERE type = 'ensaio.rh'),
              (SELECT COUNT(*) FROM rh_expirations WHERE employee_id = $fid AND notified_expired_at IS NOT NULL),
              (SELECT COUNT(*) FROM rh_public_submissions WHERE ip_address = '192.0.2.91'))")
        printf '%s %s%s%s%s' "$n" "$([[ -f $f_priv ]] && echo P || echo -)" "$([[ -f $f_leg ]] && echo L || echo -)" \
            "$([[ -f $f_hoje ]] && echo H || echo -)" "$([[ -f $f_duvida ]] && echo D || echo -)"
    }
    local intacto="1/1/1 PLHD"
    [[ $(estado_rh) == "$intacto" ]] || { aviso "dados fictícios do RH não ficaram como esperado: $(estado_rh)"; rc=1; }
    # parte (c) do RH: início — uma denúncia fictícia aberta na hora cheia
    # anterior (o created_at do canal é truncado à hora, DR219): o passo
    # "canal" no começo da rotina a conta e avisa a comissão uma vez só. A
    # hora vai no fuso da sessão do Node e do PHP (-03:00, packages/db
    # conexao.ts; db.timezone do PHP), não no do servidor do ensaio.
    # Junção da etapa 6c: as rodadas da parte (b) acima (5b) já rodaram a
    # rh-rotina com o executor do Node, e o passo "canal" gravou o marcador
    # da última hora tratada (a anterior); sem apagá-lo, a denúncia fictícia
    # cairia numa hora já tratada. Sem marcador, a primeira rodada volta às
    # últimas 72 horas, como na etapa 6c sozinha.
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key = 'tarefas.rh-rotina.canal_ate_hora'"
    local den
    den=$(mariadb -N -B "$DB" -e "SET time_zone = '-03:00'; INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
        VALUES (CONCAT('ENS-', LPAD(FLOOR(RAND() * 1e9), 9, '0')), REPEAT('0', 64), 'outro', 'Ensaio', 'Ensaio', 'nova',
                DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00'), NOW()); SELECT LAST_INSERT_ID()")
    # parte (c) do RH: fim

    ex php --confirmar >/dev/null || rc=1
    rodar rh-rotina
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(estado_rh) == "$intacto" && $saida != *'canal:'* && $saida != *'aniversarios:'* ]]; then
        ok "a. executor php: saiu com 0, 'executor é o PHP', nada apagado (linhas e arquivos intactos), nem o canal nem os aniversários rodaram"
    else
        aviso "a. executor php: código $codigo, estado $(estado_rh)"; rc=1
    fi
    ex node --confirmar >/dev/null || rc=1

    rodar rh-rotina
    if [[ $codigo -eq 1 && $saida == *'erro=LimpezaRh codigo=PASTA_SEM_ACESSO'* && $(estado_rh) == "0/0/0 PLHD" \
        && $(registro rh-rotina) == *'"situacao":"falha"'* ]]; then
        ok "b. pastas do PHP: as 3 linhas do banco tratadas, a varredura não leu as pastas (EACCES), nenhum arquivo apagado, saiu com 1 (PASTA_SEM_ACESSO; a unit ficaria em failed)"
    else
        aviso "b. pastas do PHP: código $codigo, estado $(estado_rh), registro $(registro rh-rotina | head -c 160)"; rc=1
    fi
    # parte (c) do RH: início — os passos da parte (c) vêm antes da limpeza e
    # rodam mesmo com ela falhando; o canal com os privilégios do usuário de
    # produção (sem "canalSemAcesso"), só contagens no journal.
    local l_canal l_aniv avisos_den
    l_canal=$(grep -o 'canal: [0-9]* denúncia(s), [0-9]* resposta(s), [0-9]* notificação(ões)' <<<"$saida" | head -1)
    l_aniv=$(grep -o 'aniversarios: [0-9]* aniversariante(s), [0-9]* aviso(s)' <<<"$saida" | head -1)
    avisos_den=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE module = 'rh' AND link LIKE '%page=complaints&action=show&id=$den'")
    if [[ $l_canal =~ ^canal:\ [1-9][0-9]*\ denúncia && -n $l_aniv && $(registro rh-rotina) != *canalSemAcesso* \
        && $(registro rh-rotina) != *'"canal"'* && $(registro rh-rotina) != *'"aniversarios"'* ]]; then
        ok "b. parte (c) no começo da rotina, com o executor node: '$l_canal' e '$l_aniv' ($avisos_den aviso(s) da comissão gravado(s) para a denúncia fictícia)"
    else
        aviso "b. parte (c): canal='$l_canal' aniversarios='$l_aniv' registro $(registro rh-rotina | head -c 240)"; rc=1
    fi
    # parte (c) do RH: fim

    # O modo "sem PHP" imitado: as pastas do RH do Node; storage/ e
    # storage/uploads/ o Node já atravessa (0710 do grupo dele, o permissoes.sh
    # com o app ligado, por causa da Manutenção) — o chgrp só garante. O
    # permissoes.sh desfaz no e.
    chown -R -h "$USUARIO_WEBAPP:$USUARIO_WEBAPP" -- "$privada" "$legada/certificates"
    chgrp -h "$USUARIO_WEBAPP" -- "$RAIZ/storage" "$RAIZ/storage/uploads"
    mv -f -- "$conf" "$conf.fora"
    rodar rh-rotina
    mv -f -- "$conf.fora" "$conf"
    if [[ $codigo -eq 1 && $saida == *'erro=LimpezaRh codigo=ORFAOS_NAO_APAGADOS'* && $(estado_rh) == "0/0/0 PLHD" ]]; then
        ok "c. pastas do Node, unit SEM o complemento: disco somente leitura (EROFS), saiu com 1 (ORFAOS_NAO_APAGADOS) sem apagar nada"
    else
        aviso "c. sem o complemento: código $codigo, estado $(estado_rh)"; rc=1
    fi

    rodar rh-rotina
    if [[ $codigo -eq 0 && $(estado_rh) == "0/0/0 --HD" && $(registro rh-rotina) == *'"situacao":"ok"'* \
        && $(registro rh-rotina) == *'"orfaosRemovidos":2'* && $(registro rh-rotina) == *'"orfaosNaDuvida":1'* \
        && $(registro rh-rotina) != *comErro* ]]; then
        ok "d. com o complemento: os 2 órfãos velhos (raiz privada e pública legada) apagados, o de hoje e o de nome estranho intactos (1 na dúvida), as 11 colunas de arquivo lidas pelo usuário de produção; registro ok"
    else
        aviso "d. com o complemento: código $codigo, estado $(estado_rh), registro $(registro rh-rotina | head -c 240)"; rc=1
    fi
    # parte (c) do RH: repetir a rotina não repete o aviso da comissão
    local avisos_den2
    avisos_den2=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE module = 'rh' AND link LIKE '%page=complaints&action=show&id=$den'")
    if [[ $avisos_den2 == "$avisos_den" && $saida == *'canal: '*' 0 notificação(ões)'* ]]; then
        ok "d. parte (c): as execuções seguintes não repetiram o aviso da denúncia ($avisos_den2 aviso(s); '$(grep -o 'canal: .*ões)' <<<"$saida" | head -1)')"
    else
        aviso "d. parte (c): avisos da denúncia $avisos_den → $avisos_den2; $(grep -o 'canal: .*ões)' <<<"$saida" | head -1)"; rc=1
    fi
    # (O nome fixo da contagem, orfaosNaDuvida, pode aparecer; o arquivo
    # "ensaio-duvida.txt", a pasta e o texto fictício, nunca.)
    if grep -qiE 'fictíci|ensaio|\.pdf|\.txt|uploads/|storage/' <<<"$saida"; then
        aviso "o journal da rotina do RH tem nome de arquivo, pasta ou texto"; rc=1
    else
        ok "o journal da rotina do RH só com contagens: $(grep -o 'situacao=[a-z]*.*' <<<"$saida" | head -c 160)"
    fi

    permissoes_com_webapp >/dev/null
    local donos
    donos="$(stat -c '%U:%G %a' "$RAIZ/storage") | $(stat -c '%U:%G %a' "$privada") | $(stat -c '%U:%G %a' "$privada/documents") | $(stat -c '%U:%G %a' "$legada/certificates")"
    if [[ $donos == "$USUARIO_APP:$USUARIO_WEBAPP 710 | $USUARIO_APP:$USUARIO_APP 770 | $USUARIO_APP:$USUARIO_APP 770 | $USUARIO_APP:$USUARIO_APP 750" ]]; then
        ok "e. o permissoes.sh devolveu a raiz privada do RH e a pasta legada ao PHP, e storage/ só atravessável pelo Node ($donos)"
    else
        aviso "e. depois do permissoes.sh: $donos"; rc=1
    fi
    rm -f -- "$f_priv" "$f_leg" "$f_hoje" "$f_duvida"
    if [[ $criou_legada -eq 1 ]]; then rmdir -- "$legada/certificates" 2>/dev/null || true; fi
    mariadb "$DB" -e "DELETE FROM notifications WHERE type = 'ensaio.rh';
        DELETE FROM notifications WHERE module = 'rh' AND link LIKE '%page=complaints&action=show&id=$den';
        DELETE FROM rh_complaints WHERE id = $den;
        DELETE FROM rh_employees WHERE id = $fid;
        DELETE FROM rh_public_submissions WHERE ip_address = '192.0.2.91'"
    return $rc
}

# tarefas_rh_b — os passos da parte (b) da rh-rotina (vencimentos e vacinas;
# webapp/docs/porte-rh.md §21.4, RHB20–RHB27 e RHB65, e §31) pela unit, na
# caixa imitada, com o usuário de banco de produção. Chamada de dentro de
# tarefas() antes de tarefas_rh (usa ex, rodar, registro, codigo e saida de
# lá). Dados fictícios: um gestor @example.com com expirations.edit e
# vaccines.edit, um funcionário fictício (CPF do padrão de teste) com o
# conselho vencendo em 15 dias, um vencimento na janela de aviso, um vencido
# e o reforço da dT vencido. As pastas do RH são do PHP (como o permissoes.sh
# as deixa até a etapa 11): a limpeza de órfãos sai com 1 (PASTA_SEM_ACESSO)
# DEPOIS dos passos da parte (b), que rodam antes dela, na ordem do cron do
# PHP, e o registro fica "falha" com as contagens vazias (elas ficam no
# journal).
#   a. executor php: nada é avisado, nenhuma marca;
#   b. executor node: um aviso ao gestor por vencimento (próximo e vencido),
#      um do conselho e um da vacina, as marcas notified_at /
#      notified_expired_at / expired_notified_at gravadas, um e-mail por
#      vencimento na fila (o e-mail do ensaio está ligado) e a renovação da
#      vacina aberta; o journal e o registro só com ids e contagens;
#   c. a rodada seguinte não repete nada (as marcas);
#   d. sem a marca do vencimento próximo e sem o aviso dele, duas rodadas ao
#      mesmo tempo avisam e enfileiram uma vez só (a reserva da marca, XR104);
#   e. executor php de novo: sem a marca, nada é avisado (quem avisaria é o
#      cron.php), e as marcas gravadas pelo PHP valem para o Node na virada.
tarefas_rh_b() {
    local rc=0 gid fid eaid ebid vid dose saida_a saida_b
    msg "5b. Rotina do RH, parte (b): vencimentos e vacinas, só com o executor node, avisos e e-mails sem repetir"
    rh_b_limpar() {
        mariadb "$DB" <<'SQL'
DELETE q FROM mail_queue q WHERE q.to_email IN ('ensaio-rh-gestor@example.com', 'ensaio-rh-func@example.com');
DELETE n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'ensaio-rh-gestor';
DELETE FROM rh_employees WHERE cpf = '000.000.092-92';
DELETE g FROM permission_grants g JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id WHERE u.username = 'ensaio-rh-gestor';
DELETE FROM users WHERE username = 'ensaio-rh-gestor';
SQL
    }
    rh_b_limpar
    # As datas em São Paulo (o "hoje" da rotina é o de -03:00; o cliente daqui pode estar em UTC).
    local hoje
    hoje=$(TZ=America/Sao_Paulo date +%F)
    gid=$(mariadb -N -B "$DB" -e "INSERT INTO users (name, username, email, password_hash, active)
        VALUES ('Gestor do RH fictício', 'ensaio-rh-gestor', 'ensaio-rh-gestor@example.com', 'x', 1); SELECT LAST_INSERT_ID()")
    mariadb "$DB" -e "INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
        VALUES ('user', $gid, 'rh', 'expirations.edit', 1), ('user', $gid, 'rh', 'vaccines.edit', 1)"
    fid=$(mariadb -N -B "$DB" -e "INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status, email,
            regional_council, council_number, council_expiry)
        VALUES ('Funcionário fictício b do ensaio', '000.000.092-92', '1990-01-01', 'O', '2015-01-01', 'ativo',
            'ensaio-rh-func@example.com', 'COREN', 'ENSAIO-92', '$hoje' + INTERVAL 15 DAY); SELECT LAST_INSERT_ID()")
    eaid=$(mariadb -N -B "$DB" -e "INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES ($fid, 'outro', 'Ensaio vencimento proximo', '$hoje' + INTERVAL 10 DAY, 30); SELECT LAST_INSERT_ID()")
    ebid=$(mariadb -N -B "$DB" -e "INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES ($fid, 'outro', 'Ensaio vencimento vencido', '$hoje' - INTERVAL 1 DAY, 30); SELECT LAST_INSERT_ID()")
    vid=$(mariadb -N -B "$DB" -e "SELECT id FROM rh_vaccines WHERE \`key\` = 'dt_dtpa' AND active = 1 LIMIT 1")
    if [[ -n $vid ]]; then
        mariadb "$DB" -e "INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
            VALUES ($fid, $vid, 'dose', 1, '2010-01-04', 1), ($fid, $vid, 'dose', 2, '2010-03-08', 1), ($fid, $vid, 'dose', 3, '2010-05-10', 1)"
        dose=$(mariadb -N -B "$DB" -e "INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, dose_label, applied_at, verified)
            VALUES ($fid, $vid, 'dose', 4, 'Reforço', '$hoje' - INTERVAL 10 YEAR - INTERVAL 30 DAY, 1); SELECT LAST_INSERT_ID()")
    else
        aviso "o catálogo do banco do ensaio não tem a dT (dt_dtpa): a parte da vacina fica de fora"; rc=1
        dose=0
    fi
    local link_a="index.php?m=rh&page=expirations&action=edit&id=$eaid"
    local link_b="index.php?m=rh&page=expirations&action=edit&id=$ebid"
    local link_f="index.php?m=rh&page=employees&action=show&id=$fid"
    # "aviso A/aviso B/conselho/vacina | marcas A,B,dose | e-mails A/B | renovações"
    estado_rh_b() {
        mariadb -N -B "$DB" -e "SELECT CONCAT(
            (SELECT COUNT(*) FROM notifications WHERE user_id = $gid AND module = 'rh' AND link = '$link_a'), '/',
            (SELECT COUNT(*) FROM notifications WHERE user_id = $gid AND module = 'rh' AND link = '$link_b'), '/',
            (SELECT COUNT(*) FROM notifications WHERE user_id = $gid AND module = 'rh' AND link = '$link_f'), '/',
            (SELECT COUNT(*) FROM notifications WHERE user_id = $gid AND module = 'rh' AND link = '$link_f#tabVacinas'), ' | ',
            (SELECT IF(notified_at IS NULL, '-', 'A') FROM rh_expirations WHERE id = $eaid),
            (SELECT IF(notified_expired_at IS NULL, '-', 'B') FROM rh_expirations WHERE id = $ebid),
            COALESCE((SELECT IF(expired_notified_at IS NULL, '-', 'V') FROM rh_employee_vaccines WHERE id = $dose), '-'), ' | ',
            (SELECT COUNT(*) FROM mail_queue WHERE to_email = 'ensaio-rh-gestor@example.com' AND ref_type = 'expiration' AND ref_id = $eaid), '/',
            (SELECT COUNT(*) FROM mail_queue WHERE to_email = 'ensaio-rh-gestor@example.com' AND ref_type = 'expiration' AND ref_id = $ebid), ' | ',
            (SELECT COUNT(*) FROM rh_vaccine_requests WHERE employee_id = $fid AND status IN ('aberta', 'enviada')))"
    }
    # O journal e o registro: só ids e contagens (decisão do dono de 23/12/2026,
    # item 2): nada do nome, do título do vencimento, do conselho, da vacina ou do e-mail.
    journal_rh_b_limpo() { ! grep -qiE 'fictício|Ensaio vencimento|ENSAIO-92|COREN|example\.com|Reforço|\bdT\b|difteria' <<<"$1"; }

    ex php --confirmar >/dev/null || rc=1
    rodar rh-rotina
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(estado_rh_b) == "0/0/0/0 | --- | 0/0 | 0" ]]; then
        ok "a. executor php: saiu com 0, 'executor é o PHP'; nenhum aviso, nenhuma marca, nenhum e-mail, nenhuma renovação"
    else
        aviso "a. executor php: código $codigo, estado $(estado_rh_b)"; rc=1
    fi

    ex node --confirmar >/dev/null || rc=1
    rodar rh-rotina
    local esperado_b="1/1/1/1 | ABV | 1/1 | 1" reg_b
    reg_b=$(registro rh-rotina)
    # As contagens saem no journal a cada passo. No registro do núcleo elas só
    # ficam quando a rotina termina: com a limpeza saindo por PASTA_SEM_ACESSO
    # (pastas do PHP até a etapa 11), o registro é situacao "falha" com
    # contagens vazias, e o journal guarda as contagens da parte (b).
    if [[ $(estado_rh_b) == "$esperado_b" ]] \
          && grep -qE '\[rh\] vencimentos: próximos [1-9][0-9]*, vencidos [1-9]' <<<"$saida" \
          && grep -qE '\[rh\] vacinas: avaliados [0-9]+, avisos [1-9]' <<<"$saida"; then
        ok "b. executor node: um aviso ao gestor por vencimento (próximo e vencido), um do conselho e um da vacina; as três marcas gravadas; um e-mail por vencimento na fila; a renovação da vacina aberta (estado $esperado_b); as contagens no journal"
    else
        aviso "b. executor node: código $codigo, estado $(estado_rh_b) (esperado $esperado_b), journal $(grep -o '\[rh\] v[a-z]*:.*' <<<"$saida" | head -2 | tr '\n' ' ' | head -c 240)"; rc=1
    fi
    if [[ $codigo -eq 1 && $saida == *'codigo=PASTA_SEM_ACESSO'* && $reg_b == *'"situacao":"falha"'* ]]; then
        ok "b. com as pastas do RH ainda do PHP, a limpeza de órfãos (o último passo) saiu com 1 depois dos passos da parte (b), como antes da etapa 11; o registro diz falha (contagens só no journal)"
    elif [[ $codigo -eq 0 && $reg_b == *'"vencimentosNotificacoes":'[1-9]* && $reg_b == *'"vacinasAvisos":'[1-9]* ]]; then
        ok "b. a rh-rotina terminou com 0 e o registro traz as contagens da parte (b)"
    else
        aviso "b. a rh-rotina saiu com $codigo sem ser pela pasta do PHP, ou o registro não confere: $(head -c 240 <<<"$reg_b")"; rc=1
    fi
    if journal_rh_b_limpo "$saida$reg_b"; then
        ok "o journal e o registro da parte (b) só com ids e contagens: $(grep -o '\[rh\] vencimentos:.*' <<<"$saida" | head -1 | head -c 160)"
    else
        aviso "o journal ou o registro da rh-rotina tem nome, título, conselho, vacina ou e-mail"; rc=1
    fi

    rodar rh-rotina
    if [[ $(estado_rh_b) == "$esperado_b" ]]; then
        ok "c. a rodada seguinte (a hora seguinte do timer) não repetiu aviso, e-mail nem renovação"
    else
        aviso "c. segunda rodada: estado $(estado_rh_b) (esperado $esperado_b)"; rc=1
    fi

    # Sem a marca e o aviso do vencimento próximo: duas rodadas AO MESMO TEMPO.
    mariadb "$DB" -e "UPDATE rh_expirations SET notified_at = NULL WHERE id = $eaid;
        DELETE FROM notifications WHERE user_id = $gid AND link = '$link_a';
        DELETE FROM mail_queue WHERE ref_type = 'expiration' AND ref_id = $eaid"
    saida_a=$RUN/rh-b-a.txt saida_b=$RUN/rh-b-b.txt
    executar_tarefa_na_caixa rh-rotina >"$saida_a" 2>&1 &
    local pa=$!
    executar_tarefa_na_caixa rh-rotina >"$saida_b" 2>&1 &
    local pb=$!
    wait "$pa" || true
    wait "$pb" || true
    sed 's/^/      journal A: /' "$saida_a"
    sed 's/^/      journal B: /' "$saida_b"
    if [[ $(estado_rh_b) == "$esperado_b" ]]; then
        ok "d. duas rodadas ao mesmo tempo: um aviso e um e-mail só do vencimento próximo$(grep -qh 'já há uma execução' "$saida_a" "$saida_b" && echo ' (a segunda saiu pela trava)')"
    else
        aviso "d. duas rodadas ao mesmo tempo: estado $(estado_rh_b) (esperado $esperado_b)"; rc=1
    fi
    rm -f "$saida_a" "$saida_b"

    # O executor de volta ao PHP: sem a marca, o Node não avisa (quem avisa é o
    # cron.php); com a marca do PHP gravada, o Node não repete na virada.
    mariadb "$DB" -e "UPDATE rh_expirations SET notified_at = NULL WHERE id = $eaid;
        DELETE FROM notifications WHERE user_id = $gid AND link = '$link_a';
        DELETE FROM mail_queue WHERE ref_type = 'expiration' AND ref_id = $eaid"
    ex php --confirmar >/dev/null || rc=1
    rodar rh-rotina
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(estado_rh_b) == "0/1/1/1 | -BV | 0/1 | 1" ]]; then
        ok "e. executor php: o vencimento sem marca não é avisado pelo Node"
    else
        aviso "e. executor php: código $codigo, estado $(estado_rh_b)"; rc=1
    fi
    mariadb "$DB" -e "UPDATE rh_expirations SET notified_at = NOW() WHERE id = $eaid"
    ex node --confirmar >/dev/null || rc=1
    rodar rh-rotina
    if [[ $(estado_rh_b) == "0/1/1/1 | ABV | 0/1 | 1" ]]; then
        ok "e. a marca gravada pelo PHP (notified_at) vale para o Node na virada: nenhum aviso nem e-mail repetido"
    else
        aviso "e. depois da marca do PHP: estado $(estado_rh_b)"; rc=1
    fi
    rh_b_limpar
    return $rc
}

# ---- Meu espaço e Assistente (etapa 8, webapp/docs/porte-meu-espaco.md §15): início --
#
# tarefas_meu — os lembretes da agenda (meu-lembretes, MS33/DMS1) pela unit,
# na caixa imitada, com o usuário de banco de produção. Chamada de dentro de
# tarefas() (usa ex, rodar, registro, codigo e saida de lá). Dados fictícios,
# só em ASCII (o cliente mariadb do ensaio fala latin1: acento e o "·" do
# aviso voltariam trocados na comparação): uma pessoa ativa e uma desativada, cada uma com um compromisso cujo
# lembrete venceu há 2 minutos, e um terceiro com o lembrete daqui a 30
# minutos; a marca d'água meu.lembretes.ate 10 minutos atrás.
#   a. executor php: a unit roda e não faz nada (nenhum aviso, marca igual);
#   b. executor node: 1 aviso no sino (só a pessoa ativa), 2 compromissos na
#      janela, marca adiantada, registro "ok" e o journal só com contagens;
#   c. de novo em seguida: nada repete (a janela começa na marca nova).
tarefas_meu() {
    local rc=0 ativa inativa marca_antes marca titulo msg_aviso
    local sp='TZ=America/Sao_Paulo'
    hora_sp() { env "$sp" date -d "$1" '+%F %T'; }
    msg "5d. Lembretes da agenda (meu-lembretes): só com o executor node, um aviso por lembrete"
    if [[ -f $ETC/systemd/unificar-tarefa@meu-lembretes.timer ]] \
        && grep -qx 'OnCalendar=\*:0/5' "$ETC/systemd/unificar-tarefa@meu-lembretes.timer" \
        && [[ ! -d $ETC/systemd/unificar-tarefa@meu-lembretes.service.d ]]; then
        ok "timer a cada 5 minutos e nenhum complemento: a unit modelo (sem gravação em disco e sem rede de fora)"
    else
        aviso "timer meu-lembretes ausente, com outro OnCalendar ou com complemento"; rc=1
    fi
    meu_limpar() {
        mariadb "$DB" <<'SQL'
DELETE n FROM notifications n JOIN users u ON u.id = n.user_id
 WHERE u.username IN ('ensaio-meu', 'ensaio-meu-inativo') AND n.module = 'meu';
DELETE e FROM meu_eventos e JOIN users u ON u.id = e.user_id WHERE u.username IN ('ensaio-meu', 'ensaio-meu-inativo');
DELETE FROM users WHERE username IN ('ensaio-meu', 'ensaio-meu-inativo');
DELETE FROM settings WHERE setting_key = 'meu.lembretes.ate';
SQL
    }
    meu_limpar
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key = 'tarefas.meu-lembretes.ultima_execucao'"
    mariadb "$DB" <<SQL
INSERT INTO users (name, username, email, active) VALUES
    ('Pessoa ficticia do ensaio', 'ensaio-meu', 'ensaio-meu@example.com', 1),
    ('Pessoa ficticia desativada', 'ensaio-meu-inativo', 'ensaio-meu-inativo@example.com', 0);
INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
    SELECT id, 'Compromisso ficticio do ensaio', 'Sala ficticia', '$(hora_sp '+10 minutes')', '$(hora_sp '+70 minutes')', 0, 12, '$(hora_sp '-2 minutes')'
      FROM users WHERE username IN ('ensaio-meu', 'ensaio-meu-inativo');
INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
    SELECT id, 'Compromisso ficticio futuro', NULL, '$(hora_sp '+60 minutes')', '$(hora_sp '+90 minutes')', 0, 30, '$(hora_sp '+30 minutes')'
      FROM users WHERE username = 'ensaio-meu';
INSERT INTO settings (setting_key, setting_value) VALUES ('meu.lembretes.ate', '$(hora_sp '-10 minutes')');
SQL
    ativa=$(mariadb -N -B "$DB" -e "SELECT id FROM users WHERE username = 'ensaio-meu'")
    inativa=$(mariadb -N -B "$DB" -e "SELECT id FROM users WHERE username = 'ensaio-meu-inativo'")
    avisos_meu() { mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND module = 'meu' AND type = 'lembrete'"; }
    marca_meu() { mariadb -N -B "$DB" -e "SELECT setting_value FROM settings WHERE setting_key = 'meu.lembretes.ate'"; }
    marca_antes=$(marca_meu)

    ex php --confirmar >/dev/null || rc=1
    rodar meu-lembretes
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(avisos_meu "$ativa") -eq 0 && $(marca_meu) == "$marca_antes" && -z $(registro meu-lembretes) ]]; then
        ok "a. executor php: saiu com 0, 'executor é o PHP', nenhum aviso, a marca d'água igual, nenhum registro"
    else
        aviso "a. executor php: código $codigo, $(avisos_meu "$ativa") aviso(s), marca '$(marca_meu)', registro '$(registro meu-lembretes | head -c 80)'"; rc=1
    fi

    ex node --confirmar >/dev/null || rc=1
    rodar meu-lembretes
    marca=$(marca_meu)
    titulo=$(mariadb -N -B "$DB" -e "SELECT title FROM notifications WHERE user_id = $ativa AND module = 'meu' AND type = 'lembrete'")
    msg_aviso=$(mariadb -N -B "$DB" -e "SELECT CONCAT(IFNULL(message, ''), ' | ', IFNULL(link, '')) FROM notifications WHERE user_id = $ativa AND module = 'meu' AND type = 'lembrete'")
    if [[ $codigo -eq 0 && $saida == *'situacao=ok'* && $saida == *'avisos=1'* && $saida == *'compromissos=2'* \
        && $(avisos_meu "$ativa") -eq 1 && $(avisos_meu "$inativa") -eq 0 && $marca > "$marca_antes" \
        && $titulo == 'Lembrete: Compromisso ficticio do ensaio' && $msg_aviso == *'Sala ficticia | '*'m=meu&page=agenda'* \
        && $(registro meu-lembretes) == *'"situacao":"ok"'* && $(registro meu-lembretes) == *'"avisos":1'* ]]; then
        ok "b. executor node: 1 aviso no sino da pessoa ativa (a desativada não recebe), 2 compromissos na janela, a marca foi de '$marca_antes' a '$marca', registro ok"
    else
        aviso "b. executor node: código $codigo, avisos $(avisos_meu "$ativa")/$(avisos_meu "$inativa"), marca '$marca_antes' → '$marca', título $([[ $titulo == 'Lembrete: Compromisso ficticio do ensaio' ]] && echo certo || echo diferente), mensagem/link $([[ $msg_aviso == *'Sala ficticia | '*'m=meu&page=agenda'* ]] && echo certos || echo diferentes), registro $(registro meu-lembretes | head -c 160)"; rc=1
    fi
    if grep -qiE 'fictici|Sala|ensaio-meu|example\.com' <<<"$saida$(registro meu-lembretes)"; then
        aviso "o journal ou o registro dos lembretes tem título, local, nome ou e-mail"; rc=1
    else
        ok "o journal e o registro só com contagens: $(grep -o 'situacao=[a-z]*.*' <<<"$saida" | head -c 160)"
    fi

    rodar meu-lembretes
    if [[ $codigo -eq 0 && $saida == *'avisos=0'* && $(avisos_meu "$ativa") -eq 1 ]]; then
        ok "c. de novo em seguida: nada repete (avisos=0; a janela começa na marca nova)"
    else
        aviso "c. segunda rodada: código $codigo, $(avisos_meu "$ativa") aviso(s)"; rc=1
    fi
    meu_limpar
    return $rc
}

# rede_meu — a seção "Rede" da unit da API com o Meu espaço e o Assistente
# (lib/webapp.sh, webapp_rede_da_api e webapp_nft_saida), sem ligar nada na
# máquina: com tudo desligado fica o "IPAddressDeny=any" de sempre; com
# MEU_EMAIL_SAIDA=1 (numa CÓPIA do webapp.env) a negação vira a das redes
# internas mais a regra nftables das portas (preenchida e conferida com
# "nft -c", nunca carregada: o firewall da máquina é de todos); o
# interruptor meu.email.ativo = '0' fecha de novo; o Assistente ligado libera
# só IA_REDES. A unit preenchida passa no systemd-analyze verify.
rede_meu() {
    local rc=0 rede env_meu=$RUN/webapp-meu.env nft_meu=$RUN/unificar-saida-webapp.nft unit_dir=$RUN/units-rede-meu
    msg "5e. Saída de rede da API com o Meu espaço e o Assistente (webapp_rede_da_api; nada é ligado na máquina)"
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key IN ('meu.email.ativo', 'ia.ativo')"
    rede=$(webapp_rede_da_api "$ETC/webapp.env" "$DB" "")
    if [[ $rede == *$'\nIPAddressDeny=any\n'* && $rede != *'/usr/sbin/nft'* && $rede == *'Assistente desligado'* ]]; then
        ok "como vem (MEU_EMAIL_SAIDA ausente, Assistente desligado): IPAddressDeny=any, sem regra nftables, nada para a API de IA"
    else
        aviso "rede com tudo desligado: ${rede//$'\n'/ | }"; rc=1
    fi

    (umask 077; grep -vE '^(MEU_EMAIL_SAIDA|MEU_EMAIL_PORTAS_IMAP|MEU_EMAIL_PORTAS_SMTP|IA_REDES)=' "$ETC/webapp.env" >"$env_meu"
        printf 'MEU_EMAIL_SAIDA=1\nMEU_EMAIL_PORTAS_IMAP=993\nMEU_EMAIL_PORTAS_SMTP=465,587\nIA_REDES=198.51.100.7/32\n' >>"$env_meu")
    rede=$(webapp_rede_da_api "$env_meu" "$DB" "")
    # (revisão 1, seg1-04: as faixas especiais do IPv6 da trava de SSRF também na negação)
    if [[ $rede != *'IPAddressDeny=any'* && $rede == *$'\nIPAddressDeny=0.0.0.0/8 10.0.0.0/8 '*'192.168.0.0/16 '*'::ffff:0:0:0/96 64:ff9b::/96 64:ff9b:1::/48 '*'2002::/16 3fff::/20 fc00::/7 fe80::/10 fec0::/10 ff00::/8'$'\n'* \
        && $rede == *$'\nExecStartPre=+/usr/sbin/nft -f '"$WEBAPP_NFT_SAIDA"$'\n'* && $rede == *'Assistente desligado'* ]]; then
        ok "MEU_EMAIL_SAIDA=1 e meu.email.ativo sem linha (= ligado): nega só as redes internas e reservadas (com as especiais do IPv6) e carrega a regra nftables antes da API"
    else
        aviso "rede com a caixa pessoal ligada: ${rede//$'\n'/ | }"; rc=1
    fi
    webapp_nft_saida "$VPS/nftables/unificar-saida-webapp.nft" "$nft_meu" "$(id -u "$USUARIO_WEBAPP")" "$env_meu" "$rede"
    if grep -q "meta skuid != $(id -u "$USUARIO_WEBAPP") accept" "$nft_meu" && grep -q 'tcp dport { 993, 465, 587 } accept' "$nft_meu" \
        && { ! command -v nft >/dev/null 2>&1 || nft -c -f "$nft_meu"; }; then
        ok "regra nftables preenchida (só o UID do app novo; portas 993, 465, 587; o resto descartado) e aceita pelo 'nft -c' (não carregada)"
    else
        aviso "regra nftables: $(grep -E 'skuid|dport' "$nft_meu" | tr '\n' ' ')"; rc=1
    fi
    renderizar "$VPS/systemd/unificar-webapp.service" "$RUN/unificar-webapp-meu.service" \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$ETC/webapp.env" WEBAPP_ATUAL="$WEBAPP_BASE/atual" \
        NODE_BIN="$NODE_DIR/bin/node" WEBAPP_PORTA="$WEBAPP_PORTA" \
        WEBAPP_ESCRITA="$(webapp_api_escrita "$ETC/webapp.env" php "$RAIZ/uploads")" WEBAPP_CPU="$(webapp_api_cpu php)" \
        WEBAPP_MEMORIA_ALTA=1G WEBAPP_MEMORIA_MAX=1536M WEBAPP_REDE="$rede" || true
    install -d -m 0755 "$unit_dir"; mv -f "$RUN/unificar-webapp-meu.service" "$unit_dir/unificar-webapp.service"
    if SYSTEMD_UNIT_PATH="$unit_dir:" systemd-analyze verify "$unit_dir/unificar-webapp.service"; then
        ok "systemd-analyze verify da unit com a saída da caixa pessoal (ExecStartPre=+ e a negação das redes internas)"
    else
        aviso "systemd-analyze verify reclamou da unit com a caixa pessoal"; rc=1
    fi
    rm -rf -- "$unit_dir"

    mariadb "$DB" -e "INSERT INTO settings (setting_key, setting_value) VALUES ('meu.email.ativo', '0'), ('ia.ativo', '1')"
    rede=$(webapp_rede_da_api "$env_meu" "$DB" "")
    # (o $(...) come a quebra de linha do fim: a linha do Assistente é a última)
    if [[ $rede == *$'\nIPAddressDeny=any\n'* && $rede != *'/usr/sbin/nft'* && $rede$'\n' == *$'\nIPAddressAllow=198.51.100.7/32\n'* ]]; then
        ok "meu.email.ativo = '0' fecha de novo (IPAddressDeny=any, sem nftables) e o Assistente ligado (ia.ativo = '1') libera só IA_REDES"
    else
        aviso "rede com a caixa desligada pela tela e o Assistente ligado: ${rede//$'\n'/ | }"; rc=1
    fi
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key IN ('meu.email.ativo', 'ia.ativo')"
    rm -f -- "$env_meu" "$nft_meu"
    return $rc
}
# ---- Meu espaço e Assistente: fim ----------------------------------------------------

tarefas() {
    local rc=0 envx=$ETC/unificar-tarefas.env comp=$EB/backup-comprovante/ultimo.json
    [[ -f $WEBAPP_BASE/atual/api/dist/tarefas.js && -f $ETC/webapp.env ]] || erro "rode '$0 webapp' antes (falta a versão construída ou o webapp.env)"
    msg "Tarefas agendadas do Node: as units de produção preenchidas para o ensaio (webapp_renderizar_tarefas)"
    install -m 0755 "$VPS/tarefa-falhou.sh" "$EB/sbin/unificar-tarefa-falhou"
    install -m 0755 "$VPS/executor.sh" "$EB/sbin/unificar-executor"
    local smtp escrita chat escrita_rh
    smtp=$(webapp_smtp_rede "$ETC/webapp.env" "$DB")
    escrita=$(webapp_limpeza_escrita "$ETC/webapp.env")
    chat=$(webapp_chat_escrita "$ETC/webapp.env")
    escrita_rh=$(webapp_rh_escrita "$ETC/webapp.env" rotina)
    webapp_renderizar_tarefas "$VPS/systemd" "$ETC/systemd" \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$ETC/webapp.env" WEBAPP_ATUAL="$WEBAPP_BASE/atual" \
        NODE_BIN="$NODE_DIR/bin/node" SMTP_REDE="$smtp" LIMPEZA_ESCRITA="$escrita" CHAT_ESCRITA="$chat" RH_ESCRITA="$escrita_rh" \
        TAREFA_FALHOU_BIN="$EB/sbin/unificar-tarefa-falhou"
    if SYSTEMD_UNIT_PATH="$ETC/systemd:" systemd-analyze verify "$ETC"/systemd/unificar-tarefa@*.timer; then
        ok "systemd-analyze verify: unit modelo, timers, complementos e o aviso de falha sem erro"
    else
        aviso "systemd-analyze verify reclamou das units das tarefas"; rc=1
    fi
    printf '    fila-email, rede liberada: %s\n' "$(grep -h '^IPAddress' "$ETC/systemd/unificar-tarefa@fila-email.service.d/smtp.conf" | tr '\n' ' ')"
    local nome
    while IFS= read -r nome; do
        if [[ -f $ETC/systemd/unificar-tarefa@$nome.timer ]]; then
            ok "tarefa $nome do código (dist/tarefas.js --listar, como o usuário do Node) tem timer: $(grep '^OnCalendar=' "$ETC/systemd/unificar-tarefa@$nome.timer" | cut -d= -f2), $(grep '^Persistent=' "$ETC/systemd/unificar-tarefa@$nome.timer")"
        else
            aviso "a tarefa $nome do código não tem timer"; rc=1
        fi
    done < <(NODE_DIR=$NODE_DIR webapp_tarefas_do_codigo "$(readlink -f "$WEBAPP_BASE/atual")" "$USUARIO_WEBAPP")

    # O unificar.env do ensaio, só com o que o unificar-executor lê.
    (umask 077; printf 'DB_NOME=%s\nDB_USUARIO=%s\nPHP_VERSAO=%s\nBASE=%s\nCONFIG_DIR=%s\nBACKUP_COMPROVANTE=%s\n' \
        "$DB" "$DB_USUARIO" "$PHP_VERSAO" "$EB" "$CONFIG_DIR" "$comp" >"$envx")
    ex() {
        local saida_ex cod_ex=0
        saida_ex=$(UNIFICAR_ENV=$envx UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-executor" "$@" 2>&1) || cod_ex=$?
        { grep -v 'sem systemd' <<<"$saida_ex" || true; } | sed 's/^/    | /'
        return "$cod_ex"
    }
    registro() { mariadb -N -B "$DB" -e "SELECT setting_value FROM settings WHERE setting_key = 'tarefas.$1.ultima_execucao'"; }
    local saida codigo
    rodar() {
        codigo=0
        saida=$(executar_tarefa_na_caixa "$1" 2>&1) || codigo=$?
        printf '%s\n' "$saida" | sed 's/^/      journal: /'
    }

    smtp_de_teste
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key LIKE 'tarefas.%'; DELETE FROM mail_queue WHERE to_email = 'ensaio-fila@example.com'"
    local id_fila
    id_fila=$(mariadb -N -B "$DB" -e "INSERT INTO mail_queue (to_email, subject, body_html, module) VALUES ('ensaio-fila@example.com', 'Ensaio da fila', '<p>Mensagem fictícia do ensaio.</p>', 'core'); SELECT LAST_INSERT_ID()")

    # A rotina de vencimento dos Documentos (parte 2, o check_expiring do
    # cron do módulo): um gestor fictício com documents.approve (os
    # destinatários são os do PHP: todos os ativos com a permissão) e um
    # documento controlado fictício vencendo em 10 dias. Nenhum dado de pessoa.
    limpar_vencimento() {
        mariadb "$DB" <<'SQL'
DELETE n FROM notifications n JOIN doc_documents d ON n.message LIKE CONCAT('%[doc!_id=', d.id, ']') ESCAPE '!'
 WHERE d.title = 'Ensaio do vencimento (fictício)' AND n.module = 'documentos';
DELETE q FROM mail_queue q JOIN doc_documents d ON q.ref_id = d.id
 WHERE d.title = 'Ensaio do vencimento (fictício)' AND q.ref_type IN ('documento_vencendo', 'documento_vencido');
DELETE FROM doc_documents WHERE title = 'Ensaio do vencimento (fictício)';
DELETE g FROM permission_grants g JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id WHERE u.username = 'ensaio-gestor';
DELETE FROM users WHERE username = 'ensaio-gestor';
SQL
    }
    limpar_vencimento
    # A validade em São Paulo (o "hoje" da rotina é o CURDATE() da conexão em
    # -03:00, como no PHP; o cliente daqui pode estar em UTC).
    mariadb "$DB" <<SQL
INSERT INTO users (name, username, email, active) VALUES ('Gestor fictício do ensaio', 'ensaio-gestor', 'ensaio-gestor@example.com', 1);
INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
    SELECT 'user', id, 'documentos', 'documents.approve', 1 FROM users WHERE username = 'ensaio-gestor';
INSERT INTO doc_documents (hospital_id, title, category, is_controlled, status, expiration_date, notify_days_before, source)
    VALUES (1, 'Ensaio do vencimento (fictício)', 'POPs', 1, 'approved', '$(TZ=America/Sao_Paulo date -d '+10 days' +%F)', 30, 'upload');
SQL
    local id_doc id_gestor
    id_doc=$(mariadb -N -B "$DB" -e "SELECT id FROM doc_documents WHERE title = 'Ensaio do vencimento (fictício)'")
    id_gestor=$(mariadb -N -B "$DB" -e "SELECT id FROM users WHERE username = 'ensaio-gestor'")
    # Avisos (notificações) e e-mails (fila) do documento fictício: o
    # marcador [doc_id=N] no fim da mensagem, como no PHP.
    avisos_doc() { mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE module = 'documentos' AND type = 'document_expiring' AND message LIKE '%[doc!_id=$id_doc]' ESCAPE '!'"; }
    emails_doc() {
        local filtro=""
        [[ -n ${1:-} ]] && filtro=" AND status = '$1'"
        mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM mail_queue WHERE ref_type = 'documento_vencendo' AND ref_id = $id_doc$filtro"
    }
    # O journal da rotina: só contagens (nada do título, do nome ou do e-mail).
    journal_limpo() { ! grep -qiE 'Ensaio do vencimento|Gestor fictício|example\.com' <<<"$saida"; }

    msg "1. Executor PHP (o valor até a virada): a tarefa roda na caixa e não faz nada"
    ex php --confirmar || rc=1
    rodar fila-email
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && -z $(registro fila-email) && ! -s $RUN/smtp-recebidas ]]; then
        ok "saiu com 0, 'executor é o PHP', nenhum registro gravado, nada enviado"
    else
        aviso "com executor php: código $codigo, registro '$(registro fila-email)'"; rc=1
    fi
    rodar documentos-vencimentos
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && -z $(registro documentos-vencimentos) && $(avisos_doc) -eq 0 && $(emails_doc) -eq 0 ]]; then
        ok "documentos-vencimentos: saiu com 0, 'executor é o PHP', nenhum aviso nem e-mail do documento $id_doc (vence em 10 dias), nenhum registro"
    else
        aviso "documentos-vencimentos com executor php: código $codigo, $(avisos_doc) aviso(s), $(emails_doc) e-mail(s), registro '$(registro documentos-vencimentos)'"; rc=1
    fi
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key = 'cron.executor'"
    rodar fila-email
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && -z $(registro fila-email) ]]; then
        ok "sem cron.executor no banco: o mesmo (ausente = php)"
    else
        aviso "sem cron.executor: código $codigo"; rc=1
    fi

    msg "2. unificar-executor node: a fila entrega pelo SMTP de teste, com o usuário de banco de produção"
    ex node --confirmar || rc=1
    rodar fila-email
    local status
    status=$(mariadb -N -B "$DB" -e "SELECT CONCAT(status, '/', attempts) FROM mail_queue WHERE id = $id_fila")
    if [[ $codigo -eq 0 && $saida == *'1 enviado(s)'* && $status == sent/1 && $(wc -l <"$RUN/smtp-recebidas") -eq 1 ]]; then
        ok "saiu com 0; a mensagem $id_fila saiu (sent/1) e o SMTP de teste recebeu 1"
    else
        aviso "fila-email com executor node: código $codigo, mensagem $status, recebidas $(wc -l <"$RUN/smtp-recebidas")"; rc=1
    fi
    if [[ $(registro fila-email) == *'"situacao":"ok"'* ]]; then
        ok "registro tarefas.fila-email.ultima_execucao gravado pela visão unificar_webapp_configuracoes: $(registro fila-email | head -c 160)"
    else
        aviso "registro da fila-email ausente: '$(registro fila-email)'"; rc=1
    fi
    if grep -qiE 'example\.com|Ensaio da fila|fictícia' <<<"$saida"; then
        aviso "a saída da tarefa (o journal) tem destinatário, assunto ou corpo"; rc=1
    else
        ok "o journal da tarefa sem destinatário, assunto ou corpo (só ids e contagens)"
    fi

    msg "2b. documentos-vencimentos pela unit (executor node): avisa pelo notificar() e enfileira; não repete na hora seguinte"
    rodar documentos-vencimentos
    local avisos emails do_gestor
    avisos=$(avisos_doc); emails=$(emails_doc)
    do_gestor=$(mariadb -N -B "$DB" -e "SELECT CONCAT(COUNT(*), '|', COALESCE(MAX(link), ''), '|', COALESCE(MAX(title LIKE 'Documento vence em 10 dias: %'), 0))
        FROM notifications WHERE user_id = $id_gestor AND module = 'documentos' AND type = 'document_expiring' AND message LIKE '%[doc!_id=$id_doc]' ESCAPE '!'")
    if [[ $codigo -eq 0 && $saida == *'situacao=ok'* && $avisos -ge 1 && $emails -eq $avisos \
          && $do_gestor == "1|index.php?m=documentos&url=documents%2Fview&id=$id_doc|1" ]]; then
        ok "saiu com 0; $avisos aviso(s) e $emails e-mail(s) do documento $id_doc (um por gestor ativo com documents.approve); o do gestor fictício com o marcador [doc_id=$id_doc], o título 'Documento vence em 10 dias: …' e o link no formato antigo"
    else
        aviso "documentos-vencimentos com executor node: código $codigo, $avisos aviso(s), $emails e-mail(s), gestor fictício '$do_gestor'"; rc=1
    fi
    if [[ $(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM mail_queue WHERE ref_type = 'documento_vencendo' AND ref_id = $id_doc
            AND to_email = 'ensaio-gestor@example.com' AND module = 'documentos' AND status = 'pending'
            AND INSTR(body_html, 'href=\"$URL/index.php?m=documentos&amp;url=documents%2Fview&amp;id=$id_doc\"') > 0") -eq 1 ]]; then
        ok "o e-mail do gestor fictício na fila (pending), com o link ABSOLUTO pela origem do APP_URL ($URL/index.php?m=documentos&url=…&id=$id_doc)"
    else
        aviso "o e-mail do gestor fictício não está na fila com o link absoluto do APP_URL"; rc=1
    fi
    if [[ $(registro documentos-vencimentos) == *'"situacao":"ok"'* ]]; then
        ok "registro tarefas.documentos-vencimentos.ultima_execucao pela visão: $(registro documentos-vencimentos | head -c 200)"
    else
        aviso "registro da documentos-vencimentos ausente: '$(registro documentos-vencimentos)'"; rc=1
    fi
    if journal_limpo; then
        ok "o journal da rotina só com contagens (nem título do documento, nem nome, nem e-mail)"
    else
        aviso "o journal da documentos-vencimentos tem título, nome ou e-mail"; rc=1
    fi
    # A rodada da hora seguinte (o timer é de hora em hora): o "já avisado"
    # (um dia para os vencendo, pelo marcador) impede o aviso repetido.
    rodar documentos-vencimentos
    if [[ $codigo -eq 0 && $saida == *'Notificações criadas: 0'* && $(avisos_doc) -eq $avisos && $(emails_doc) -eq $emails ]]; then
        ok "segunda rodada: saiu com 0, nenhum aviso nem e-mail novo (continua $avisos/$emails)"
    else
        aviso "segunda rodada da documentos-vencimentos: código $codigo, $(avisos_doc) aviso(s), $(emails_doc) e-mail(s)"; rc=1
    fi
    # Quem fala com o SMTP é a fila-email (a rotina não tem rede além do banco).
    # O banco do ensaio pode ter outros documentos vencendo (no principal, os
    # semeados por outras etapas): a fila entrega os deles também, então o SMTP
    # recebe pelo menos os do documento fictício (junção da etapa 2).
    local antes_smtp
    antes_smtp=$(wc -l <"$RUN/smtp-recebidas")
    rodar fila-email
    if [[ $codigo -eq 0 && $(emails_doc sent) -eq $emails && $(( $(wc -l <"$RUN/smtp-recebidas") - antes_smtp )) -ge $emails ]]; then
        ok "a fila-email entregou os $emails e-mail(s) da rotina ao SMTP de teste (sent)"
    else
        aviso "fila-email depois da rotina: código $codigo, $(emails_doc sent) de $emails enviados, recebidas $(( $(wc -l <"$RUN/smtp-recebidas") - antes_smtp ))"; rc=1
    fi

    # O nome da trava leva o banco (carga1-06: GET_LOCK vale para o servidor
    # inteiro, e duas instalações no mesmo MariaDB se bloqueavam): a sessão
    # que ocupa a trava tem de estar no MESMO banco.
    msg "3. Trava: com GET_LOCK('unificar:tarefa:fila-email:<md5 do banco>') ocupado, a segunda execução não faz nada"
    mariadb -N -B "$DB" -e "SELECT GET_LOCK(CONCAT('unificar:tarefa:fila-email', ':', LEFT(MD5(DATABASE()), 7)), 0), SLEEP(8)" >/dev/null &
    local trava=$!
    sleep 1.5
    rodar fila-email
    wait "$trava" || true
    if [[ $codigo -eq 0 && $saida == *'já há uma execução de fila-email em andamento'* ]]; then
        ok "saiu com 0 sem fazer nada (trava ocupada)"
    else
        aviso "com a trava ocupada: código $codigo"; rc=1
    fi
    mariadb -N -B "$DB" -e "SELECT GET_LOCK(CONCAT('unificar:tarefa:documentos-vencimentos', ':', LEFT(MD5(DATABASE()), 7)), 0), SLEEP(8)" >/dev/null &
    trava=$!
    sleep 1.5
    rodar documentos-vencimentos
    wait "$trava" || true
    if [[ $codigo -eq 0 && $saida == *'já há uma execução de documentos-vencimentos em andamento'* ]]; then
        ok "documentos-vencimentos com a trava dela ocupada: saiu com 0 sem fazer nada"
    else
        aviso "documentos-vencimentos com a trava ocupada: código $codigo"; rc=1
    fi

    msg "4. Limpeza: sem o comprovante do backup do dia é recusada (3); com o de hoje, apaga"
    # Uma linha fictícia vencida em cada alvo de tabela (um dia além do prazo
    # padrão; nenhum dado de pessoa): a recusada não pode apagar nenhuma, e a
    # de verdade apaga as seis com o usuário de banco de produção — o DELETE
    # de cada tabela, e não só o COUNT, passa pelos GRANT da lista.
    local guardado="" uid restantes
    uid=$(mariadb -N -B "$DB" -e "SELECT MIN(id) FROM users")
    mariadb "$DB" <<SQL
DELETE FROM audit_log WHERE action = 'ensaio.limpeza';
DELETE FROM notifications WHERE type = 'ensaio.limpeza';
DELETE FROM mail_queue WHERE to_email = 'ensaio-limpeza@example.com';
DELETE FROM mail_tests WHERE to_email = 'ensaio-limpeza@example.com';
DELETE FROM login_attempts WHERE identifier = 'ensaio-limpeza';
DELETE FROM password_resets WHERE user_id = $uid AND token_hash = REPEAT('0', 64);
INSERT INTO audit_log (module, action, created_at) VALUES ('core', 'ensaio.limpeza', NOW() - INTERVAL 366 DAY);
INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
    VALUES ($uid, 'core', 'ensaio.limpeza', 'Ensaio da limpeza', NOW() - INTERVAL 91 DAY, NOW() - INTERVAL 91 DAY);
INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, created_at, sent_at)
    VALUES ('ensaio-limpeza@example.com', 'Ensaio da limpeza', '<p>Fictícia.</p>', 'core', 'sent', 1,
            NOW() - INTERVAL 61 DAY, NOW() - INTERVAL 61 DAY);
INSERT INTO mail_tests (to_email, result, created_at) VALUES ('ensaio-limpeza@example.com', 'ok', NOW() - INTERVAL 31 DAY);
INSERT INTO login_attempts (identifier, attempted_at) VALUES ('ensaio-limpeza', NOW() - INTERVAL 31 DAY);
INSERT INTO password_resets (user_id, token_hash, expires_at, created_at)
    VALUES ($uid, REPEAT('0', 64), NOW() - INTERVAL 8 DAY, NOW() - INTERVAL 8 DAY);
SQL
    vencidas_ficticias() {
        mariadb -N -B "$DB" -e "SELECT
              (SELECT COUNT(*) FROM audit_log WHERE action = 'ensaio.limpeza')
            + (SELECT COUNT(*) FROM notifications WHERE type = 'ensaio.limpeza')
            + (SELECT COUNT(*) FROM mail_queue WHERE to_email = 'ensaio-limpeza@example.com')
            + (SELECT COUNT(*) FROM mail_tests WHERE to_email = 'ensaio-limpeza@example.com')
            + (SELECT COUNT(*) FROM login_attempts WHERE identifier = 'ensaio-limpeza')
            + (SELECT COUNT(*) FROM password_resets WHERE user_id = $uid AND token_hash = REPEAT('0', 64))"
    }
    if [[ -f $comp ]]; then guardado=$RUN/comprovante.guardado; mv -f "$comp" "$guardado"; fi
    rodar limpeza
    restantes=$(vencidas_ficticias)
    if [[ $codigo -eq 3 && $(registro limpeza) == *'"situacao":"recusada"'*'sem_backup_do_dia'* && $restantes -eq 6 ]]; then
        ok "sem comprovante: saiu com 3 (a unit ficaria em failed e o OnFailure= avisaria), registro 'recusada', as 6 linhas vencidas continuam lá (só simulou)"
    else
        aviso "limpeza sem comprovante: código $codigo, $restantes de 6 linhas vencidas, registro '$(registro limpeza | head -c 120)'"; rc=1
    fi
    if [[ -n $guardado ]] && grep -q "\"fim\":\"$(TZ=America/Sao_Paulo date +%F) " "$guardado"; then
        mv -f "$guardado" "$comp"
        ok "comprovante de hoje do backup.sh do ensaio de volta: $(cat "$comp")"
    else
        # O mesmo formato do backup.sh (sem restic aqui: o "backup" do ensaio o grava de verdade).
        printf '{"fim":"%s","snapshot":"%s"}\n' "$(TZ=America/Sao_Paulo date '+%F %T')" "$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')" >"$comp"
        chmod 0644 "$comp"
        rm -f "$guardado"
        ok "comprovante de hoje no formato do backup.sh: $(cat "$comp")"
    fi
    rodar limpeza
    restantes=$(vencidas_ficticias)
    if [[ $codigo -eq 0 && $(registro limpeza) == *'"situacao":"ok"'* && $(registro limpeza) == *'"comErro":[]'* && $restantes -eq 0 ]]; then
        ok "com o comprovante: saiu com 0, registro 'ok', as 6 linhas vencidas apagadas (uma por tabela), nenhum alvo com erro de privilégio"
    else
        aviso "limpeza com comprovante: código $codigo, $restantes de 6 linhas vencidas ficaram, registro '$(registro limpeza | head -c 200)'"; rc=1
    fi
    msg "4b. Manutenção: manutencao-rotina com o executor node — o equipamento fictício sem código ganha um, pelo usuário de banco de produção"
    # O passo 5 do cron da Manutenção (os códigos de 12 dígitos em lote): o
    # UPDATE de man_equipment.asset_code passa pelos GRANT da lista, e o
    # registro da execução só leva contagens.
    local hid_m eid_m cod_m
    mariadb "$DB" -e "DELETE FROM man_equipment WHERE name = 'Ensaio da rotina'; DELETE FROM man_hospitals WHERE name = 'Ensaio da rotina'"
    hid_m=$(mariadb -N -B "$DB" -e "INSERT INTO man_hospitals (name) VALUES ('Ensaio da rotina'); SELECT LAST_INSERT_ID()")
    eid_m=$(mariadb -N -B "$DB" -e "INSERT INTO man_equipment (hospital_id, name) VALUES ($hid_m, 'Ensaio da rotina'); SELECT LAST_INSERT_ID()")
    rodar manutencao-rotina
    cod_m=$(mariadb -N -B "$DB" -e "SELECT COALESCE(asset_code, '') FROM man_equipment WHERE id = $eid_m")
    if [[ $codigo -eq 0 && $cod_m =~ ^[0-9]{12}$ && $(registro manutencao-rotina) == *'"situacao":"ok"'* ]]; then
        ok "saiu com 0, o equipamento fictício ganhou o código de 12 dígitos, registro: $(registro manutencao-rotina | head -c 160)"
    else
        aviso "manutencao-rotina: código $codigo, asset_code '$cod_m', registro '$(registro manutencao-rotina | head -c 160)'"; rc=1
    fi
    mariadb "$DB" -e "DELETE FROM man_equipment WHERE id = $eid_m; DELETE FROM man_hospitals WHERE id = $hid_m"

    msg "4c. Manutenção: a rotina inteira (passos 0 a 4 antes dos códigos, parte b) com o executor node, pelo usuário de banco de produção"
    # Os passos 0 a 4 do cron da Manutenção (webapp/docs/porte-manutencao.md
    # MA218–MA225): o plano vencido vira UMA OS (reivindicação e OS na mesma
    # transação), a calibração vencida e a peça no mínimo avisam, o atraso
    # acumulado avisa (DM101), um e-mail por aviso novo entra na fila (o
    # e-mail está ligado no webapp.env do ensaio, MAIL_LOCK=1), a notificação
    # lida antiga do módulo sai (limpeza ligada) e a auditoria cron_run leva
    # só números. Tudo fictício: um gestor @example.com (administrador, para
    # ter as quatro chaves), uma unidade, um equipamento.
    local cl_antes uid_r hid_r eid_r pid_r n_os n_av n_mail reg_r saida_a saida_b
    cl_antes=$(mariadb -N -B "$DB" -e "SELECT setting_value FROM settings WHERE setting_key = 'cleanup.enabled'")
    rotina_b_limpar() {
        mariadb "$DB" <<SQL
DELETE FROM mail_queue WHERE to_email = 'ensaio-rotina@example.com';
DELETE n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'ensaio-rotina';
DELETE o FROM man_service_orders o JOIN man_equipment e ON e.id = o.equipment_id WHERE e.name = 'Ensaio da rotina b';
DELETE p FROM man_maintenance_plans p JOIN man_equipment e ON e.id = p.equipment_id WHERE e.name = 'Ensaio da rotina b';
DELETE c FROM man_equipment_calibrations c JOIN man_equipment e ON e.id = c.equipment_id WHERE e.name = 'Ensaio da rotina b';
DELETE FROM man_parts WHERE name = 'Peça do ensaio';
DELETE FROM man_equipment WHERE name = 'Ensaio da rotina b';
DELETE FROM man_hospitals WHERE name = 'Ensaio da rotina b';
DELETE FROM users WHERE username = 'ensaio-rotina';
SQL
    }
    rotina_b_limpar
    uid_r=$(mariadb -N -B "$DB" -e "INSERT INTO users (username, name, email, password_hash, is_admin, active)
        VALUES ('ensaio-rotina', 'Gestor do ensaio', 'ensaio-rotina@example.com', 'x', 1, 1); SELECT LAST_INSERT_ID()")
    hid_r=$(mariadb -N -B "$DB" -e "INSERT INTO man_hospitals (name) VALUES ('Ensaio da rotina b'); SELECT LAST_INSERT_ID()")
    eid_r=$(mariadb -N -B "$DB" -e "INSERT INTO man_equipment (hospital_id, name) VALUES ($hid_r, 'Ensaio da rotina b'); SELECT LAST_INSERT_ID()")
    pid_r=$(mariadb -N -B "$DB" -e "INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
        VALUES ($hid_r, $eid_r, 'Plano do ensaio', 'monthly', CURDATE() - INTERVAL 3 DAY, 'active'); SELECT LAST_INSERT_ID()")
    mariadb "$DB" <<SQL
INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
    VALUES ($hid_r, $eid_r, CURDATE() - INTERVAL 1 YEAR, CURDATE() - INTERVAL 2 DAY);
INSERT INTO man_parts (hospital_id, name, quantity, min_quantity, status) VALUES ($hid_r, 'Peça do ensaio', 0, 1, 'active');
INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
    VALUES ($uid_r, 'manutencao', 'ensaio.rotina', 'Lida antiga do ensaio', NOW() - INTERVAL 120 DAY, NOW() - INTERVAL 120 DAY);
INSERT INTO settings (setting_key, setting_value) VALUES ('cleanup.enabled', '1')
    ON DUPLICATE KEY UPDATE setting_value = '1';
SQL
    # Só o que é dos dados fictícios desta seção (o banco do ensaio pode ter
    # planos, calibrações e peças do e2e, que também avisam o gestor): os
    # avisos pelo nome no título ou na mensagem e os e-mails pela notificação
    # de origem (ref_id).
    local sel_av="SELECT id FROM notifications WHERE user_id = $uid_r AND module = 'manutencao'
        AND (title LIKE '%Plano do ensaio%' OR message LIKE '%Plano do ensaio%'
             OR title LIKE '%Ensaio da rotina b%' OR title LIKE '%Peça do ensaio%')"
    contar_rotina_b() {
        n_os=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM man_service_orders WHERE equipment_id = $eid_r AND type = 'preventive'")
        n_av=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM ($sel_av) a")
        n_mail=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM mail_queue WHERE to_email = 'ensaio-rotina@example.com' AND ref_id IN ($sel_av)")
    }
    rodar manutencao-rotina
    contar_rotina_b
    reg_r=$(registro manutencao-rotina)
    if [[ $codigo -eq 0 && $n_os -eq 1 && $n_av -eq 4 && $n_mail -eq 4 && $reg_r == *'"situacao":"ok"'* \
          && $reg_r == *'"os":'[1-9]* && $reg_r == *'"calibracoes":'[1-9]* && $reg_r == *'"estoque":'[1-9]* \
          && $reg_r == *'"atrasos":'[1-9]* ]]; then
        ok "saiu com 0: 1 OS do plano vencido, 4 avisos ao gestor (atraso, preventiva, calibração, estoque) e 4 e-mails na fila; registro: $(head -c 200 <<<"$reg_r")"
    else
        aviso "rotina (parte b): código $codigo, $n_os OS, $n_av avisos, $n_mail e-mails, registro '$(head -c 200 <<<"$reg_r")'"; rc=1
    fi
    if [[ $(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE type = 'ensaio.rotina'") -eq 0 && $reg_r == *'"notificacoesApagadas":'[1-9]* ]]; then
        ok "a notificação lida antiga do módulo foi apagada (passo 4, limpeza ligada), pelo DELETE da lista de privilégios"
    else
        aviso "a notificação lida antiga do módulo ficou (passo 4)"; rc=1
    fi
    if [[ $(mariadb -N -B "$DB" -e "SELECT details FROM audit_log WHERE action = 'cron_run' AND module = 'manutencao' ORDER BY id DESC LIMIT 1") =~ ^os=[0-9]+\ calib=[0-9]+\ stock=[0-9]+\ codes=[0-9]+$ ]]; then
        ok "auditoria cron_run gravada, só com números"
    else
        aviso "auditoria cron_run ausente ou fora do formato"; rc=1
    fi
    if grep -qiE 'Plano do ensaio|Peça do ensaio|Ensaio da rotina b|Gestor do ensaio|ensaio-rotina@' <<<"$saida$reg_r"; then
        aviso "a saída (o journal) ou o registro da rotina tem nome de plano, peça, equipamento, gestor ou e-mail"; rc=1
    else
        ok "o journal e o registro da rotina só com contagens (nenhum nome, nenhum e-mail)"
    fi
    rodar manutencao-rotina
    contar_rotina_b
    if [[ $codigo -eq 0 && $n_os -eq 1 && $n_av -eq 4 && $n_mail -eq 4 ]]; then
        ok "segunda rodada em seguida: nada dobra (1 OS, 4 avisos, 4 e-mails: a reivindicação e a deduplicação do dia)"
    else
        aviso "segunda rodada: código $codigo, $n_os OS, $n_av avisos, $n_mail e-mails"; rc=1
    fi
    # Duas rodadas AO MESMO TEMPO com o plano vencido de novo: a trava do
    # banco e a reivindicação deixam uma OS só.
    mariadb "$DB" -e "UPDATE man_maintenance_plans SET next_date = CURDATE() - INTERVAL 3 DAY WHERE id = $pid_r"
    saida_a=$RUN/rotina-a.txt saida_b=$RUN/rotina-b.txt
    executar_tarefa_na_caixa manutencao-rotina >"$saida_a" 2>&1 &
    local pa=$!
    executar_tarefa_na_caixa manutencao-rotina >"$saida_b" 2>&1 &
    local pb=$!
    wait "$pa" || true
    wait "$pb" || true
    sed 's/^/      journal A: /' "$saida_a"
    sed 's/^/      journal B: /' "$saida_b"
    contar_rotina_b
    # A OS nova tem o aviso dela (o link é o da OS) e o e-mail; o atraso do
    # mesmo plano no mesmo dia não se repete (deduplicação).
    if [[ $n_os -eq 2 && $n_av -eq 5 && $n_mail -eq 5 ]]; then
        ok "duas rodadas ao mesmo tempo: uma OS nova só (2 no total), com um aviso e um e-mail$(grep -qh 'já há uma execução' "$saida_a" "$saida_b" && echo '; a segunda saiu pela trava')"
    else
        aviso "duas rodadas ao mesmo tempo deixaram $n_os OS, $n_av avisos e $n_mail e-mails (esperado 2, 5 e 5)"; rc=1
    fi
    rm -f "$saida_a" "$saida_b"

    tarefas_chat || rc=1

    # A parte (b) antes da (a): ela roda com as pastas do RH ainda do PHP (a
    # limpeza sai com PASTA_SEM_ACESSO e o registro fica "falha"); a (a)
    # termina com a rotina inteira "ok" (pastas do Node, etapa 11 imitada),
    # que é o registro que o smoke --tarefas confere logo abaixo.
    tarefas_rh_b || rc=1

    tarefas_rh || rc=1

    # Meu espaço e Assistente (etapa 8): início — os lembretes da agenda pela
    # unit (antes do smoke --tarefas, que confere o registro deles) e a saída
    # de rede da API com a caixa pessoal e o Assistente.
    tarefas_meu || rc=1
    rede_meu || rc=1
    # Meu espaço e Assistente: fim

    msg "smoke-test.sh --tarefas com o executor node (registros e comprovante)"
    UNIFICAR_ENV=$envx UNIFICAR_LIB=$VPS/lib/comum.sh UNIFICAR_EXECUTOR=$EB/sbin/unificar-executor UNIFICAR_SYSTEMD_DIR=$ETC/systemd \
        bash "$VPS/smoke-test.sh" --ip 127.0.0.1 -k --http-base nao --tarefas "$URL" 2>&1 | sed -n '/^8\. \|8\. Rotinas/,$p' || rc=1

    msg "6. ACCOUNT LOCK no usuário do PHP (unificar-executor travar-php): o cron.php não conecta"
    local antes depois cod_cron=0 saida_cron cmd
    ex travar-php --confirmar || rc=1
    antes=$(mariadb -N -B -e "SELECT setting_value FROM settings WHERE setting_key='cron.last_run_at'" "$DB")
    cmd=$(grep '^ExecStart=' "$ETC/systemd/unificar-cron.service" | cut -d= -f2-)
    # shellcheck disable=SC2086
    saida_cron=$(executar_na_caixa unificar-cron.service "$USUARIO_APP" -- $cmd 2>&1) || cod_cron=$?
    depois=$(mariadb -N -B -e "SELECT setting_value FROM settings WHERE setting_key='cron.last_run_at'" "$DB")
    printf '%s\n' "$saida_cron" | grep -iE 'locked|denied|erro' | head -3 | sed 's/^/      cron: /' || true
    # O cron.php não para no erro de conexão: escreve "ERRO" por rotina e sai
    # com 0 (defeito PDN10, webapp/docs/porte-nucleo.md §6). O que prova a
    # trava é a recusa do banco e nenhuma marca gravada.
    if grep -qi 'account is locked' <<<"$saida_cron" && [[ $depois == "$antes" ]]; then
        ok "o banco recusou o cron.php (account is locked; saiu com $cod_cron) e nada foi gravado (cron.last_run_at igual)"
    else
        aviso "com ACCOUNT LOCK o cron.php saiu com $cod_cron e cron.last_run_at foi de '$antes' para '$depois'"; rc=1
    fi
    ex destravar-php --confirmar || rc=1

    # A prova da troca do executor na contingência R2 (§8.12 passos 2 e 4): o
    # "unificar-executor php" roda antes e depois da restauração do retrato;
    # depois dele, nenhuma tarefa do Node grava nada. O R2 inteiro, com a
    # restauração, é o subcomando "r2".
    msg "7. Troca do executor no R2 (unificar-executor php): a tarefa volta a não fazer nada"
    local reg_antes
    reg_antes=$(registro fila-email)
    ex php --confirmar || rc=1
    rodar fila-email
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(registro fila-email) == "$reg_antes" ]]; then
        ok "saiu com 0, 'executor é o PHP', o registro não mudou"
    else
        aviso "depois da troca do executor (R2): código $codigo"; rc=1
    fi
    # Um aviso a menos (como se fosse o dia seguinte): com o executor php, a
    # rotina do Node não o refaz — quem avisaria é o cron.php.
    mariadb "$DB" -e "DELETE FROM notifications WHERE user_id = $id_gestor AND module = 'documentos' AND message LIKE '%[doc!_id=$id_doc]' ESCAPE '!'"
    reg_antes=$(registro documentos-vencimentos)
    avisos=$(avisos_doc)
    rodar documentos-vencimentos
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $(avisos_doc) -eq $avisos && $(registro documentos-vencimentos) == "$reg_antes" ]]; then
        ok "documentos-vencimentos: 'executor é o PHP', o aviso apagado não volta, o registro não mudou"
    else
        aviso "documentos-vencimentos depois da troca do executor (R2): código $codigo, $(avisos_doc) aviso(s) (antes $avisos)"; rc=1
    fi
    # A rotina da Manutenção também não roda com o executor php: o plano
    # vencido de novo não vira OS, nada é avisado e o registro fica.
    mariadb "$DB" -e "UPDATE man_maintenance_plans SET next_date = CURDATE() - INTERVAL 3 DAY WHERE id = $pid_r"
    reg_antes=$(registro manutencao-rotina)
    contar_rotina_b
    local os_antes=$n_os av_antes=$n_av mail_antes=$n_mail
    rodar manutencao-rotina
    contar_rotina_b
    if [[ $codigo -eq 0 && $saida == *'executor é o PHP'* && $n_os -eq $os_antes && $n_av -eq $av_antes \
          && $n_mail -eq $mail_antes && $(registro manutencao-rotina) == "$reg_antes" ]]; then
        ok "manutencao-rotina com o executor php: saiu com 0, 'executor é o PHP', nenhuma OS, aviso ou e-mail novo, o registro não mudou"
    else
        aviso "manutencao-rotina com o executor php: código $codigo, $n_os OS, $n_av avisos, $n_mail e-mails (antes: $os_antes, $av_antes, $mail_antes)"; rc=1
    fi
    rotina_b_limpar
    if [[ -z $cl_antes ]]; then
        mariadb "$DB" -e "DELETE FROM settings WHERE setting_key = 'cleanup.enabled'"
    else
        mariadb "$DB" -e "UPDATE settings SET setting_value = '$cl_antes' WHERE setting_key = 'cleanup.enabled'"
    fi
    ex estado || true

    mariadb "$DB" -e "DELETE FROM mail_queue WHERE to_email = 'ensaio-fila@example.com'"
    limpar_vencimento
    if [[ -f $RUN/smtp.pid ]]; then kill "$(cat "$RUN/smtp.pid")" 2>/dev/null || true; rm -f "$RUN/smtp.pid"; fi
    return $rc
}

# ---------------------------------------------------------------------------
# Conta e Administração no servidor (etapa 3, webapp/docs/porte-administracao.md
# AD102, AD106, AD107, AD114, §3.7): os comandos do operador (unificar-migrar e
# unificar-contas) com o usuário sem privilégio e as duas contas do MariaDB
# fora do alcance do Node; o instalador de banco novo do provisionar.sh; a
# tela de status do backup e o checkup lendo o que o backup.sh e o smoke-test
# gravam; a rede da unit da API; e a restauração de verdade (unificar-restaurar)
# no banco do ensaio. Rode depois de "webapp" e de "backup".
USUARIO_CLI=unificar-cli
DB_USUARIO_MIGRACOES_ENS=unificar_mig_ens
DB_USUARIO_CONTAS_ENS=unificar_contas_ens

# migracoes_do_d_no_ensaio — o passo 10 do runbook do dia D (etapa 11,
# webapp/docs/virada.md V1, V6 e V9), na ordem do dia: a versão traz
# sql/migrations/node; os GRANT da origem "migracao-do-d" ficaram de fora no
# banco sem as migrações do D (o webapp_sql_privilegios acima pulou com
# aviso, sem falhar); o unificar-migrar --aplicar (conta de DDL) roda as do
# D; o unificar-schema-confere sai 0 (e 1, nomeando a coluna, com uma coluna
# a mais de propósito); e o passo pós-migração (webapp_sql_privilegios com
# "exigir", o --somente privilegios do provisionar) dá o GRANT da coluna.
migracoes_do_d_no_ensaio() {
    local envmig=$ETC/migracoes.env envcontas=$ETC/contas.env saida cod n_d
    local opr=(env UNIFICAR_LIB="$VPS/lib/comum.sh" NODE_DIR="$NODE_DIR" WEBAPP_ATUAL="$WEBAPP_BASE/atual"
        WEBAPP_ENV="$ETC/webapp.env" USUARIO_CLI="$USUARIO_CLI" MIGRACOES_ENV="$envmig" CONTAS_ENV="$envcontas")
    msg "Migrações do D (passo 10 do runbook): a versão, o unificar-migrar, o schema-confere e o GRANT do D"
    n_d=$(find "$WEBAPP_BASE/atual/sql/migrations/node" -maxdepth 1 -name '*.sql' -type f 2>/dev/null | wc -l)
    [[ $n_d -gt 0 ]] || erro "a versão construída não tem sql/migrations/node (webapp_construir)"
    ok "a versão traz $n_d migrações do D em sql/migrations/node"
    if mariadb -N -B -e "SHOW GRANTS FOR '$DB_USUARIO_WEBAPP'@'localhost'" | grep -F 'rh_schedules` TO' | grep -q 'vacation_id'; then
        aviso "o usuário do Node já tem GRANT em vacation_id antes das migrações do D"
    else
        ok "antes das migrações do D: nenhum GRANT da origem migracao-do-d (pulado com aviso, sem falhar)"
    fi
    if ! id "$USUARIO_CLI" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_CLI"
    fi
    webapp_contas_do_operador "$DB" "$DB_USUARIO_MIGRACOES_ENS" "$envmig" \
        "$DB_USUARIO_CONTAS_ENS" "$envcontas" "$VPS/mariadb/contas-privilegios.txt" >/dev/null
    cod=0; saida=$("${opr[@]}" bash "$VPS/migrar.sh" --aplicar 2>&1) || cod=$?
    [[ $cod -eq 0 && $(grep -c '^== node/.*: OK' <<<"$saida") -eq $n_d ]] \
        || { printf '%s\n' "$saida" | tail -8 | sed 's/^/    | /'; erro "unificar-migrar --aplicar das migrações do D: código $cod"; }
    ok "unificar-migrar --aplicar (conta de DDL): as $n_d migrações do D OK"
    cod=0; saida=$("${opr[@]}" bash "$VPS/schema-confere.sh" 2>&1) || cod=$?
    [[ $cod -eq 0 ]] || { printf '%s\n' "$saida" | tail -8 | sed 's/^/    | /'; erro "unificar-schema-confere: código $cod"; }
    ok "unificar-schema-confere: $(tail -1 <<<"$saida")"
    mariadb "$DB" -e "ALTER TABLE meu_notas ADD COLUMN ensaio_sobra INT NULL"
    cod=0; saida=$("${opr[@]}" bash "$VPS/schema-confere.sh" 2>&1) || cod=$?
    mariadb "$DB" -e "ALTER TABLE meu_notas DROP COLUMN ensaio_sobra"
    [[ $cod -eq 1 && $saida == *'meu_notas: colunas (nome, ordem, tipo ou nulidade): ensaio_sobra'* ]] \
        || { printf '%s\n' "$saida" | tail -4 | sed 's/^/    | /'; erro "unificar-schema-confere com a coluna a mais: código $cod"; }
    ok "unificar-schema-confere com uma coluna a mais de propósito: código 1, nomeando meu_notas.ensaio_sobra"
    local sql
    sql=$(webapp_sql_privilegios "$VPS/mariadb/webapp-privilegios.txt" "$DB" "$DB_USUARIO_WEBAPP" 1 exigir)
    mariadb <<<"$sql"
    mariadb -N -B -e "SHOW GRANTS FOR '$DB_USUARIO_WEBAPP'@'localhost'" | grep -F 'rh_schedules` TO' | grep -q 'vacation_id' \
        || erro "o passo pós-migração não deu o GRANT de rh_schedules.vacation_id"
    ok "passo pós-migração (exigir): o usuário do Node tem o GRANT de rh_schedules.vacation_id"
}

administracao() {
    local rc=0 envmig=$ETC/migracoes.env envcontas=$ETC/contas.env saida cod
    [[ -f $WEBAPP_BASE/atual/api/dist/contas.js && -f $ETC/webapp.env && -f $RUN/webapp.pid ]] \
        || erro "rode '$0 webapp' antes (falta a versão construída, o webapp.env ou o Node no ar)"
    [[ -f $ETC/unificar.env && -f $EB/backup-comprovante/ultimo.json ]] || erro "rode '$0 backup' antes (falta o repositório do restic e o comprovante)"
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1")
    local opr=(env UNIFICAR_LIB="$VPS/lib/comum.sh" NODE_DIR="$NODE_DIR" WEBAPP_ATUAL="$WEBAPP_BASE/atual"
        WEBAPP_ENV="$ETC/webapp.env" USUARIO_CLI="$USUARIO_CLI" MIGRACOES_ENV="$envmig" CONTAS_ENV="$envcontas")
    # Como o usuário do banco do Node (a senha pelo ambiente, não pelo argumento);
    # nunca derruba o roteiro (a recusa é o esperado) e devolve só a linha do
    # erro, sem o eco do comando que o cliente faz.
    sqlw() {
        local s
        s=$(MYSQL_PWD=$(<"$ETC/db-webapp.senha") mariadb --protocol=socket -u "$DB_USUARIO_WEBAPP" -N -B "$DB" -e "$1" 2>&1) || true
        if [[ $s == *'ERROR '[0-9]* ]]; then grep -o 'ERROR [0-9].*' <<<"$s" | head -1; else printf '%s\n' "$s"; fi
    }

    # O site do ensaio com o app novo (um "subir" ou "testar" depois do
    # "webapp" regrava o site do modelo).
    if [[ $("${c[@]}" -o /dev/null -w '%{http_code}' "$URL/app/api/healthz" || true) != 200 ]]; then
        renderizar "$VPS/nginx/unificar-app.conf" "$ETC/nginx/unificar-app.conf" \
            WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 >/dev/null || true
        APP_NOVO_ENSAIO="include $ETC/nginx/unificar-app.conf;" renderizar_tudo >/dev/null
        nginx -t -c "$ETC/nginx/nginx.conf" >/dev/null 2>&1 && nginx -s reload -c "$ETC/nginx/nginx.conf"
        sleep 1
        [[ $("${c[@]}" -o /dev/null -w '%{http_code}' "$URL/app/api/healthz" || true) == 200 ]] \
            || erro "pelo Nginx, $URL/app/api/healthz não responde 200 (rode '$0 webapp')"
    fi

    msg "1. Usuário $USUARIO_CLI e as contas do MariaDB do operador (webapp_contas_do_operador, como o provisionar.sh)"
    if ! id "$USUARIO_CLI" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_CLI"
    fi
    webapp_contas_do_operador "$DB" "$DB_USUARIO_MIGRACOES_ENS" "$envmig" \
        "$DB_USUARIO_CONTAS_ENS" "$envcontas" "$VPS/mariadb/contas-privilegios.txt"
    mariadb -N -B -e "SHOW GRANTS FOR '$DB_USUARIO_CONTAS_ENS'@'localhost'" | sed 's/IDENTIFIED BY PASSWORD .*//; s/^/    /'
    if [[ $(stat -c '%U %a' "$envmig" "$envcontas" | sort -u) == "root 600" ]]; then
        ok "$envmig e $envcontas: root 0600 (o Node e o $USUARIO_CLI não leem)"
    else
        aviso "arquivos das contas do operador fora de root 0600"; rc=1
    fi
    if grep -q 'MIGRACOES_DB\|CONTAS_DB' "$ETC/webapp.env"; then
        aviso "a senha de uma conta do operador está no webapp.env (o Node a teria)"; rc=1
    else
        ok "nenhuma conta do operador no webapp.env"
    fi

    msg "2. unificar-migrar --status (dist/migracoes.js da versão, como $USUARIO_CLI, conta de DDL)"
    cod=0; saida=$("${opr[@]}" bash "$VPS/migrar.sh" --status 2>&1) || cod=$?
    local n_arq n_feitas
    # as de cima e as do D (sql/migrations/node; etapa 11, V1), já aplicadas no "webapp"
    n_arq=$(find "$WEBAPP_BASE/atual/sql/migrations" -maxdepth 2 -name '*.sql' -type f | wc -l)
    n_feitas=$(grep -c '^  \[x\]' <<<"$saida" || true)
    if [[ $cod -eq 0 && $n_arq -gt 0 && $n_feitas -eq $n_arq ]]; then
        ok "saiu com 0: $n_feitas de $n_arq migrações da versão marcadas [x] (MIGRACOES_DIR = a sql/migrations da versão publicada)"
    else
        aviso "--status: código $cod, $n_feitas [x] de $n_arq arquivos"; printf '%s\n' "$saida" | tail -5 | sed 's/^/    | /'; rc=1
    fi

    msg "3. unificar-migrar --aplicar com uma migração nova (DDL da conta própria) e uma com DROP (recusada)"
    local mdir=$EB/migracoes-ensaio envx=$ETC/webapp-migracoes-ensaio.env
    rm -rf -- "$mdir"; install -d -m 0755 "$mdir"
    cp -a "$WEBAPP_BASE/atual/sql/migrations/." "$mdir/"
    printf '%s\n' "CREATE TABLE ensaio_adm3_migracao (id INT NOT NULL PRIMARY KEY, nota VARCHAR(20) NOT NULL DEFAULT 'ok') ENGINE=InnoDB;" \
        "ALTER TABLE ensaio_adm3_migracao ADD INDEX ix_nota (nota);" >"$mdir/900_ensaio_adm3.sql"
    chmod 0644 "$mdir"/*.sql
    sed "s|^MIGRACOES_DIR=.*|MIGRACOES_DIR=$mdir|" "$ETC/webapp.env" >"$envx"; chmod 0600 "$envx"
    cod=0; saida=$("${opr[@]}" WEBAPP_ENV="$envx" bash "$VPS/migrar.sh" --aplicar 2>&1) || cod=$?
    if [[ $cod -eq 0 && $saida == *'== 900_ensaio_adm3.sql: OK'* ]] \
        && [[ $(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM schema_migrations WHERE filename = '900_ensaio_adm3.sql'") == 1 ]] \
        && [[ $(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = '$DB' AND table_name = 'ensaio_adm3_migracao' AND index_name = 'ix_nota'") == 1 ]]; then
        ok "--aplicar: 900_ensaio_adm3.sql OK (CREATE TABLE + índice), registrada em schema_migrations, auditada: $(mariadb -N -B "$DB" -e "SELECT details FROM audit_log WHERE action = 'migrations.apply' ORDER BY id DESC LIMIT 1")"
    else
        aviso "--aplicar: código $cod"; printf '%s\n' "$saida" | tail -6 | sed 's/^/    | /'; rc=1
    fi
    printf '%s\n' "DROP TABLE ensaio_adm3_migracao;" >"$mdir/901_ensaio_adm3_drop.sql"; chmod 0644 "$mdir/901_ensaio_adm3_drop.sql"
    cod=0; saida=$("${opr[@]}" WEBAPP_ENV="$envx" bash "$VPS/migrar.sh" --aplicar 2>&1) || cod=$?
    if [[ $cod -eq 1 && $saida == *'901_ensaio_adm3_drop.sql: FALHOU'* ]] \
        && [[ $(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB' AND table_name = 'ensaio_adm3_migracao'") == 1 ]]; then
        ok "DROP TABLE recusado (a conta de DDL não tem DROP): saiu com 1, a tabela ficou, $(grep -o '! .*' <<<"$saida" | head -1 | cut -c1-90)"
    else
        aviso "migração com DROP: código $cod"; printf '%s\n' "$saida" | tail -4 | sed 's/^/    | /'; rc=1
    fi
    saida=$(sqlw "CREATE TABLE ensaio_adm3_pelo_node (id INT)")
    if [[ $saida == *'ERROR 1142'* ]]; then ok "o usuário do Node não cria tabela: ${saida:0:70}"; else aviso "o usuário do Node: $saida"; rc=1; fi
    mariadb "$DB" -e "DROP TABLE IF EXISTS ensaio_adm3_migracao; DELETE FROM schema_migrations WHERE filename LIKE '90%_ensaio_adm3%'"
    rm -rf -- "$mdir" "$envx"

    msg "4. Instalador de banco novo (instalar_banco_novo do provisionar.sh --instalar) num banco vazio"
    local inst=${DB}_inst
    [[ $inst =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "nome de banco inválido: $inst"
    mariadb -e "DROP DATABASE IF EXISTS \`$inst\`; CREATE DATABASE \`$inst\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
    if (instalar_banco_novo "$REPO" "$inst") >"$RUN/instalar.log" 2>&1; then
        local faltam admin_hash
        faltam=$(comm -23 <(find "$REPO/sql/migrations" -maxdepth 1 -name '*.sql' -printf '%f\n' | sort) \
            <(mariadb -N -B "$inst" -e "SELECT filename FROM schema_migrations" | sort) | wc -l)
        admin_hash=$(mariadb -N -B "$inst" -e "SELECT CONCAT(LENGTH(password_hash), '/', force_password_change) FROM users WHERE username = 'admin'")
        if [[ $faltam -eq 0 && $admin_hash == 0/1 ]]; then
            ok "$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$inst'") tabelas, todas as migrações marcadas ('instalação'), o admin semeado sem senha (hash vazio, troca obrigatória)"
        else
            aviso "instalador: $faltam migração(ões) sem marca, admin '$admin_hash'"; rc=1
        fi
        if (instalar_banco_novo "$REPO" "$inst") >/dev/null 2>&1; then
            aviso "o instalador rodou de novo num banco com tabelas"; rc=1
        else
            ok "num banco que já tem tabelas, o instalador recusa (nunca por cima de dados)"
        fi
    else
        aviso "instalar_banco_novo falhou"; tail -5 "$RUN/instalar.log" | sed 's/^/    | /'; rc=1
    fi
    mariadb -e "DROP DATABASE IF EXISTS \`$inst\`"

    msg "5. unificar-contas (dist/contas.js, como $USUARIO_CLI, conta das contas de administrador)"
    local hash_antes senha_nova
    hash_antes=$(mariadb -N -B "$DB" -e "SELECT password_hash FROM users WHERE username = 'admin'")
    cod=0; saida=$("${opr[@]}" bash "$VPS/contas.sh" listar-admins 2>&1) || cod=$?
    if [[ $cod -eq 0 && $saida == *total=* && $saida != *@* ]]; then ok "listar-admins: $(tr '\n' ' ' <<<"$saida")"; else aviso "listar-admins: código $cod"; rc=1; fi
    senha_nova="Ensaio-$(openssl rand -hex 6)-Aa1"
    cod=0; saida=$(printf '%s\n%s\n' "$senha_nova" "$senha_nova" | "${opr[@]}" bash "$VPS/contas.sh" senha admin 2>&1) || cod=$?
    if [[ $cod -eq 0 && $saida == *'ok: senha da conta id='* \
        && $(mariadb -N -B "$DB" -e "SELECT password_hash <> '$(escapar_sql "$hash_antes")' AND force_password_change = 0 FROM users WHERE username = 'admin'") == 1 ]]; then
        ok "senha admin (lida do stdin, nunca de argumento): $(grep -o 'ok: .*' <<<"$saida")"
    else
        aviso "senha admin: código $cod"; printf '%s\n' "$saida" | tail -3 | sed 's/^/    | /'; rc=1
    fi
    if [[ $saida == *"$senha_nova"* ]]; then aviso "a senha apareceu na saída"; rc=1; fi
    printf '    auditoria: %s\n' "$(mariadb -N -B "$DB" -e "SELECT CONCAT(action, ' user_id=', IFNULL(user_id, 'NULL'), ' ', details) FROM audit_log WHERE module = 'admin' AND action = 'password.reset' ORDER BY id DESC LIMIT 1")"
    cod=0; saida=$("${opr[@]}" bash "$VPS/contas.sh" rebaixar admin 2>&1) || cod=$?
    if [[ $cod -eq 3 ]]; then ok "rebaixar o último administrador ativo: recusado (saiu com 3)"; else aviso "rebaixar o último admin: código $cod"; rc=1; fi
    cod=0; saida=$("${opr[@]}" bash "$VPS/contas.sh" dados admin --telefone="(00) 0000-0000" 2>&1) || cod=$?
    if [[ $cod -eq 0 && $saida != *'0000-0000'* ]]; then ok "dados admin --telefone: $(tr '\n' ' ' <<<"$saida" | cut -c1-90)"; else aviso "dados admin: código $cod"; rc=1; fi
    # E o Node continua sem alcançar o administrador (a visão filtra is_admin = 0, DA2).
    saida=$(sqlw "UPDATE users SET password_hash = '' WHERE username = 'admin'")
    if [[ $saida == *'ERROR 1143'* || $saida == *'ERROR 1142'* ]]; then ok "o usuário do Node não grava password_hash em users: ${saida:0:60}"; else aviso "UPDATE users pelo Node: $saida"; rc=1; fi
    saida=$(sqlw "UPDATE unificar_webapp_contas SET name = name WHERE username = 'admin'; SELECT ROW_COUNT()")
    if [[ $saida == 0 ]]; then ok "pela visão de contas, o administrador não aparece (0 linhas)"; else aviso "visão de contas e o admin: $saida"; rc=1; fi
    # Nem pedido de redefinição para o administrador (carga_deploy2-02): o
    # PHP, no ar até a virada, aceitaria a linha e trocaria a senha dele.
    saida=$(sqlw "INSERT INTO password_resets (user_id, token_hash, expires_at) SELECT id, REPEAT('e', 64), '2099-12-31' FROM users WHERE username = 'admin'")
    if [[ $saida == *'ERROR 1142'* ]]; then ok "o usuário do Node não grava direto em password_resets: ${saida:0:60}"; else aviso "INSERT em password_resets pelo Node: $saida"; rc=1; fi
    saida=$(sqlw "INSERT INTO unificar_webapp_redefinicoes (user_id, token_hash, expires_at) SELECT id, REPEAT('e', 64), DATE_ADD(NOW(), INTERVAL 30 MINUTE) FROM users WHERE username = 'admin'")
    if [[ $saida == *'ERROR 1369'* ]]; then ok "pela visão de redefinições, pedido para o administrador recusado (CHECK OPTION)"; else aviso "visão de redefinições e o admin: $saida"; rc=1; fi
    mariadb "$DB" -e "DELETE FROM password_resets WHERE token_hash = REPEAT('e', 64)"

    msg "6. Pela API: entrar com a senha nova, status do backup, checkup e atualizações"
    local jar=$RUN/cookies-adm.txt csrf json
    rm -f "$jar"
    mariadb "$DB" -e "DELETE FROM login_attempts"
    csrf=$("${c[@]}" -c "$jar" -H 'Content-Type: application/json' -H "Origin: $URL" \
        --data "{\"login\":\"admin\",\"senha\":\"$senha_nova\"}" "$URL/app/api/auth/login" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
    if [[ -n $csrf ]]; then ok "o Node aceitou a senha gravada pelo unificar-contas"; else aviso "não entrei como admin com a senha nova"; rc=1; fi
    json=$("${c[@]}" -b "$jar" "$URL/app/api/admin/backup")
    if jq -e '.registrado == true and .nivel == "ok" and (.estado.backup.snapshot | test("^[0-9a-f]{8,64}$")) and .estado.conferencia.ok == true and .estado.ensaio.ok == true' >/dev/null 2>&1 <<<"$json"; then
        ok "GET /app/api/admin/backup (o estado.json que o backup.sh grava, lido pelo Node na caixa da unit): $(jq -c '{nivel, idadeHoras, backup: .estado.backup, conferencia: .estado.conferencia, ensaio: .estado.ensaio}' <<<"$json")"
    else
        aviso "status do backup: $(head -c 300 <<<"$json")"; rc=1
    fi
    printf '    %s\n' "$(stat -c '%n %U %a' "$EB/backup-comprovante/estado.json" 2>/dev/null)"
    json=$("${c[@]}" -b "$jar" "$URL/app/api/admin/checkup")
    if jq -e '.' >/dev/null 2>&1 <<<"$json"; then
        printf '    checkup: %s\n' "$(jq -r '[.. | objects | select(has("titulo") and has("nivel")) | "\(.titulo)=\(.nivel)"] | join("; ")' <<<"$json" | cut -c1-900)"
        if jq -e '[.. | objects | select(.titulo? == "Exposição das pastas")] | length == 1' >/dev/null <<<"$json"; then
            ok "checkup traz 'Exposição das pastas' (SMOKE_ESTADO do smoke-test --raiz)"
        else
            aviso "checkup sem 'Exposição das pastas' (o smoke-test --raiz rodou? $EB/smoke/ultimo.json)"; rc=1
        fi
    else
        aviso "checkup: $(head -c 200 <<<"$json")"; rc=1
    fi
    json=$("${c[@]}" -b "$jar" "$URL/app/api/admin/migracoes")
    if jq -e '.' >/dev/null 2>&1 <<<"$json"; then ok "GET /app/api/admin/migracoes (só leitura): $(jq -c '{pendentes: (.pendentes // null | if type == "array" then length else . end)}' <<<"$json" 2>/dev/null | cut -c1-120)"; else aviso "migracoes: $(head -c 200 <<<"$json")"; rc=1; fi

    msg "7. Rede da unit da API (webapp_rede_da_api): SMTP e IMAP do settings, sem Moodle"
    mariadb "$DB" -e "INSERT INTO settings (setting_key, setting_value) VALUES ('mail.inbox.host', '10.254.25.26') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    local rede
    rede=$(webapp_rede_da_api "$ETC/webapp.env" "$DB" "")
    printf '    %s\n' "${rede//$'\n'/ | }"
    if [[ $rede == *'IPAddressDeny=any'* && $rede == *10.254.25.26* ]]; then ok "saída negada por padrão, liberada para o servidor da caixa (10.254.25.26)"; else aviso "rede da API sem o IMAP"; rc=1; fi
    renderizar "$VPS/systemd/unificar-webapp.service" "$RUN/unificar-webapp-rede.service" \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$ETC/webapp.env" WEBAPP_ATUAL="$WEBAPP_BASE/atual" \
        NODE_BIN="$NODE_DIR/bin/node" WEBAPP_PORTA="$WEBAPP_PORTA" \
        WEBAPP_ESCRITA="$(webapp_api_escrita "$ETC/webapp.env" php "$RAIZ/uploads")" WEBAPP_CPU="$(webapp_api_cpu php)" \
        WEBAPP_MEMORIA_ALTA=1G WEBAPP_MEMORIA_MAX=1536M WEBAPP_REDE="$rede" || true
    install -d -m 0755 "$RUN/units-rede"; mv -f "$RUN/unificar-webapp-rede.service" "$RUN/units-rede/unificar-webapp.service"
    if SYSTEMD_UNIT_PATH="$RUN/units-rede:" systemd-analyze verify "$RUN/units-rede/unificar-webapp.service"; then ok "systemd-analyze verify da unit com essa rede"; else aviso "systemd-analyze verify reclamou"; rc=1; fi
    # As linhas de gravação são as do modo PHP (webapp_api_escrita, etapa 11
    # V15): as duas pastas compartilhadas, a raiz da Manutenção e as raízes do
    # RH (etapa 6a, docs/porte-rh.md §16) — a rede não muda nada delas.
    if [[ $(grep '^ReadWritePaths=' "$RUN/units-rede/unificar-webapp.service") \
        == "$(webapp_api_escrita "$ETC/webapp.env" php "$RAIZ/uploads" | grep '^ReadWritePaths=')" ]] \
        && [[ $(grep '^ReadWritePaths=' "$RUN/units-rede/unificar-webapp.service" | head -1) == "ReadWritePaths=$RAIZ/uploads/layouts $RAIZ/uploads/documentos" ]]; then
        ok "ReadWritePaths da API sem mudança (uploads/layouts, uploads/documentos e as raízes do RH): a etapa só LÊ o estado do backup e do smoke"
    else
        aviso "ReadWritePaths da API mudou"; rc=1
    fi
    rm -rf -- "$RUN/units-rede"
    mariadb "$DB" -e "DELETE FROM settings WHERE setting_key = 'mail.inbox.host'"

    msg "8. unificar-restaurar (restaurar.sh) no banco do ensaio: recusa, restauração, higiene e Redis"
    local envr=$ETC/unificar.env prefixo
    prefixo=$(valor_env "$ETC/webapp.env" REDIS_PREFIX)
    mariadb "$DB" -e "INSERT INTO settings (setting_key, setting_value) VALUES ('ensaio.marca_restauracao', 'depois-do-backup') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    redis-cli SET "${prefixo}2fa:configurando:ensaio-adm3" 1 EX 600 >/dev/null
    local rr=(env UNIFICAR_ENV="$envr" UNIFICAR_LIB="$VPS/lib/comum.sh" WEBAPP_ENV="$ETC/webapp.env"
        RESTAURACOES_DIR="$EB/restauracao" UNIFICAR_HIGIENE="$VPS/restaurar-higiene.sql")
    cod=0; "${rr[@]}" bash "$VPS/restaurar.sh" --sem-arquivos --confirmar outro_banco >"$RUN/restaurar.log" 2>&1 || cod=$?
    if [[ $cod -eq 3 && $(mariadb -N -B "$DB" -e "SELECT setting_value FROM settings WHERE setting_key = 'ensaio.marca_restauracao'") == depois-do-backup ]]; then
        ok "confirmação com outro nome: recusada (saiu com 3), nada mudou"
    else
        aviso "confirmação errada: código $cod"; tail -3 "$RUN/restaurar.log" | sed 's/^/    | /'; rc=1
    fi
    local epoca_antes
    epoca_antes=$(mariadb -N -B "$DB" -e "SELECT IFNULL(MAX(setting_value), 0) FROM settings WHERE setting_key = 'security.session_epoch'")
    cod=0; "${rr[@]}" bash "$VPS/restaurar.sh" --sem-arquivos --confirmar "$DB" >"$RUN/restaurar.log" 2>&1 || cod=$?
    sed 's/^/    | /' "$RUN/restaurar.log" | tail -14
    local marca epoca chaves
    marca=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM settings WHERE setting_key = 'ensaio.marca_restauracao'")
    epoca=$(mariadb -N -B "$DB" -e "SELECT IFNULL(MAX(setting_value), 0) FROM settings WHERE setting_key = 'security.session_epoch'")
    chaves=$(redis-cli --scan --pattern "${prefixo}2fa:configurando:*" | wc -l)
    if [[ $cod -eq 0 && $marca -eq 0 && $epoca -gt $epoca_antes && $chaves -eq 0 ]]; then
        ok "restaurado (saiu com 0): o que veio depois do backup sumiu, época de sessão $epoca_antes → $epoca, 2FA em andamento apagado no Redis"
    else
        aviso "restauração: código $cod, marca $marca, época $epoca_antes → $epoca, chaves 2fa $chaves"; rc=1
    fi
    if grep -qiE '@example|admin@|Admin@12345' "$RUN/restaurar.log"; then aviso "a saída da restauração tem dado de pessoa ou senha"; rc=1; else ok "saída só com ids e contagens"; fi
    cod=$("${c[@]}" -b "$jar" -o /dev/null -w '%{http_code}' "$URL/app/api/admin/backup")
    if [[ $cod == 401 ]]; then ok "a sessão aberta antes da restauração caiu (HTTP $cod)"; else aviso "sessão anterior à restauração: HTTP $cod"; rc=1; fi
    rm -rf -- "$EB/restauracao" "$jar"
    return $rc
}

# ---------------------------------------------------------------------------
# Etapa 11 (webapp/docs/virada.md V13–V24): o modo "instalado sem publicar" e
# o T0 do runbook no modo "sem PHP", na ordem, cronometrado.

# como_web COMANDO... — como o usuário do Nginx (www-data), para conferir o
# que ele NÃO lê.
como_web() {
    setpriv --reuid="$USUARIO_WEB" --regid="$USUARIO_WEB" --init-groups -- "$@"
}

# instalado — o T-7 (V13): o Node instalado e construído, a unit parada, sem
# /app/ no Nginx, e o PHP servindo tudo como antes; trocar para publicar não
# reconstrói. Depois de "webapp" (que constrói a versão).
instalado() {
    local rc=0 cod
    [[ -f $WEBAPP_BASE/atual/api/dist/index.js ]] || erro "rode '$0 webapp' antes (falta a versão construída)"
    msg "T-7: instalado sem publicar — a unit parada, o site sem /app/"
    parar_node
    renderizar_tudo >/dev/null
    nginx -t -q -c "$ETC/nginx/nginx.conf" && nginx -s reload -c "$ETC/nginx/nginx.conf"
    sleep 1
    if [[ -f $WEBAPP_BASE/atual/VERSAO ]]; then ok "build presente: $(head -1 "$WEBAPP_BASE/atual/VERSAO")"; else aviso "sem a versão construída"; rc=1; fi
    if [[ -f $RUN/webapp.pid ]] && kill -0 "$(cat "$RUN/webapp.pid")" 2>/dev/null; then
        aviso "o Node continua no ar"; rc=1
    else
        ok "unit do Node parada (nenhum processo do $USUARIO_WEBAPP ouvindo em $WEBAPP_PORTA)"
    fi
    if compgen -G "$ETC/systemd/timers.target.wants/unificar-tarefa@*.timer" >/dev/null; then
        aviso "há timer de tarefa ligado"; rc=1
    else
        ok "timers das tarefas desligados (nenhum em timers.target.wants)"
    fi
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}' "$URL/app/" || true)
    if [[ $cod == 404 ]]; then ok "/app/ → 404 (não publicado)"; else aviso "/app/ → HTTP $cod (esperado 404)"; rc=1; fi
    msg "smoke-test sem --app (o PHP), com o Node instalado"
    if UNIFICAR_ENV=/nao-existe bash "$VPS/smoke-test.sh" --ip 127.0.0.1 -k --http-base nao "$URL" >"$LOG/smoke-instalado.log" 2>&1; then
        ok "smoke-test do PHP verde ($(grep -oE '[0-9]+ conferências passaram' "$LOG/smoke-instalado.log"))"
    else
        aviso "smoke-test do PHP: $(tail -1 "$LOG/smoke-instalado.log")"; grep FALHA "$LOG/smoke-instalado.log" | head -5; rc=1
    fi
    msg "Trocar para publicar (WEBAPP_PUBLICAR=1): a mesma versão, sem reconstruir"
    # O nome da versão é o resumo da árvore (o mesmo cálculo do "webapp"): a
    # versão desta árvore já existe, então publicar só inclui o /app/ no site
    # e sobe a unit — nada é construído de novo.
    local hash nome
    hash=$(cd "$REPO" && git -c safe.directory="$REPO" ls-files -co --exclude-standard -z -- webapp sql/migrations \
        | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12)
    nome=ensaio-$hash
    if [[ -f $WEBAPP_BASE/versoes/$nome/VERSAO && $(readlink "$WEBAPP_BASE/atual") == "versoes/$nome" ]]; then
        ok "a versão $nome já está construída e no link: publicar não reconstrói"
    else
        aviso "a versão desta árvore não está construída no link: publicar reconstruiria"; rc=1
    fi
    APP_NOVO_ENSAIO="include $ETC/nginx/unificar-app.conf;" renderizar_tudo >/dev/null
    nginx -t -q -c "$ETC/nginx/nginx.conf" && nginx -s reload -c "$ETC/nginx/nginx.conf"
    sleep 1
    subir_node_na_caixa
    cod=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}' "$URL/app/api/healthz" || true)
    if [[ $cod == 200 ]]; then ok "publicado: /app/api/healthz → 200"; else aviso "publicado: /app/api/healthz → HTTP $cod"; rc=1; fi
    return $rc
}

# tarefa-uma NOME — uma tarefa do Node na caixa da unit (o VIRADA_RODAR_TAREFA
# do unificar-virada rotinas, no ensaio).
tarefa_uma() {
    executar_tarefa_na_caixa "${1:?nome da tarefa}"
}

virada() {
    local rc=0 tempos=$LOG/virada-tempos.tsv envv=$ETC/unificar-virada.env senha=$ETC/restic.senha
    [[ -S $SOCK ]] || erro "o ensaio não está no ar com o PHP (rode: $0 subir)"
    [[ -f $WEBAPP_BASE/atual/api/dist/index.js ]] || erro "rode '$0 webapp' antes (falta a versão construída)"
    [[ -f $ETC/systemd/unificar-tarefa@.service ]] || erro "rode '$0 tarefas' antes (as units das tarefas)"
    if [[ ! -f $RUN/webapp.pid ]] || ! kill -0 "$(cat "$RUN/webapp.pid")" 2>/dev/null; then
        subir_node_na_caixa
    fi
    : >"$tempos"
    local nome_passo="" inicio_passo=0
    fim_passo() {
        [[ -n $nome_passo ]] || return 0
        printf '%s\t%s\n' "$nome_passo" "$(( ($(date +%s%N) - inicio_passo) / 1000000 ))" >>"$tempos"
        nome_passo=""
    }
    passo() { fim_passo; nome_passo=$1; inicio_passo=$(date +%s%N); msg "T0 — $1"; }

    # O unificar.env do ensaio para o unificar-virada (as chaves que ele lê).
    [[ -s $senha ]] || (umask 077; openssl rand -base64 48 >"$senha")
    install -d -m 0700 "$EB/restic-repo"
    install -m 0755 "$VPS/backup.sh" "$EB/sbin/unificar-backup"
    install -m 0755 "$VPS/executor.sh" "$EB/sbin/unificar-executor"
    escrever_env_virada() {
        (umask 077; cat >"$envv" <<ENV
DOMINIO=$DOMINIO
BASE=$EB
RAIZ=$RAIZ
CONFIG_DIR=$CONFIG_DIR
BACKUPS_DIR=$EB/backups
DB_NOME=$DB
DB_USUARIO=$DB_USUARIO
USUARIO_APP=$USUARIO_APP
USUARIO_WEBAPP=$USUARIO_WEBAPP
USUARIO_DEPLOY=$USUARIO_DEPLOY
PHP_VERSAO=$PHP_VERSAO
WEBAPP_ENV=$ETC/webapp.env
WEBAPP_BASE=$WEBAPP_BASE
NODE_DIR=$NODE_DIR
RESTIC_REPOSITORY=$EB/restic-repo
RESTIC_PASSWORD_FILE=$senha
RESTIC_HOST=unificar-ensaio
RESTIC_CACHE_DIR=$EB/restic-cache
BACKUP_TRABALHO=$EB/trabalho
BACKUP_COMPROVANTE=$EB/backup-comprovante/ultimo.json
SMOKE_ESTADO=$EB/smoke/ultimo.json
PHP_PUBLICAR=$1
ENV
        )
        chown root:root "$envv"
    }
    escrever_env_virada 1
    renderizar "$VPS/redis/unificar.conf" "$ETC/outros/redis-unificar.conf" REDIS_SENHA=ensaio || true
    # shellcheck disable=SC2016  # o "$1" é do script gerado
    printf '#!/usr/bin/env bash\nexec bash %q tarefa-uma "$1"\n' "$0" >"$EB/sbin/ensaio-rodar-tarefa"
    chmod 0755 "$EB/sbin/ensaio-rodar-tarefa"
    V() {
        env UNIFICAR_ENV="$envv" UNIFICAR_LIB="$VPS/lib/comum.sh" NGINX_ACESSO_DIR="$ACESSO_DIR" \
            VIRADA_NGINX_CONF="$ETC/nginx/nginx.conf" VIRADA_BACKUP_BIN="$EB/sbin/unificar-backup" \
            UNIFICAR_EXECUTOR="$EB/sbin/unificar-executor" VIRADA_PHP_BIN="$PHP_BIN" VIRADA_UNITS_DIR="$ETC/systemd" \
            VIRADA_RODAR_TAREFA="$EB/sbin/ensaio-rodar-tarefa" VIRADA_REDIS_CONF="$ETC/outros/redis-unificar.conf" \
            bash "$VPS/virada.sh" "$@"
    }
    ex() { UNIFICAR_ENV=$envv UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-executor" "$@" 2>&1 | { grep -v 'sem systemd' || true; } | sed 's/^/    | /'; return "${PIPESTATUS[0]}"; }
    local c=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o "$RUN/corpo-virada" -w '%{http_code}')
    local cod saida m

    # ---- T-1: as pré-condições (V22) ------------------------------------------
    passo "T-1 unificar-virada conferir (as faltas apontadas, depois tudo certo)"
    local wtmp=$RUN/webapp-conferir.env
    cp -p "$ETC/webapp.env" "$wtmp"
    sed -i -e 's#^APP_URL=.*#APP_URL=https://outro.ensaio.test#' -e 's#^MOODLE_ENABLED=.*#MOODLE_ENABLED=1#' -e 's#^MOODLE_URL=.*#MOODLE_URL=#' "$wtmp"
    mariadb "$DB" -e "REPLACE INTO settings (setting_key, setting_value) VALUES ('ia.ativo', '1'), ('meu.email.ativo', '1')"
    # O WEBAPP_ENV vem do unificar.env (o carregar_env do virada.sh o lê por
    # cima do ambiente): um unificar.env de passagem apontando para a cópia.
    local envv_ok=$envv
    envv=$RUN/unificar-conferir.env
    (umask 077; sed "s#^WEBAPP_ENV=.*#WEBAPP_ENV=$wtmp#" "$envv_ok" >"$envv")
    cod=0; saida=$(V conferir 2>&1) || cod=$?
    rm -f "$envv"; envv=$envv_ok
    printf '%s\n' "$saida" | grep -E 'FALTA' | sed 's/^/    /'
    if [[ $cod -eq 1 && $saida == *"APP_URL do webapp.env diferente"* && $saida == *"MOODLE_URL vazio"* \
        && $saida == *"Assistente LIGADO"* && $saida == *"e-mail pessoal LIGADO"* ]]; then
        ok "conferir aponta APP_URL diferente, MOODLE vazio e os interruptores ligados sem saída, e sai 1"
    else
        aviso "conferir não apontou as faltas plantadas (código $cod)"; rc=1
    fi
    if grep -qiE '@|example\.com' <<<"$saida"; then aviso "a saída do conferir tem e-mail"; rc=1; fi
    rm -f "$wtmp"
    # O padrão do ensaio arrumado: UPLOADS_URL=/uploads (XA4), os dois
    # interruptores desligados (o corte), o Redis do modelo conferido.
    sed -i 's#^UPLOADS_URL=.*#UPLOADS_URL=/uploads#' "$ETC/webapp.env"
    mariadb "$DB" -e "REPLACE INTO settings (setting_key, setting_value) VALUES ('ia.ativo', '0'), ('meu.email.ativo', '0')"
    cod=0; saida=$(V conferir 2>&1) || cod=$?
    if [[ $cod -eq 0 ]]; then ok "conferir com tudo certo: código 0"; else printf '%s\n' "$saida" | grep FALTA | sed 's/^/    /'; aviso "conferir: código $cod"; rc=1; fi

    # ---- 1. Página de manutenção (V23), no modo PHP ---------------------------
    passo "1 página de manutenção ligada (modo PHP), com 127.0.0.1 na lista"
    testar_manutencao() {
        local modo=$1 u n503=0 m2 antes_a antes_e
        m2=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
        antes_a=$(stat -c %s "$LOG/unificar.access.log"); antes_e=$(stat -c %s "$LOG/unificar.error.log" 2>/dev/null || echo 0)
        for u in "/" "/app/" "/index.php?m=documentos" "/index.php?m=rh&page=complaint_track&protocol=P&key=K" \
                 "/app/canal/denuncia" "/app/api/sem-rastro/rh/denuncias/consulta" "/app/api/rh/denuncias/bilhete" "/app/assets/x.js"; do
            cod=$(curl -sk --noproxy '*' --interface 127.0.0.2 --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -A "manut-$m2" \
                -o "$RUN/corpo-virada" -w '%{http_code}' "$URL$u" || true)
            if [[ $cod == 503 ]] && grep -q 'em manutenção' "$RUN/corpo-virada"; then n503=$((n503 + 1)); else aviso "($modo) $u de fora → HTTP $cod"; fi
        done
        [[ $n503 -eq 8 ]] && ok "($modo) de fora: 503 com a página em /, /app/, /index.php, o canal antigo e o novo, o bilhete e os arquivos"
        sleep 1
        if tail -c +$((antes_a + 1)) "$LOG/unificar.access.log" | grep -q "manut-$m2"; then aviso "($modo) a manutenção deixou linha no access log"; rc=1; else ok "($modo) nada no access log"; fi
        if tail -c +$((antes_e + 1)) "$LOG/unificar.error.log" 2>/dev/null | grep -qE 'canal|sem-rastro|denuncia|bilhete'; then aviso "($modo) o canal apareceu no error log"; rc=1; else ok "($modo) nada do canal no error log"; fi
        cod=$("${c[@]}" "$URL/app/api/healthz" || true)
        if [[ $cod == 200 ]]; then ok "($modo) o IP da lista (127.0.0.1) passa: /app/api/healthz → 200"; else aviso "($modo) o IP da lista → HTTP $cod"; rc=1; fi
    }
    V manutencao liga --ip 127.0.0.1 >/dev/null
    if [[ ! -f $ACESSO_DIR/00-unificar-manutencao.conf ]]; then ok "sem --aplicar: nada gravado"; else aviso "manutencao liga sem --aplicar gravou"; rc=1; fi
    V manutencao liga --ip 127.0.0.1 --aplicar || rc=1
    sleep 1
    testar_manutencao "modo PHP"

    # Para o subcomando r2 (a contingência, V39): duas mensagens pendentes no
    # retrato — uma que o Node envia depois do D e outra reservada até amanhã
    # (o Node não a pega), que tem de continuar pendente depois do acerto da
    # fila. Fictícias.
    mariadb "$DB" -e "DELETE FROM mail_queue WHERE to_email IN ('r2-enviada@example.com', 'r2-espera@example.com');
        INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts)
             VALUES ('r2-enviada@example.com', 'Ensaio do R2', '<p>Fictício.</p>', 'core', 'pending', 0);
        INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, reserved_by, reserved_at)
             VALUES ('r2-espera@example.com', 'Ensaio do R2', '<p>Fictício.</p>', 'core', 'pending', 0, 'ensaio-r2', NOW() + INTERVAL 1 DAY);"

    # ---- 2–5. Cron, retrato, migrate --status, executor node -------------------
    passo "3 retrato (sem --aplicar não grava; com --aplicar: backup, dump, contagens, cópias 0600)"
    local n_antes
    n_antes=$(find "$EB/backups" -type f 2>/dev/null | wc -l)
    V retrato >/dev/null || rc=1
    if [[ $(find "$EB/backups" -type f 2>/dev/null | wc -l) -eq $n_antes ]]; then ok "retrato sem --aplicar: nada gravado"; else aviso "retrato sem --aplicar gravou"; rc=1; fi
    saida=$(V retrato --aplicar 2>&1) || { printf '%s\n' "$saida" | tail -5; rc=1; }
    printf '%s\n' "$saida" | grep -E 'snapshot da virada|dump extra' | sed 's/^/    /'
    local pr
    pr=$(find "$EB/backups/virada" -mindepth 1 -maxdepth 1 -type d | sort | tail -1)
    if [[ -n $pr ]] && [[ -z $(find "$pr" -type f ! -perm 0600 -o -type f ! -user root) ]] && [[ -s $pr/$DB.sql && -s $pr/config/unificar.env ]]; then
        ok "retrato em $(basename "$pr"): $(find "$pr" -type f | wc -l) arquivos, todos 0600 do root (dump, contagens, arquivos por pasta, unificar.env, Nginx)"
    else
        aviso "retrato incompleto ou com permissão errada"; rc=1
    fi
    if grep -qiE '@|example\.com' <<<"$saida" || grep -qiE '@|example\.com' "$pr/arquivos-por-pasta.tsv" "$pr/contagens.tsv" 2>/dev/null; then aviso "saída do retrato com e-mail"; rc=1; else ok "saída só com contagens e ids"; fi
    passo "5 unificar-executor node --confirmar"
    ex node --confirmar || rc=1

    # ---- 7. PHP-FPM fora, ACCOUNT LOCK, sessões ----------------------------------
    passo "7 PHP-FPM parado, ACCOUNT LOCK no usuário do PHP, sessões do PHP e do Redis apagadas"
    if [[ -f $RUN/php-fpm.pid ]]; then kill "$(cat "$RUN/php-fpm.pid")" 2>/dev/null || true; sleep 1; rm -f "$RUN/php-fpm.pid"; fi
    if [[ ! -S $SOCK ]]; then ok "PHP-FPM do ensaio parado (sem o socket)"; else aviso "o socket do FPM continua"; rc=1; fi
    ex travar-php --confirmar || rc=1
    if mariadb -N -B -e "SHOW CREATE USER '$DB_USUARIO'@'localhost'" | grep -q 'ACCOUNT LOCK'; then ok "usuário do PHP com ACCOUNT LOCK"; else aviso "sem ACCOUNT LOCK"; rc=1; fi
    find "$EB/sessoes" -maxdepth 1 -type f -name 'sess_*' -delete 2>/dev/null || true
    local prefixo
    prefixo=$(valor_env "$ETC/webapp.env" REDIS_PREFIX)
    if [[ $prefixo =~ ^unificar-ensaio-[0-9a-f]{6}:$ ]]; then
        redis-cli --scan --pattern "${prefixo}sessao:*" 2>/dev/null | xargs -r -n 500 redis-cli DEL >/dev/null 2>&1 || true
    fi
    ok "sessões do PHP e do /app apagadas"

    # ---- 8. permissoes.sh sem PHP (V14) --------------------------------------
    passo "8 permissoes.sh sem PHP (o Node dono dos dados)"
    # Amostras: um arquivo em cada tipo de pasta (fictícios, sem dado de pessoa).
    install -d "$RAIZ/uploads/manutencao/os_photos" "$RAIZ/uploads/rh/rewards"
    head -c 512 /dev/urandom >"$RAIZ/uploads/manutencao/os_photos/ensaio-foto.jpg"
    head -c 512 /dev/urandom >"$RAIZ/uploads/rh/rewards/ensaio-brinde.jpg"
    head -c 512 /dev/urandom >"$RAIZ/uploads/rh/rewards/ensaio-brinde.pdf"
    install -d -o "$USUARIO_APP" -g "$USUARIO_APP" -m 0770 "$RAIZ/storage/uploads/rh/complaints/.espera"
    head -c 512 /dev/urandom >"$RAIZ/storage/uploads/rh/complaints/.espera/ensaio-anexo.bin"
    head -c 512 /dev/urandom >"$RAIZ/uploads/chat/attachments/ensaio-anexo-virada.bin"
    chown "$USUARIO_APP:$USUARIO_APP" "$RAIZ/uploads/manutencao/os_photos/ensaio-foto.jpg" "$RAIZ/uploads/rh/rewards"/ensaio-brinde.* \
        "$RAIZ/storage/uploads/rh/complaints/.espera/ensaio-anexo.bin" "$RAIZ/uploads/chat/attachments/ensaio-anexo-virada.bin"
    permissoes_sem_php() {
        UNIFICAR_ENV=/nao-existe BASE="$EB" RAIZ="$RAIZ" CONFIG_DIR="$CONFIG_DIR" SESSOES_DIR="$EB/sessoes" \
            BACKUPS_DIR="$EB/backups" USUARIO_APP="$USUARIO_APP" USUARIO_DEPLOY="$USUARIO_DEPLOY" \
            WEBAPP_PUBLICAR=1 PHP_PUBLICAR="$1" USUARIO_WEBAPP="$USUARIO_WEBAPP" GRUPO_DOCUMENTOS="$GRUPO_DOCUMENTOS" \
            bash "$VPS/permissoes.sh"
    }
    local esperado linha alvo e w=$USUARIO_WEBAPP a=$USUARIO_APP perm_saida
    if perm_saida=$(permissoes_sem_php 0 2>&1); then
        printf '%s\n' "$perm_saida" | tail -1 | sed 's/^/    /'
    else
        printf '%s\n' "$perm_saida" | tail -5 | sed 's/^/    /'; aviso "o permissoes.sh sem PHP saiu com erro"; rc=1
    fi
    for esperado in \
        "storage|$a:$w 710" "storage/logs|$a:$a 770" "storage/uploads|$w:$w 750" \
        "storage/uploads/rh/complaints|$w:$w 750" "storage/uploads/rh/complaints/.espera|$w:$w 750" \
        "storage/uploads/rh/complaints/.espera/ensaio-anexo.bin|$w:$w 640" "storage/uploads/manutencao/os_photos|$w:$w 750" \
        "uploads|$w:$w 755" "uploads/branding|$w:$w 755" "uploads/layouts|$w:$w 755" "uploads/chat/emojis|$w:$w 755" \
        "uploads/rh/rewards|$w:$w 755" "uploads/rh/rewards/ensaio-brinde.jpg|$w:$w 644" "uploads/manutencao/os_photos|$w:$w 755" \
        "uploads/chat/attachments|$w:$w 750" "uploads/chat/attachments/ensaio-anexo-virada.bin|$w:$w 640" "uploads/documentos|$w:$w 750"; do
        alvo=${esperado%%|*}; e=${esperado#*|}
        linha=$(stat -c '%U:%G %a' "$RAIZ/$alvo" 2>/dev/null || echo ausente)
        if [[ $linha == "$e" ]]; then ok "$alvo: $linha"; else aviso "$alvo: $linha (esperado $e)"; rc=1; fi
    done
    for alvo in uploads/chat/attachments uploads/documentos storage/uploads storage/uploads/rh; do
        if como_web ls "$RAIZ/$alvo" >/dev/null 2>&1; then aviso "www-data lista $alvo"; rc=1; else ok "www-data NÃO lista $alvo"; fi
    done
    # Link simbólico plantado no lugar de uma pasta pública: recusado.
    mv "$RAIZ/uploads/rh/photos" "$RAIZ/uploads/rh/photos.real"
    ln -s /etc "$RAIZ/uploads/rh/photos"
    if permissoes_sem_php 0 >/dev/null 2>&1; then aviso "o permissoes.sh sem PHP aceitou um link simbólico"; rc=1; else ok "link simbólico no lugar de uploads/rh/photos: recusado"; fi
    if [[ $(stat -c %U /etc) == root ]]; then ok "/etc continua do root"; else aviso "/etc mudou de dono"; rc=1; fi
    rm -f "$RAIZ/uploads/rh/photos"; mv "$RAIZ/uploads/rh/photos.real" "$RAIZ/uploads/rh/photos"
    # O modo PHP (o R2) devolve o dono ao usuário do PHP; e de volta ao sem PHP.
    if ! perm_saida=$(permissoes_sem_php 1 2>&1); then
        printf '%s\n' "$perm_saida" | tail -5 | sed 's/^/    /'; aviso "o permissoes.sh no modo PHP (R2) saiu com erro"; rc=1
    fi
    for alvo in storage/uploads/rh/complaints uploads/chat/attachments uploads/rh/rewards; do
        linha=$(stat -c '%U' "$RAIZ/$alvo")
        if [[ $linha == "$a" ]]; then ok "modo PHP (R2): $alvo de volta ao $a"; else aviso "modo PHP (R2): $alvo é de $linha"; rc=1; fi
    done
    if ! perm_saida=$(permissoes_sem_php 0 2>&1); then
        printf '%s\n' "$perm_saida" | tail -5 | sed 's/^/    /'; aviso "o permissoes.sh sem PHP (de volta) saiu com erro"; rc=1
    fi

    # ---- 10. Nginx, systemd e sudoers sem PHP; migrações do D; GRANT; a unit --
    passo "10a Nginx, units e sudoers no modo sem PHP (sem o socket do FPM)"
    echo 0 >"$MODO_ARQ"
    PHP_PUBLICAR_ENSAIO=0
    escrever_env_virada 0
    renderizar "$VPS/nginx/unificar-app.conf" "$ETC/nginx/unificar-app.conf" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 || true
    APP_NOVO_ENSAIO="include $ETC/nginx/unificar-app.conf;" renderizar_tudo >/dev/null
    if nginx -t -q -c "$ETC/nginx/nginx.conf"; then ok "nginx -t sem o PHP: ok"; else aviso "nginx -t reprovou o site sem PHP"; rc=1; fi
    nginx -s reload -c "$ETC/nginx/nginx.conf"; sleep 1
    if visudo -cqf "$ETC/sudoers.d/unificar-deploy" && ! grep -v '^#' "$ETC/sudoers.d/unificar-deploy" | grep -q 'fpm'; then
        ok "sudoers sem o PHP: visudo -c ok, sem o PHP-FPM"
    else
        aviso "sudoers sem o PHP inválido ou com o FPM"; rc=1
    fi
    renderizar_unit_webapp
    if SYSTEMD_UNIT_PATH="$ETC/systemd:" systemd-analyze verify "$ETC/systemd/unificar-webapp.service" 2>/dev/null; then ok "systemd-analyze verify da unit sem PHP"; else aviso "verify da unit sem PHP reclamou"; rc=1; fi
    printf '    gravação: %s; %s\n' "$(grep '^ReadWritePaths=' "$ETC/systemd/unificar-webapp.service" | tr '\n' ' ')" \
        "$(grep -c '^CPUWeight=' "$ETC/systemd/unificar-webapp.service") linha(s) CPUWeight"
    if [[ ! -e $ETC/systemd/timers.target.wants/unificar-cron.timer ]]; then ok "unificar-cron.timer desligado"; else aviso "unificar-cron.timer ligado"; rc=1; fi
    passo "10b migrações do D (status), schema-confere e GRANT do D"
    local opr=(env UNIFICAR_LIB="$VPS/lib/comum.sh" NODE_DIR="$NODE_DIR" WEBAPP_ATUAL="$WEBAPP_BASE/atual"
        WEBAPP_ENV="$ETC/webapp.env" USUARIO_CLI="$USUARIO_CLI" MIGRACOES_ENV="$ETC/migracoes.env" CONTAS_ENV="$ETC/contas.env")
    cod=0; saida=$("${opr[@]}" bash "$VPS/migrar.sh" --aplicar 2>&1) || cod=$?
    if [[ $cod -eq 0 ]]; then ok "unificar-migrar --aplicar: $(grep -c ': OK' <<<"$saida") aplicada(s) agora (as do D já vieram no webapp)"; else aviso "unificar-migrar: código $cod"; rc=1; fi
    cod=0; saida=$("${opr[@]}" bash "$VPS/schema-confere.sh" 2>&1) || cod=$?
    if [[ $cod -eq 0 ]]; then ok "schema-confere: código 0"; else aviso "schema-confere: código $cod"; rc=1; fi
    mariadb <<<"$(webapp_sql_privilegios "$VPS/mariadb/webapp-privilegios.txt" "$DB" "$DB_USUARIO_WEBAPP" 1 exigir)" || rc=1
    passo "10e a unit do Node no modo sem PHP"
    parar_node
    subir_node_na_caixa || rc=1

    # ---- 11–12. healthz e smoke --app --raiz --log-acesso -------------------
    passo "11-12 smoke-test sem PHP (--raiz --log-acesso)"
    m=$(UNIFICAR_ENV=$envv bash "$VPS/smoke-test.sh" --raiz "$RAIZ" --log-acesso "$LOG/unificar.access.log" \
        --app-porta "$WEBAPP_PORTA" --ip 127.0.0.1 -k --http-base nao "$URL" >"$LOG/smoke-sem-php.log" 2>&1; echo $?)
    printf '    %s\n' "$(tail -1 "$LOG/smoke-sem-php.log")"
    if [[ $m -eq 0 ]]; then
        ok "smoke-test no modo sem PHP: verde"
    else
        grep 'FALHA' "$LOG/smoke-sem-php.log" | sed 's/^/    /' | head -20
        aviso "smoke-test no modo sem PHP com falhas (acima)"; rc=1
    fi
    # As negações e os redirecionamentos pedidos no DS-04, direto.
    for linha in "/|302" "/uploads/manutencao/os_photos/ensaio-foto.jpg|403" "/uploads/rh/rewards/ensaio-brinde.jpg|200" \
                 "/uploads/rh/rewards/ensaio-brinde.pdf|403" "/core/bootstrap.php|403" "/scripts/migrate.php|403"; do
        cod=$("${c[@]}" "$URL${linha%%|*}" || true)
        if [[ $cod == "${linha#*|}" ]]; then ok "${linha%%|*} → $cod"; else aviso "${linha%%|*} → HTTP $cod (esperado ${linha#*|})"; rc=1; fi
    done
    local mem
    mem=$(ps -o rss= -g "$(ps -o sid= -p "$(cat "$RUN/webapp.pid")" | tr -d ' ')" 2>/dev/null | awk '{s+=$1} END {print int(s/1024)}')
    printf 'memoria-node-mb\t%s\n' "${mem:-0}" >>"$tempos"
    ok "memória do Node (e do Chromium, se aberto) depois do smoke: ${mem:-?} MB"

    # ---- 19 (a parte técnica). O canal com 413 e 502 provocados (V17) ---------
    # O passo 19 do T0 pela TI: o canal não deixa linha no access log nem no
    # error log nem quando o Nginx recusa o corpo (413) nem com o Node fora do
    # ar (502), nas telas, nos arquivos que elas carregam e na API sem rastro.
    # Os controles (uma rota comum) provam que os dois logs estão sendo lidos.
    passo "19 canal com 413 e 502 provocados (o Node fora): nada nos dois logs"
    local alog=$LOG/unificar.access.log elog=$LOG/unificar.error.log antes_a antes_e mc corpo_c novo_a novo_e u
    mc=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    antes_a=$(stat -c %s "$alog"); antes_e=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    local cc=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}')
    corpo_c=$RUN/corpo-canal.bin
    truncate -s 80M "$corpo_c"
    cod=$("${cc[@]}" -A "den-$mc" -H 'Content-Type: multipart/form-data; boundary=x' --data-binary "@$corpo_c" \
        "$URL/app/api/sem-rastro/rh/denuncias?marca=den-$mc" || true)
    printf '    413 na abertura da denúncia (80 MB): HTTP %s\n' "$cod"
    cod=$("${cc[@]}" -A "ctl-$mc" -H 'Content-Type: application/json' --data-binary "@$corpo_c" "$URL/app/api/rh/ferias?marca=ctl-$mc" || true)
    printf '    413 numa rota comum (controle): HTTP %s\n' "$cod"
    rm -f "$corpo_c"
    parar_node
    for u in /app/canal/denuncia /app/canal/acompanhar /app/rh/denuncias /app/rh/denuncias/1 /app/sw.js /app/marca.css /app/assets/ensaio.js; do
        cod=$("${cc[@]}" -A "den-$mc" "$URL$u?marca=den-$mc" || true)
        printf '    com o Node fora, %s: HTTP %s\n' "$u" "$cod"
    done
    cod=$("${cc[@]}" -A "den-$mc" -X POST -H "Origin: $URL" "$URL/app/api/sem-rastro/rh/denuncias/consulta?marca=den-$mc" || true)
    printf '    com o Node fora, POST /app/api/sem-rastro/rh/denuncias/consulta: HTTP %s\n' "$cod"
    cod=$("${cc[@]}" -A "ctl-$mc" "$URL/app/api/rh/ferias?marca=ctl-$mc" || true)
    printf '    com o Node fora, rota comum (controle): HTTP %s\n' "$cod"
    subir_node_na_caixa || rc=1
    sleep 1
    novo_a=$(tail -c +"$((antes_a + 1))" "$alog")
    novo_e=$(tail -c +"$((antes_e + 1))" "$elog" 2>/dev/null || true)
    if grep -q "ctl-$mc" <<<"$novo_a" && [[ $(grep -c "ctl-$mc" <<<"$novo_e") -ge 2 ]]; then
        ok "os controles (413 e 502 da rota comum) estão no access log e no error log (os logs certos estão sendo lidos)"
    else
        aviso "os controles não apareceram nos dois logs: o teste não prova nada"; rc=1
    fi
    if grep -q "den-$mc" <<<"$novo_a"$'\n'"$novo_e"; then
        aviso "o canal deixou linha num dos logs:"
        grep -h "den-$mc" <<<"$novo_a"$'\n'"$novo_e" | grep -oE '"[A-Z]+ [^" ]*|request: "[^"]*' | head -3 | sed 's/^/      /'
        rc=1
    else
        ok "o canal (413, as telas, os arquivos e a API sem rastro com o Node fora) não deixou linha no access log nem no error log"
    fi

    # ---- 19 (o canal antigo sem PHP, V29). O desvio do Nginx ------------------
    # O endereço antigo do canal, com protocolo e chave fictícios, volta com o
    # redirecionamento para a tela nova sem nenhum dos dois (302 até a limpeza
    # de D+1; 301 com ENDERECOS_ANTIGOS_PERMANENTE=1 e o Nginx regravado, como
    # o provisionar faz), 413 num corpo grande e o mesmo redirecionamento com o
    # Node fora (o Nginx responde sozinho); o 404 de uma rota nova do canal (a
    # API sem rastro) também. Nada disso deixa linha nos dois logs; o controle
    # (uma rota comum) prova que o access log está sendo lido.
    passo "19 canal antigo sem PHP: 302/301 sem protocolo nem chave, 413, Node fora e 404, nada nos dois logs"
    local mv cab_c="$RUN/cab-canal-antigo"
    mv=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    antes_a=$(stat -c %s "$alog"); antes_e=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    canal_antigo() {
        local esperado=$1 rotulo=$2 cod_c loc_c
        cod_c=$(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -A "den-$mv" -D "$cab_c" -o /dev/null \
            -w '%{http_code}' "$URL/index.php?m=rh&page=complaint_track&protocol=DEN-$mv&key=chave-$mv" || true)
        loc_c=$(grep -i '^location:' "$cab_c" | head -1 | cut -d: -f2- | tr -d ' \r')
        printf '    canal antigo (%s): HTTP %s, Location %s\n' "$rotulo" "$cod_c" "$loc_c"
        if [[ $cod_c == "$esperado" && $loc_c == */app/canal/acompanhar && $loc_c != *"$mv"* && $loc_c != *'?'* ]]; then
            ok "canal antigo ($rotulo): $esperado para /app/canal/acompanhar, sem protocolo, sem chave e sem query"
        else
            aviso "canal antigo ($rotulo): esperado $esperado para /app/canal/acompanhar sem a query"; rc=1
        fi
    }
    regravar_entrada() {
        # Só o trecho dos pontos de entrada, como o "provisionar --somente nginx" da limpeza.
        nginx_modo 0
        renderizar "$VPS/nginx/$NGINX_MODO_ENTRADA" "$ETC/nginx/unificar-entrada.conf" \
            NGINX_PHP="$ETC/nginx/unificar-php.conf" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 \
            CODIGO_ENDERECOS_ANTIGOS="$(codigo_enderecos_antigos "$(valor_env "$ETC/webapp.env" ENDERECOS_ANTIGOS_PERMANENTE)")" >/dev/null || true
        if nginx -t -q -c "$ETC/nginx/nginx.conf"; then ok "nginx -t com ENDERECOS_ANTIGOS_PERMANENTE=$1: ok"; else aviso "nginx -t reprovou (ENDERECOS_ANTIGOS_PERMANENTE=$1)"; rc=1; fi
        nginx -s reload -c "$ETC/nginx/nginx.conf"; sleep 1
    }
    canal_antigo 302 "ENDERECOS_ANTIGOS_PERMANENTE=0"
    corpo_c=$RUN/corpo-canal.bin
    truncate -s 80M "$corpo_c"
    cod=$("${cc[@]}" -A "den-$mv" --data-binary "@$corpo_c" "$URL/index.php?m=rh&page=complaints&action=store&marca=den-$mv" || true)
    rm -f "$corpo_c"
    printf '    413 no envio antigo da denúncia (80 MB): HTTP %s\n' "$cod"
    [[ $cod == 413 ]] || { aviso "esperado 413"; rc=1; }
    cod=$("${cc[@]}" -A "den-$mv" -X POST -H "Origin: $URL" "$URL/app/api/sem-rastro/rh/inexistente-$mv" || true)
    printf '    404 numa rota nova do canal (API sem rastro): HTTP %s\n' "$cod"
    [[ $cod == 404 ]] || { aviso "esperado 404"; rc=1; }
    parar_node
    canal_antigo 302 "Node fora: o Nginx responde sozinho"
    subir_node_na_caixa || rc=1
    # A limpeza de D+1 (virada.md §9): a variável em 1 e o Nginx regravado → 301; e de volta.
    if grep -q '^ENDERECOS_ANTIGOS_PERMANENTE=' "$ETC/webapp.env"; then
        sed -i 's/^ENDERECOS_ANTIGOS_PERMANENTE=.*/ENDERECOS_ANTIGOS_PERMANENTE=1/' "$ETC/webapp.env"
    else
        echo 'ENDERECOS_ANTIGOS_PERMANENTE=1' >>"$ETC/webapp.env"
    fi
    regravar_entrada 1
    canal_antigo 301 "ENDERECOS_ANTIGOS_PERMANENTE=1, depois da limpeza de D+1"
    sed -i 's/^ENDERECOS_ANTIGOS_PERMANENTE=.*/ENDERECOS_ANTIGOS_PERMANENTE=0/' "$ETC/webapp.env"
    regravar_entrada 0
    canal_antigo 302 "de volta a 0"
    cod=$("${cc[@]}" -A "ctl-$mv" "$URL/app/api/healthz?marca=ctl-$mv" || true)
    sleep 1
    novo_a=$(tail -c +"$((antes_a + 1))" "$alog")
    novo_e=$(tail -c +"$((antes_e + 1))" "$elog" 2>/dev/null || true)
    if grep -q "ctl-$mv" <<<"$novo_a"; then ok "o controle está no access log (o log certo está sendo lido)"; else aviso "o controle não apareceu no access log: o teste não prova nada"; rc=1; fi
    if grep -qE "den-$mv|DEN-$mv|chave-$mv|inexistente-$mv" <<<"$novo_a"$'\n'"$novo_e"; then
        aviso "o canal antigo deixou linha num dos logs:"
        grep -hE "den-$mv|DEN-$mv|chave-$mv|inexistente-$mv" <<<"$novo_a"$'\n'"$novo_e" | grep -oE '"[A-Z]+ [^" ]*|request: "[^"]*' | head -3 | sed 's/^/      /'
        rc=1
    else
        ok "o canal antigo (302, 301, 413, Node fora) e o 404 da API sem rastro não deixaram linha no access log nem no error log"
    fi
    rm -f "$cab_c"

    # ---- 15. rotinas à mão e timers (V22) ------------------------------------
    passo "15 rotinas à mão (unificar-virada rotinas --aplicar) e timers ligados"
    smtp_de_teste
    cod=0; saida=$(V rotinas --aplicar 2>&1) || cod=$?
    # Sem nenhuma linha "ok" (a rotina parou antes), o grep sai 1: com o pipefail
    # o ensaio morria calado aqui. Mostra o fim da saída e segue.
    printf '%s\n' "$saida" | { grep -E '^ +ok |AVISO' || true; } | sed 's/^ */    /'
    if [[ $cod -ne 0 ]]; then printf '%s\n' "$saida" | tail -5 | sed 's/^/    | /'; aviso "unificar-virada rotinas saiu com $cod"; rc=1; fi
    # O nome da unit (unificar-tarefa@<nome>, na dica do journalctl) não conta.
    if grep -qiE '@|example\.com|fictício' <<<"${saida//unificar-tarefa@/unificar-tarefa-}"; then aviso "o registro das rotinas tem nome ou e-mail"; rc=1; else ok "o registro das rotinas sem nome nem e-mail"; fi
    install -d -m 0755 "$ETC/systemd/timers.target.wants"
    local t
    for t in "$ETC"/systemd/unificar-tarefa@*.timer; do ln -sfn "$t" "$ETC/systemd/timers.target.wants/$(basename "$t")"; done
    cod=0; UNIFICAR_ENV=$envv UNIFICAR_LIB=$VPS/lib/comum.sh UNIFICAR_SYSTEMD_DIR=$ETC/systemd UNIFICAR_EXECUTOR=$EB/sbin/unificar-executor \
        USUARIO_WEBAPP=$USUARIO_WEBAPP bash "$VPS/smoke-test.sh" --tarefas >"$LOG/smoke-tarefas-virada.log" 2>&1 || cod=$?
    if [[ $cod -eq 0 ]]; then ok "smoke --tarefas no modo sem PHP: $(tail -1 "$LOG/smoke-tarefas-virada.log")"; else grep FALHA "$LOG/smoke-tarefas-virada.log" | sed 's/^/    /'; aviso "smoke --tarefas reprovou"; rc=1; fi

    # ---- 21. contagens e a manutenção desligada --------------------------------
    passo "21 contagens e página de manutenção desligada"
    testar_manutencao "modo sem PHP"
    V contagens --aplicar | sed 's/^/    /' || rc=1
    V manutencao desliga --aplicar || rc=1
    for _ in 1 2 3; do
        cod=$(curl -sk --noproxy '*' --interface 127.0.0.2 --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}' "$URL/" || true)
        [[ $cod == 302 ]] && break
        sleep 1
    done
    if [[ $cod == 302 ]]; then ok "manutenção desligada: / de fora → 302"; else aviso "/ de fora → HTTP $cod"; rc=1; fi
    fim_passo

    msg "Tempos do T0 no ensaio (ms; vão para o virada.md)"
    awk -F'\t' '{ printf "    %-100s %s\n", $1, $2 }' "$tempos"
    return $rc
}

# ---------------------------------------------------------------------------
# r2 — a contingência R2 inteira (webapp/docs/virada.md §8, V39;
# migracao-total.md §8.12 e §8.9 nível 1), depois do "virada" (o modo sem
# PHP): gera dado no app no "D" (denúncia com anexo e resposta, uma nota do
# Meu espaço, um anexo gravado pelo Node, o e-mail que o Node enviou), um
# navegador com o service worker do app e uma "correção" publicada depois do
# D; e roda os passos 1 a 11 do §8.12 na ordem, cronometrados. Confere: o PHP
# abre o que existia antes do D, cron.executor = php, nada do D sobra (tabela,
# coluna, linha, arquivo), a denúncia volta com o mesmo protocolo e a mesma
# chave e a comissão é avisada com a hora cheia, nada do canal nos dois logs,
# o endereço antigo aberto no D volta ao PHP, o navegador que usou o app cai
# no PHP e nenhum e-mail sai de novo. Deixa o ensaio no modo PHP (o "virada"
# pode rodar de novo).
r2() {
    local rc=0 tempos=$LOG/r2-tempos.tsv envv=$ETC/unificar-virada.env
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] || erro "rode '$0 virada' antes (o R2 parte do modo sem PHP)"
    [[ -f $envv ]] || erro "falta $envv (rode '$0 virada' antes)"
    if [[ ! -f $RUN/webapp.pid ]] || ! kill -0 "$(cat "$RUN/webapp.pid")" 2>/dev/null; then subir_node_na_caixa; fi
    local pr
    pr=$(find "$EB/backups/virada" -mindepth 2 -maxdepth 2 -name RETRATO.txt -printf '%h\n' 2>/dev/null | LC_ALL=C sort | tail -1)
    [[ -n $pr ]] || erro "não achei o retrato da virada em $EB/backups/virada (rode '$0 virada')"
    : >"$tempos"
    local nome_passo="" inicio_passo=0
    fim_passo() {
        [[ -n $nome_passo ]] || return 0
        printf '%s\t%s\n' "$nome_passo" "$(( ($(date +%s%N) - inicio_passo) / 1000000 ))" >>"$tempos"
        nome_passo=""
    }
    passo() { fim_passo; nome_passo=$1; inicio_passo=$(date +%s%N); msg "R2 — $1"; }
    V() {
        env UNIFICAR_ENV="$envv" UNIFICAR_LIB="$VPS/lib/comum.sh" NGINX_ACESSO_DIR="$ACESSO_DIR" \
            VIRADA_NGINX_CONF="$ETC/nginx/nginx.conf" VIRADA_BACKUP_BIN="$EB/sbin/unificar-backup" \
            UNIFICAR_EXECUTOR="$EB/sbin/unificar-executor" VIRADA_PHP_BIN="$PHP_BIN" VIRADA_UNITS_DIR="$ETC/systemd" \
            VIRADA_RODAR_TAREFA="$EB/sbin/ensaio-rodar-tarefa" VIRADA_REDIS_CONF="$ETC/outros/redis-unificar.conf" \
            bash "$VPS/virada.sh" "$@"
    }
    ex() { UNIFICAR_ENV=$envv UNIFICAR_LIB=$VPS/lib/comum.sh "$EB/sbin/unificar-executor" "$@" 2>&1 | { grep -v 'sem systemd' || true; } | sed 's/^/    | /'; return "${PIPESTATUS[0]}"; }
    CT() { env UNIFICAR_ENV="$envv" UNIFICAR_LIB="$VPS/lib/comum.sh" bash "$VPS/contingencia.sh" "$@"; }
    local ca=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1")
    local cod saida alog=$LOG/unificar.access.log elog=$LOG/unificar.error.log m
    m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')

    # ---- No D: dado gerado no app ---------------------------------------------
    msg "No D (modo sem PHP): dado gerado no app, o navegador com o service worker e uma correção publicada"
    local jar=$RUN/r2-cookies csrf
    rm -f "$jar"
    cod=$(printf '%s' 'Admin@12345' | jq -Rs '{login: "admin", senha: .}' | "${ca[@]}" -c "$jar" -o "$RUN/r2-resp.json" \
        -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "Origin: $URL" --data-binary @- "$URL/app/api/auth/login")
    csrf=$(jq -r '.csrf // empty' "$RUN/r2-resp.json" 2>/dev/null || true)
    [[ $cod == 200 && -n $csrf ]] || { aviso "login no app: HTTP $cod"; return 1; }
    # A denúncia (bilhete, abertura com anexo, resposta do denunciante): o
    # protocolo e a chave ficam só nestas variáveis (nunca na saída).
    local bilhete protocolo chave
    "${ca[@]}" -b "$jar" -o "$RUN/r2-resp.json" -X POST -H "Origin: $URL" -H "X-CSRF-Token: $csrf" "$URL/app/api/rh/denuncias/bilhete"
    bilhete=$(jq -r '.bilhete // empty' "$RUN/r2-resp.json" 2>/dev/null || true)
    printf '%%PDF-1.4\n%% ensaio do R2 (fictício)\n1 0 obj << >> endobj\ntrailer << >>\n%%%%EOF\n' >"$RUN/r2-anexo.pdf"
    cod=$("${ca[@]}" -o "$RUN/r2-resp.json" -w '%{http_code}' -X POST -H "Origin: $URL" -A "r2-den-$m" \
        -F "bilhete=$bilhete" -F categoria=fraude -F "assunto=Ensaio do R2 $m" -F consentimento=1 \
        -F "relato=Relato fictício do ensaio da contingência R2, sem dado de pessoa nenhuma." \
        -F "anexo=@$RUN/r2-anexo.pdf;type=application/pdf;filename=anexo.pdf" "$URL/app/api/sem-rastro/rh/denuncias" || true)
    protocolo=$(jq -r '.protocolo // empty' "$RUN/r2-resp.json" 2>/dev/null || true)
    chave=$(jq -r '.chave // empty' "$RUN/r2-resp.json" 2>/dev/null || true)
    rm -f "$RUN/r2-resp.json" "$RUN/r2-anexo.pdf"
    if [[ $cod == 201 && -n $protocolo && -n $chave ]]; then ok "denúncia aberta no app (201) com anexo"; else aviso "abertura da denúncia: HTTP $cod"; return 1; fi
    cod=$(jq -n --arg p "$protocolo" --arg k "$chave" '{protocolo: $p, chave: $k, mensagem: "Mais um detalhe fictício do ensaio."}' \
        | "${ca[@]}" -o /dev/null -w '%{http_code}' -X POST -H "Origin: $URL" -H 'Content-Type: application/json' -A "r2-den-$m" \
            --data-binary @- "$URL/app/api/sem-rastro/rh/denuncias/resposta" || true)
    if [[ $cod == 200 ]]; then ok "o denunciante respondeu pelo app"; else aviso "resposta do denunciante: HTTP $cod"; rc=1; fi
    # Um "documento" do D: uma nota do Meu espaço pela API, e um anexo gravado pelo Node.
    cod=$("${ca[@]}" -b "$jar" -o /dev/null -w '%{http_code}' -X POST -H "Origin: $URL" -H "X-CSRF-Token: $csrf" \
        -H 'Content-Type: application/json' --data "{\"titulo\":\"Nota do D $m\",\"conteudo\":\"<p>Fictícia.</p>\",\"cor\":\"\"}" "$URL/app/api/meu/notas" || true)
    if [[ $cod == 200 ]]; then ok "nota do Meu espaço gravada no D pela API"; else aviso "nota do Meu espaço: HTTP $cod"; rc=1; fi
    install -d "$RAIZ/uploads/chat/attachments"
    head -c 256 /dev/urandom >"$RAIZ/uploads/chat/attachments/r2-depois-do-d-$m.bin"
    chown "$USUARIO_WEBAPP:$USUARIO_WEBAPP" "$RAIZ/uploads/chat/attachments/r2-depois-do-d-$m.bin"
    # O e-mail que o Node enviou depois do D (pendente no retrato, V39).
    smtp_de_teste
    if [[ $(mariadb -N -B "$DB" -e "SELECT status FROM mail_queue WHERE to_email = 'r2-enviada@example.com' ORDER BY id DESC LIMIT 1") != sent ]]; then
        executar_tarefa_na_caixa fila-email >/dev/null 2>&1 || true
    fi
    if [[ $(mariadb -N -B "$DB" -e "SELECT status FROM mail_queue WHERE to_email = 'r2-enviada@example.com' ORDER BY id DESC LIMIT 1") == sent ]]; then
        ok "o Node enviou depois do D a mensagem que estava pendente no retrato"
    else
        aviso "a mensagem do retrato não saiu pelo Node"; rc=1
    fi
    # O endereço antigo aberto no D: 302 para o app, sem cache.
    "${ca[@]}" -o /dev/null -D "$RUN/r2-cab" "$URL/index.php?m=documentos" || true
    if grep -qi '^location: .*/app/' "$RUN/r2-cab" && ! grep -qiE '^(expires:|cache-control: .*max-age=[1-9])' "$RUN/r2-cab"; then
        ok "no D, /index.php?m=documentos → 302 para /app/ sem cache (nada guardado no navegador)"
    else
        aviso "no D, o endereço antigo não respondeu 302 sem cache"; rc=1
    fi
    # O navegador que usou o app: o service worker ativo e um favorito.
    local perfil=$RUN/r2-perfil
    rm -rf -- "$perfil"
    (cd "$REPO/webapp/apps/web" && node "$AQUI/r2-navegador.mjs" instalar "$URL" "$perfil") >"$LOG/r2-navegador.log" 2>&1 || true
    saida=$(tail -1 "$LOG/r2-navegador.log")
    printf '    navegador no D: %s\n' "$saida"
    [[ $saida == '{'* ]] || tail -8 "$LOG/r2-navegador.log" | sed 's/^/    | /'
    if [[ $saida == *'"controlada":true'* ]]; then ok "navegador com o service worker do app controlando /app/ e o favorito"; else aviso "o service worker do app não ficou ativo"; rc=1; fi
    # Uma correção publicada depois do D: o código servido muda (ensaiada aqui
    # na pasta do código; o passo 9 republica o commit da virada).
    local corrigido=$RAIZ/core/version.php
    [[ -f $corrigido ]] || corrigido=$RAIZ/index.php
    printf '\n// correção publicada depois do D (ensaio do R2)\n' >>"$corrigido"
    ok "correção publicada depois do D (o código servido mudou)"

    # ---- R2 -------------------------------------------------------------------
    passo "1 página de manutenção (modo sem PHP)"
    V manutencao liga --ip 127.0.0.1 --aplicar >/dev/null || rc=1
    passo "2 parar o Node (executor php, a unit) e as cópias de antes do D de volta"
    ex php --confirmar || rc=1
    parar_node
    install -o root -g root -m 0600 "$pr/config/unificar.env" "$envv"
    printf 'R2_ACRESCIMOS=1\n' >>"$envv"
    if [[ $(sed -n 's/^PHP_PUBLICAR=//p' "$envv" | tail -1) == 1 ]] && ! node_no_ar; then
        ok "Node parado; unificar.env do retrato de volta (PHP_PUBLICAR=1), com R2_ACRESCIMOS=1"
    else
        aviso "Node no ar ou unificar.env fora do modo PHP"; rc=1
    fi
    passo "3 unificar-contingencia guardar (dump de depois do D, a cópia do canal à parte, o que redigitar e a fila)"
    local n_antes
    n_antes=$(find "$pr" -type f | wc -l)
    CT guardar >/dev/null || rc=1
    if [[ $(find "$pr" -type f | wc -l) -eq $n_antes ]]; then ok "guardar sem --aplicar: nada gravado"; else aviso "guardar sem --aplicar gravou"; rc=1; fi
    saida=$(CT guardar --aplicar 2>&1) || { printf '%s\n' "$saida" | tail -3 | sed 's/^/    | /'; rc=1; }
    printf '%s\n' "$saida" | grep -E 'denúncia|redigitar|guardado' | sed 's/^ */    /'
    if [[ -z $(find "$pr/r2" -type f ! -perm 0600 -o -type f ! -user root -o -type d ! -perm 0700) && -s $pr/r2/depois-do-d.sql \
          && -s $pr/r2/canal/denuncias.sql && $(find "$pr/r2/canal/anexos" -type f | wc -l) -ge 1 ]]; then
        ok "arquivos 0600 (pastas 0700) do root; a cópia do canal (com o anexo) em r2/canal, separada do dump"
    else
        aviso "a guarda do R2 está incompleta ou com permissão errada"; rc=1
    fi
    if grep -qiE '@|example\.com' <<<"$saida" || grep -qF "$protocolo" <<<"$saida"; then aviso "a saída do guardar tem e-mail ou protocolo"; rc=1; else ok "saída do guardar só com contagens"; fi
    passo "4 o banco do retrato (restaurar --contingencia: DROP/CREATE e o dump extra) e o executor php de novo"
    cat >"$EB/sbin/ensaio-permissoes-php" <<PERM
#!/usr/bin/env bash
exec env UNIFICAR_ENV=/nao-existe BASE="$EB" RAIZ="$RAIZ" CONFIG_DIR="$CONFIG_DIR" SESSOES_DIR="$EB/sessoes" \\
    BACKUPS_DIR="$EB/backups" USUARIO_APP="$USUARIO_APP" USUARIO_DEPLOY="$USUARIO_DEPLOY" \\
    WEBAPP_PUBLICAR=1 PHP_PUBLICAR=1 USUARIO_WEBAPP="$USUARIO_WEBAPP" GRUPO_DOCUMENTOS="$GRUPO_DOCUMENTOS" \\
    bash "$VPS/permissoes.sh"
PERM
    chmod 0700 "$EB/sbin/ensaio-permissoes-php"
    local rr=(env UNIFICAR_ENV="$envv" UNIFICAR_LIB="$VPS/lib/comum.sh" WEBAPP_ENV="$ETC/webapp.env"
        RESTAURACOES_DIR="$EB/restauracao" UNIFICAR_HIGIENE="$VPS/restaurar-higiene.sql" UNIFICAR_PERMISSOES="$EB/sbin/ensaio-permissoes-php")
    cod=0; "${rr[@]}" bash "$VPS/restaurar.sh" --contingencia --confirmar "$DB" >"$RUN/r2-restaurar.log" 2>&1 || cod=$?
    sed 's/^/    | /' "$RUN/r2-restaurar.log" | grep -E 'ok|AVISO|RESTAURADO|ERRO' | tail -14
    [[ $cod -eq 0 ]] || { aviso "restaurar --contingencia saiu com $cod"; rc=1; }
    if grep -qiE '@example|Admin@12345' "$RUN/r2-restaurar.log" || grep -qF "$protocolo" "$RUN/r2-restaurar.log"; then aviso "a saída da restauração tem dado de pessoa"; rc=1; fi
    ex php --confirmar || rc=1
    local n_node col nota exe
    n_node=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM schema_migrations WHERE filename LIKE 'node/%'")
    col=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = '$DB' AND table_name = 'rh_schedules' AND column_name = 'vacation_id'")
    nota=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM meu_notas WHERE titulo = 'Nota do D $m'" 2>/dev/null || echo '?')
    exe=$(ler_executor "$DB" || echo '?')
    if [[ $n_node -eq 0 && $col -eq 0 && $nota == 0 && $exe == php ]]; then
        ok "nada do D sobrou no banco (nenhuma migração node/, sem rh_schedules.vacation_id, sem a nota do D); cron.executor = php"
    else
        aviso "no banco restaurado: $n_node migração(ões) node/, coluna do D $col, nota do D $nota, executor $exe"; rc=1
    fi
    if ! node_no_ar; then ok "o Node continua parado (a restauração não o religou)"; else aviso "o Node voltou"; rc=1; fi
    passo "5 os arquivos do retrato (rsync --delete) e o dono do PHP"
    if [[ ! -e $RAIZ/uploads/chat/attachments/r2-depois-do-d-$m.bin && $(stat -c %U "$RAIZ/storage/uploads/rh/complaints") == "$USUARIO_APP" ]]; then
        ok "o anexo gravado depois do D não sobrou; storage/uploads/rh/complaints de volta ao $USUARIO_APP"
    else
        aviso "sobrou arquivo de depois do D ou o dono não voltou ao PHP"; rc=1
    fi
    passo "6 unificar-contingencia fila (as enviadas pelo Node marcadas como enviadas)"
    CT fila 2>&1 | grep -E 'marcaria|AVISO' | sed 's/^ */    /' || true
    saida=$(CT fila --aplicar 2>&1) || rc=1
    printf '%s\n' "$saida" | grep -E 'fila:' | sed 's/^ */    /'
    local st_env st_esp
    st_env=$(mariadb -N -B "$DB" -e "SELECT status FROM mail_queue WHERE to_email = 'r2-enviada@example.com' ORDER BY id DESC LIMIT 1")
    st_esp=$(mariadb -N -B "$DB" -e "SELECT status FROM mail_queue WHERE to_email = 'r2-espera@example.com' ORDER BY id DESC LIMIT 1")
    if [[ $st_env == sent && $st_esp == pending ]]; then ok "a enviada pelo Node ficou 'sent'; a pendente de antes do D continua 'pending'"; else aviso "fila: enviada $st_env, pendente $st_esp"; rc=1; fi
    passo "7 unificar-contingencia canal (reinserção, anexo, aviso da comissão; a cópia destruída)"
    local antes_a antes_e
    antes_a=$(stat -c %s "$alog"); antes_e=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    CT canal 2>&1 | grep -E 'reinseriria' | sed 's/^ */    /' || true
    saida=$(CT canal --aplicar 2>&1) || { printf '%s\n' "$saida" | tail -3 | sed 's/^/    | /'; rc=1; }
    printf '%s\n' "$saida" | grep -E 'reinseridas|comissão|anexo|destruída' | sed 's/^ */    /'
    local volta aviso_hora anexo_tok anexo_ok=0
    volta=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM rh_complaints WHERE protocol = '$protocolo' AND key_hash = SHA2('$chave', 256)")
    aviso_hora=$(mariadb -N -B "$DB" -e "SELECT COUNT(*) FROM notifications WHERE title = 'Nova denúncia $protocolo' AND MINUTE(created_at) = 0 AND SECOND(created_at) = 0
        AND user_id IN (SELECT id FROM users WHERE is_admin = 1 AND active = 1)")
    anexo_tok=$(mariadb -N -B "$DB" -e "SELECT attachment_path FROM rh_complaints WHERE protocol = '$protocolo'")
    [[ -n $anexo_tok && -f $RAIZ/storage/uploads/rh/complaints/${anexo_tok##*/} && $(stat -c %U "$RAIZ/storage/uploads/rh/complaints/${anexo_tok##*/}") == "$USUARIO_APP" ]] && anexo_ok=1
    if [[ $volta -eq 1 && $aviso_hora -ge 1 && $anexo_ok -eq 1 && ! -e $pr/r2/canal ]]; then
        ok "a denúncia voltou com o mesmo protocolo e a mesma chave, o anexo na pasta (do $USUARIO_APP), a comissão avisada com a hora cheia; a cópia não existe mais"
    else
        aviso "canal: denúncia $volta, avisos com a hora cheia $aviso_hora, anexo $anexo_ok, cópia $([[ -e $pr/r2/canal ]] && echo existe || echo apagada)"; rc=1
    fi
    if grep -qF "$protocolo" <<<"$saida"; then aviso "a saída do canal tem o protocolo"; rc=1; fi
    passo "8 Nginx no modo PHP com os acréscimos do R2"
    echo 1 >"$MODO_ARQ"
    PHP_PUBLICAR_ENSAIO=1
    renderizar "$VPS/nginx/unificar-r2.conf" "$ETC/nginx/unificar-r2.conf" HSTS_SEGUNDOS=300 MANUTENCAO_DIR="$MANUTENCAO_DIR_ENSAIO" || true
    install -m 0644 "$VPS/nginx/sw-desregistrar.js" "$MANUTENCAO_DIR_ENSAIO/sw-desregistrar.js"
    APP_NOVO_ENSAIO="include $ETC/nginx/unificar-r2.conf;" renderizar_tudo >/dev/null
    if nginx -t -q -c "$ETC/nginx/nginx.conf"; then ok "nginx -t do modo PHP com os acréscimos do R2: ok"; else aviso "nginx -t reprovou o modo PHP do R2"; rc=1; fi
    nginx -s reload -c "$ETC/nginx/nginx.conf"; sleep 1
    passo "9 destravar o PHP, o PHP-FPM no ar e o código da virada republicado; o cron do PHP"
    ex destravar-php --confirmar || rc=1
    "$FPM_BIN" -y "$ETC/php-fpm.conf"
    for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -S $SOCK ]] && break; sleep 0.3; done
    if [[ -S $SOCK ]]; then ok "PHP-FPM no ar"; else aviso "o PHP-FPM não subiu"; rc=1; fi
    local fora_do_git=$RUN/fora-do-git.filtro
    git -c safe.directory="$REPO" -C "$REPO" ls-files --others --directory | sed 's#^#- /#' >"$fora_do_git"
    if ! cmp -s "$corrigido" "$REPO/${corrigido#"$RAIZ"/}"; then
        sincronizar_codigo "$REPO" "$RAIZ" --chown="$USUARIO_DEPLOY:$USUARIO_DEPLOY" --exclude-from="$fora_do_git" >/dev/null
    fi
    if cmp -s "$corrigido" "$REPO/${corrigido#"$RAIZ"/}"; then ok "o código servido é de novo o do commit da virada (a correção de depois do D saiu)"; else aviso "o código continua com a correção"; rc=1; fi
    # O cron do PHP (o timer religado): nenhuma mensagem que o Node já enviou
    # sai de novo; uma nova (o controle) sai.
    mariadb "$DB" -e "INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts)
        VALUES ('r2-controle@example.com', 'Ensaio do R2', '<p>Fictício.</p>', 'core', 'pending', 0)"
    : >"$RUN/smtp-recebidas"
    local cmd_cron
    cmd_cron=$(grep '^ExecStart=' "$ETC/systemd/unificar-cron.service" | cut -d= -f2-)
    # shellcheck disable=SC2086  # o ExecStart é dividido em palavras, como o systemd faz
    executar_na_caixa unificar-cron.service "$USUARIO_APP" -- $cmd_cron >"$RUN/r2-cron.log" 2>&1 || true
    local reenv contr
    reenv=$(grep -c 'r2-enviada@example.com' "$RUN/smtp-recebidas" || true)
    contr=$(grep -c 'r2-controle@example.com' "$RUN/smtp-recebidas" || true)
    if [[ $reenv -eq 0 && $contr -ge 1 ]]; then
        ok "o cron do PHP rodou: 0 reenvio da mensagem que o Node enviou no D (o controle saiu: $contr)"
    else
        aviso "cron do PHP: $reenv reenvio(s) da enviada pelo Node, $contr do controle"; rc=1
    fi
    mariadb "$DB" -e "DELETE FROM mail_queue WHERE to_email IN ('r2-controle@example.com', 'r2-espera@example.com', 'r2-enviada@example.com')"
    passo "10 as chaves do Node no Redis"
    local prefixo
    prefixo=$(valor_env "$ETC/webapp.env" REDIS_PREFIX)
    if [[ $prefixo =~ ^unificar-ensaio-[0-9a-f]{6}:$ ]]; then
        redis-cli --scan --pattern "${prefixo}*" 2>/dev/null | xargs -r -n 500 redis-cli DEL >/dev/null 2>&1 || true
        ok "chaves do prefixo do Node apagadas ($(redis-cli --scan --pattern "${prefixo}*" | wc -l) restante(s))"
    fi
    passo "11 smoke do modo PHP com os acréscimos do R2, conferir-telas e a manutenção desligada"
    local m2
    m2=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    antes_a=$(stat -c %s "$alog"); antes_e=$(stat -c %s "$elog" 2>/dev/null || echo 0)
    cod=0; SMOKE_ESTADO=$EB/smoke/ultimo.json UNIFICAR_ENV=/nao-existe bash "$VPS/smoke-test.sh" --ip 127.0.0.1 -k --http-base nao \
        --log-acesso "$alog" --r2 "$URL" >"$LOG/r2-smoke.log" 2>&1 || cod=$?
    printf '    %s\n' "$(tail -1 "$LOG/r2-smoke.log")"
    if [[ $cod -eq 0 ]]; then ok "smoke do modo PHP (--r2): verde"; else grep FALHA "$LOG/r2-smoke.log" | sed 's/^/    /' | head -12; aviso "smoke --r2 com falhas"; rc=1; fi
    cod=0; UNIFICAR_SENHA='Admin@12345' bash "$VPS/conferir-telas.sh" --ip 127.0.0.1 -k "$URL" >"$LOG/r2-telas.log" 2>&1 || cod=$?
    if [[ $cod -eq 0 ]]; then ok "conferir-telas do PHP: $(tail -1 "$LOG/r2-telas.log" | sed 's/\x1b\[[0-9;]*m//g')"; else tail -3 "$LOG/r2-telas.log" | sed 's/^/    | /'; aviso "conferir-telas do PHP falhou"; rc=1; fi
    V manutencao desliga --aplicar >/dev/null || rc=1
    fim_passo

    # ---- Depois do R2: o que a contingência promete ------------------------------
    msg "Depois do R2: a denúncia no PHP, o endereço antigo, o navegador e os logs"
    "${ca[@]}" -o "$RUN/r2-corpo" -A "r2-den-$m2" "$URL/index.php?m=rh&page=complaint_track&protocol=$protocolo&key=$chave" || true
    if grep -qF "$protocolo" "$RUN/r2-corpo" && ! grep -q 'não conferem' "$RUN/r2-corpo"; then
        ok "a denúncia aberta no app no D é acompanhada no PHP com o mesmo protocolo e a mesma chave"
    else
        aviso "o PHP não achou a denúncia pelo protocolo e pela chave"; rc=1
    fi
    rm -f "$RUN/r2-corpo"
    "${ca[@]}" -o /dev/null -D "$RUN/r2-cab" "$URL/index.php?m=documentos" || true
    if ! grep -qi '^location: .*/app/' "$RUN/r2-cab" && grep -qE '^HTTP/[0-9.]+ (200|302)' "$RUN/r2-cab"; then
        ok "o endereço antigo aberto no D (/index.php?m=documentos) volta ao PHP"
    else
        aviso "o endereço antigo ainda vai ao app"; rc=1
    fi
    rm -f "$RUN/r2-cab"
    (cd "$REPO/webapp/apps/web" && node "$AQUI/r2-navegador.mjs" conferir "$URL" "$perfil") >>"$LOG/r2-navegador.log" 2>&1 || true
    saida=$(tail -1 "$LOG/r2-navegador.log")
    printf '    navegador depois do R2: %s\n' "$saida"
    [[ $saida == '{'* ]] || tail -8 "$LOG/r2-navegador.log" | sed 's/^/    | /'
    if [[ $saida == *'"noPhp":true'* ]]; then ok "o navegador que usou o app (service worker e favorito) caiu no PHP"; else aviso "o navegador que usou o app não chegou ao PHP"; rc=1; fi
    rm -rf -- "$perfil" "$jar"
    sleep 1
    local novo
    novo=$(tail -c +"$((antes_a + 1))" "$alog")$'\n'$(tail -c +"$((antes_e + 1))" "$elog" 2>/dev/null || true)
    if grep -qE "r2-den-$m2|$protocolo|$chave" <<<"$novo"; then aviso "o canal apareceu no access log ou no error log do modo PHP"; rc=1; else ok "nada do canal no access log nem no error log (o acompanhamento no PHP, as rotas novas)"; fi
    unset protocolo chave
    rm -rf -- "$EB/restauracao"

    msg "Tempos do R2 no ensaio (ms; vão para o virada.md)"
    awk -F'\t' '{ printf "    %-100s %s\n", $1, $2 }' "$tempos"
    return $rc
}

# ---------------------------------------------------------------------------
# limpeza — a limpeza de D+1 (webapp/docs/virada.md §9, V40) depois do
# "virada" (o modo sem PHP): unificar-limpeza-virada com as pastas do sistema
# imitadas em $EB/sistema e o apt, o dpkg-query e o systemctl trocados por
# imitações que só anotam (o ensaio não tira o PHP da máquina). Recusa antes
# do fim do R2 e sem --config-guardada; sem --aplicar, nada muda; com
# --aplicar: nenhum pacote do PHP, nenhum .php servido, o usuário do PHP fora
# do MariaDB, o tradutor e o canal em 301 e o app de pé com o smoke verde.
limpeza_ensaio() {
    local rc=0 envv=$ETC/unificar-virada.env envl=$ETC/unificar-limpeza.env sis=$EB/sistema cod saida
    [[ $PHP_PUBLICAR_ENSAIO == 0 ]] || erro "rode '$0 virada' antes (a limpeza é do modo sem PHP)"
    if [[ ! -f $RUN/webapp.pid ]] || ! kill -0 "$(cat "$RUN/webapp.pid")" 2>/dev/null; then subir_node_na_caixa; fi
    msg "Limpeza de D+1 (unificar-limpeza-virada) no ensaio"
    rm -rf -- "$sis"
    install -d "$sis/etc/apt/sources.list.d" "$sis/etc/php/$PHP_VERSAO/fpm/pool.d" "$sis/run/php" \
        "$sis/var/lib/php/sessoes-unificar" "$sis/etc/systemd/system/timers.target.wants"
    : >"$sis/etc/apt/sources.list.d/ondrej-ubuntu-php-noble.sources"
    cp "$ETC/pool.d/unificar.conf" "$sis/etc/php/$PHP_VERSAO/fpm/pool.d/unificar.conf"
    : >"$sis/run/php/php$PHP_VERSAO-fpm-unificar.sock"
    : >"$sis/var/lib/php/sessoes-unificar/sess_ensaio"
    cp "$ETC/systemd/unificar-cron.service" "$ETC/systemd/unificar-cron.timer" "$sis/etc/systemd/system/"
    ln -sfn ../unificar-cron.timer "$sis/etc/systemd/system/timers.target.wants/unificar-cron.timer"
    : >"$RUN/limpeza-chamadas"
    cat >"$EB/sbin/ensaio-apt" <<IMIT
#!/usr/bin/env bash
echo "apt \$*" >>"$RUN/limpeza-chamadas"
IMIT
    cat >"$EB/sbin/ensaio-dpkg-query" <<IMIT
#!/usr/bin/env bash
printf 'ii  php$PHP_VERSAO-fpm\nii  php$PHP_VERSAO-cli\nii  php-common\nrc  php$PHP_VERSAO-antigo\n'
IMIT
    cat >"$EB/sbin/ensaio-systemctl" <<IMIT
#!/usr/bin/env bash
echo "systemctl \$*" >>"$RUN/limpeza-chamadas"
case "\$*" in
    "restart unificar-webapp") exec bash "$AQUI/ensaio-local.sh" reiniciar-node >/dev/null 2>&1 ;;
    is-active*) exit 3 ;;
esac
exit 0
IMIT
    cat >"$EB/sbin/ensaio-provisionar" <<IMIT
#!/usr/bin/env bash
[[ "\$*" == "--somente nginx" ]] || { echo "ensaio: só --somente nginx" >&2; exit 2; }
echo "provisionar \$*" >>"$RUN/limpeza-chamadas"
exec bash "$AQUI/ensaio-local.sh" nginx-sem-php
IMIT
    chmod 0755 "$EB/sbin/ensaio-apt" "$EB/sbin/ensaio-dpkg-query" "$EB/sbin/ensaio-systemctl" "$EB/sbin/ensaio-provisionar"
    L() {
        env UNIFICAR_ENV="$envl" UNIFICAR_LIB="$VPS/lib/comum.sh" LIMPEZA_RAIZ_SISTEMA="$sis" LIMPEZA_APT="$EB/sbin/ensaio-apt" \
            LIMPEZA_DPKG_QUERY="$EB/sbin/ensaio-dpkg-query" LIMPEZA_SYSTEMCTL="$EB/sbin/ensaio-systemctl" \
            LIMPEZA_PROVISIONAR="$EB/sbin/ensaio-provisionar" bash "$VPS/limpeza-virada.sh" "$@"
    }
    escrever_envl() { (umask 077; grep -v '^R2_PRAZO=' "$envv" >"$envl"; printf 'R2_PRAZO=%s\nR2_ACRESCIMOS=0\n' "$1" >>"$envl"); }
    escrever_envl "$(date -d '+1 day' '+%F %H:%M')"
    cod=0; L >/dev/null 2>&1 || cod=$?
    if [[ $cod -eq 3 ]]; then ok "antes do fim do R2 (R2_PRAZO amanhã): recusada (3)"; else aviso "antes do fim do R2: código $cod"; rc=1; fi
    escrever_envl "$(date -d '-1 hour' '+%F %H:%M')"
    local hash_antes hash_depois
    hash_antes=$(find "$RAIZ" "$sis" "$CONFIG_DIR" -xdev \( -path "$RAIZ/uploads" -o -path "$RAIZ/storage/uploads" \) -prune -o -printf '%p\n' 2>/dev/null | sort | sha256sum)
    cod=0; saida=$(L 2>&1) || cod=$?
    printf '%s\n' "$saida" | sed 's/^/    | /' | head -12
    hash_depois=$(find "$RAIZ" "$sis" "$CONFIG_DIR" -xdev \( -path "$RAIZ/uploads" -o -path "$RAIZ/storage/uploads" \) -prune -o -printf '%p\n' 2>/dev/null | sort | sha256sum)
    if [[ $cod -eq 0 && $hash_antes == "$hash_depois" && ! -s $RUN/limpeza-chamadas ]]; then ok "sem --aplicar: nada mudou (nenhum arquivo, nenhum apt)"; else aviso "sem --aplicar: código $cod ou algo mudou"; rc=1; fi
    cod=0; L --aplicar >/dev/null 2>&1 || cod=$?
    if [[ $cod -eq 3 && -f $CONFIG_DIR/config.php ]]; then ok "--aplicar sem --config-guardada: recusada (3), o config.php ficou"; else aviso "--aplicar sem --config-guardada: código $cod"; rc=1; fi
    local inicio=$SECONDS
    cod=0; saida=$(L --aplicar --config-guardada 2>&1) || cod=$?
    printf '%s\n' "$saida" | grep -E '^ +ok|LIMPEZA|AVISO|ERRO' | sed 's/^ */    /'
    printf 'limpeza --aplicar\t%s\n' "$(( (SECONDS - inicio) * 1000 ))" >"$LOG/limpeza-tempos.tsv"
    [[ $cod -eq 0 ]] || { aviso "limpeza --aplicar saiu com $cod"; rc=1; }
    local n_php restos usuario
    n_php=$(find "$RAIZ" -path "$RAIZ/uploads" -prune -o -path "$RAIZ/storage" -prune -o -type f -name '*.php' -print | wc -l)
    restos=$(find "$RAIZ" -mindepth 1 -maxdepth 1 ! -name uploads ! -name storage | wc -l)
    usuario=$(mariadb -N -B -e "SELECT COUNT(*) FROM mysql.user WHERE User = '$DB_USUARIO'")
    if grep -q "apt purge -y -q php$PHP_VERSAO-cli php$PHP_VERSAO-fpm php-common" "$RUN/limpeza-chamadas" \
        && [[ -z $(find "$sis" -type f -o -type l) ]]; then
        ok "apt purge dos 3 pacotes do PHP instalados (o rc ficou de fora), o PPA, o pool, o socket, as sessões e o unificar-cron.* fora"
    else
        aviso "pacotes ou arquivos do sistema do PHP sobraram"; rc=1
    fi
    if [[ $n_php -eq 0 && $restos -eq 0 && ! -e $RAIZ/storage/logs && -d $RAIZ/uploads && -d $RAIZ/storage/uploads && ! -e $CONFIG_DIR/config.php ]]; then
        ok "o código PHP saiu (nenhum .php; ficam uploads/ e storage/uploads; storage/logs e config.php fora)"
    else
        aviso "código PHP: $n_php .php, $restos entrada(s) além de uploads/ e storage/"; rc=1
    fi
    if [[ $usuario -eq 0 ]]; then ok "o usuário do PHP ($DB_USUARIO) não existe mais no MariaDB"; else aviso "o usuário do PHP continua no MariaDB"; rc=1; fi
    local ca=(curl -sk --noproxy '*' --resolve "$DOMINIO:$PORTA_HTTPS:127.0.0.1" -o /dev/null -w '%{http_code}')
    cod=$("${ca[@]}" "$URL/index.php?m=documentos" || true)
    if [[ $cod == 301 ]]; then ok "/index.php?m=documentos → 301 (o tradutor depois de D+1)"; else aviso "/index.php?m=documentos → HTTP $cod (esperado 301)"; rc=1; fi
    cod=$("${ca[@]}" "$URL/index.php?m=rh&page=complaint_track" || true)
    if [[ $cod == 301 ]]; then ok "o canal antigo → 301"; else aviso "o canal antigo → HTTP $cod (esperado 301)"; rc=1; fi
    local u
    for u in /core/bootstrap.php /cron.php /index.php/x.php /modules/rh/index.php; do
        cod=$("${ca[@]}" "$URL$u" || true)
        if [[ $cod =~ ^(403|404)$ ]]; then ok "$u → $cod (nenhum .php servido)"; else aviso "$u → HTTP $cod"; rc=1; fi
    done
    cod=0; UNIFICAR_ENV=$envl bash "$VPS/smoke-test.sh" --raiz "$RAIZ" --log-acesso "$LOG/unificar.access.log" --sem-php --enderecos-permanentes \
        --app-porta "$WEBAPP_PORTA" --ip 127.0.0.1 -k --http-base nao "$URL" >"$LOG/smoke-limpeza.log" 2>&1 || cod=$?
    printf '    %s\n' "$(tail -1 "$LOG/smoke-limpeza.log")"
    if [[ $cod -eq 0 ]]; then ok "o app de pé depois da limpeza: smoke sem PHP verde"; else grep FALHA "$LOG/smoke-limpeza.log" | sed 's/^/    /' | head -15; aviso "smoke depois da limpeza com falhas"; rc=1; fi
    rm -f -- "$envl"
    return $rc
}

# node_no_ar — o Node do ensaio está rodando (o pid anotado responde)?
node_no_ar() {
    local pid
    pid=$(cat "$RUN/webapp.pid" 2>/dev/null || true)
    [[ $pid =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null
}

# Os dois ganchos da limpeza no ensaio (a imitação do systemctl e a do
# provisionar --somente nginx).
reiniciar_node_ensaio() { parar_node; subir_node_na_caixa; }
nginx_sem_php_ensaio() {
    nginx_modo 0
    renderizar "$VPS/nginx/$NGINX_MODO_ENTRADA" "$ETC/nginx/unificar-entrada.conf" \
        NGINX_PHP="$ETC/nginx/unificar-php.conf" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 \
        CODIGO_ENDERECOS_ANTIGOS="$(codigo_enderecos_antigos "$(valor_env "$ETC/webapp.env" ENDERECOS_ANTIGOS_PERMANENTE)")" >/dev/null || true
    renderizar "$VPS/nginx/unificar-app.conf" "$ETC/nginx/unificar-app.conf" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS=300 >/dev/null || true
    APP_NOVO_ENSAIO="include $ETC/nginx/unificar-app.conf;" renderizar_tudo >/dev/null
    nginx -t -q -c "$ETC/nginx/nginx.conf" && nginx -s reload -c "$ETC/nginx/nginx.conf"
    sleep 1
}

limpar() {
    parar || true
    mariadb -e "DROP USER IF EXISTS '$DB_USUARIO'@'localhost'; DROP USER IF EXISTS '$DB_USUARIO_WEBAPP'@'localhost'; DROP USER IF EXISTS '$DB_USUARIO_MIGRACOES_ENS'@'localhost'; DROP USER IF EXISTS '$DB_USUARIO_CONTAS_ENS'@'localhost'; DROP DATABASE IF EXISTS \`unificar_vps_restauro_ensaio\`; DROP DATABASE IF EXISTS \`${DB}_inst\`" || true
    if id "$USUARIO_CLI" >/dev/null 2>&1 && ! pgrep -u "$USUARIO_CLI" >/dev/null; then userdel "$USUARIO_CLI" || true; fi
    # As chaves do Redis desta rodada (o prefixo aleatório do webapp.env:
    # sessões do e2e, bilhetes do canal, tetos): o Redis é o da máquina e
    # ficaria com elas. Só um prefixo no formato do ensaio é apagado.
    local prefixo n
    prefixo=$(valor_env "$ETC/webapp.env" REDIS_PREFIX)
    if [[ $prefixo =~ ^unificar-ensaio-[0-9a-f]{6}:$ ]]; then
        n=$(redis-cli --scan --pattern "${prefixo}*" 2>/dev/null | wc -l)
        redis-cli --scan --pattern "${prefixo}*" 2>/dev/null | xargs -r -n 500 redis-cli DEL >/dev/null 2>&1 || true
        ok "Redis: $n chave(s) do prefixo desta rodada apagada(s)"
    fi
    rm -rf -- "${EB:?}" "${EB:?}-restauro"
    ok "pasta $EB e usuário do banco removidos (o banco $DB fica: apague com DROP DATABASE se quiser)"
}

case ${1:-} in
    subir) shift; subir "$@" ;;
    validar) validar ;;
    testar) testar ;;
    cron) cron ;;
    backup) backup ;;
    publicar) publicar ;;
    webapp) webapp ;;
    webapp-testar) webapp_testar ;;
    tarefas) tarefas ;;
    administracao) administracao ;;
    parar) parar ;;
    limpar) limpar ;;
    tudo)
        shift
        rc=0
        subir "$@" || rc=1
        validar || rc=1
        testar || rc=1
        cron || rc=1
        backup || rc=1
        publicar || rc=1
        parar
        exit $rc ;;
    tudo-webapp)
        shift
        rc=0
        subir "$@" || rc=1
        validar || rc=1
        webapp || rc=1
        webapp_testar || rc=1
        tarefas || rc=1
        backup || rc=1
        administracao || rc=1
        parar
        exit $rc ;;
    instalado) instalado ;;
    virada) virada ;;
    r2) r2 ;;
    limpeza) limpeza_ensaio ;;
    reiniciar-node) reiniciar_node_ensaio ;;
    nginx-sem-php) nginx_sem_php_ensaio ;;
    tarefa-uma) shift; tarefa_uma "$@" ;;
    tudo-virada)
        # O T-7 e o T0 da virada no ensaio (V24): o Node instalado sem
        # publicar, as tarefas, a virada para o modo sem PHP, o e2e sem os
        # desvios de convivência (ENSAIO_E2E_ARGS escolhe a parte) e o backup
        # no modo sem PHP.
        shift
        rc=0
        rm -f "$MODO_ARQ"
        subir "$@" || rc=1
        validar || rc=1
        webapp || rc=1
        instalado || rc=1
        tarefas || rc=1
        virada || rc=1
        PHP_PUBLICAR_ENSAIO=0
        webapp_testar || rc=1
        backup || rc=1
        publicar sem-php || rc=1
        parar
        exit $rc ;;
    tudo-r2)
        # A contingência R2 e a limpeza de D+1 no ensaio (V39, V40): a
        # virada, o R2 inteiro, a virada de novo e a limpeza.
        shift
        rc=0
        rm -f "$MODO_ARQ"
        subir "$@" || rc=1
        webapp || rc=1
        instalado || rc=1
        tarefas || rc=1
        virada || rc=1
        PHP_PUBLICAR_ENSAIO=0
        r2 || rc=1
        PHP_PUBLICAR_ENSAIO=1
        virada || rc=1
        PHP_PUBLICAR_ENSAIO=0
        limpeza_ensaio || rc=1
        parar
        exit $rc ;;
    *) sed -n '11,59p' "$0" | sed 's/^#  \{0,1\}//'; exit 2 ;;
esac
