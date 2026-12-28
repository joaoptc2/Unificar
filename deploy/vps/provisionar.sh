#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — provisionamento do VPS (Ubuntu 24.04 LTS)
#
#  Uso (root, a partir de um clone do repositório):
#      sudo ./provisionar.sh                       # tudo, na ordem
#      sudo ./provisionar.sh --somente nginx,php   # só algumas etapas
#      sudo ./provisionar.sh --certificado         # tenta emitir o Let's Encrypt
#      sudo ./provisionar.sh --env /outro/arquivo.env
#      sudo ./provisionar.sh --instalar            # instalação NOVA, banco vazio (etapa instalar)
#
#  IDEMPOTENTE: rodar de novo não estraga nada. Cada etapa confere o estado
#  antes de mexer, os modelos só são regravados quando o conteúdo muda
#  (renderizar devolve "mudou/não mudou") e os serviços só recarregam quando
#  a configuração DELES mudou. É o mesmo script para a primeira subida e para
#  aplicar uma mudança de configuração depois (README, "Atualização").
#
#  SEM SEGREDO AQUI: senha do banco, chaves do object storage e o resto vêm
#  de /etc/unificar/unificar.env (root, 600; modelo em .env.example). Este
#  arquivo vai para o git; aquele, nunca.
#
#  Etapas: sistema swap usuarios firewall ssh fail2ban atualizacoes pastas
#          php mariadb banco instalar webapp privilegios nginx scripts sudoers
#          systemd restic certificado resumo
#  (privilegios só roda pedida por nome: é o passo pós-migração do dia D,
#  depois do "unificar-migrar --aplicar" das migrações do D —
#  webapp/docs/virada.md, V6)
#
#  O INSTALADOR (o install.php do PHP, nunca uma rota pública) é a etapa
#  instalar: só com --instalar, só num banco SEM tabelas — aplica o schema e
#  os módulos, marca as migrações e deixa a conta "admin" de exemplo sem
#  senha (o operador a assume com o unificar-contas). Banco de produção vem
#  da importação (README, "Migração do banco"), nunca daqui.
#
#  Conta e Administração (etapa 3 da migração total): a etapa webapp instala
#  também os comandos do operador (unificar-migrar, unificar-contas, cada um
#  com a sua conta do MariaDB e o seu arquivo de senha do root) e libera para
#  a API o servidor de e-mail das telas da Administração.
#
#  O app novo (etapa webapp, README "App novo (/app)") é OPCIONAL: com
#  WEBAPP_PUBLICAR=0 no .env (o padrão) nada do Node é instalado e o site do
#  Nginx sai igual ao de antes, com /app/ caindo no 404. Com ele, a etapa
#  webapp instala também as tarefas agendadas do Node (unificar-tarefa@,
#  README "Tarefas agendadas do app novo") — DESLIGADAS até o dia da virada
#  (TAREFAS_NODE=0): quem roda as rotinas continua sendo o cron.php.
#
#  A VIRADA (etapa 11, webapp/docs/virada.md V13–V22) tem dois modos a mais:
#   - WEBAPP_PUBLICAR=instalado ("instalado sem publicar", desde T-7): a
#     etapa webapp instala tudo do Node (Node, pnpm, Chromium, Redis, o
#     webapp.env, o usuário do banco com os GRANT sem as linhas do D, os
#     comandos do operador, a unit e as tarefas) e deixa a unit PARADA e
#     desativada, as tarefas desligadas e o site sem /app/ (404). O build do
#     commit da virada vem do "unificar-publicar" (que, neste modo, constrói
#     e ativa a versão sem reiniciar nada). WEBAPP_INSTALADO_LOCAL=1 liga a
#     unit só no 127.0.0.1 (o ensaio técnico nível 3), ainda sem /app/.
#   - PHP_PUBLICAR=0 (o modo "sem PHP", o T0 do dia D; só com
#     WEBAPP_PUBLICAR=1): o PHP-FPM parado e desativado (pacote, pool e
#     config.php ficam até a limpeza de D+1), o site sem PHP ("/" → /app/,
#     "/index.php" → o tradutor no Node), o permissoes.sh sem PHP (o Node é o
#     dono dos dados), a unit do Node gravando em uploads/ e storage/uploads,
#     o unificar-cron.timer desabilitado (recusa se cron.executor não for
#     "node"), o unificar-smoke.timer diário no lugar da sonda do PHP e o
#     sudoers e o publicar.conf sem o PHP. PHP_PUBLICAR=1 de novo é o modo de
#     hoje (o do R2 até a manhã de D+1): trocar nos dois sentidos é idempotente.
#   - R2_ACRESCIMOS=1 (só na contingência R2, até a manhã de D+1; só com
#     PHP_PUBLICAR=1 e o app não publicado): o site do modo PHP ganha os
#     acréscimos do R2 (nginx/unificar-r2.conf, virada.md V38): as rotas
#     novas do canal sem log para o canal do PHP, /app/ → 302 para "/" e
#     /app/sw.js com o service worker que se desregistra. Sem a chave (o
#     padrão), nada disso aparece.
# ============================================================================
set -euo pipefail

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$AQUI/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$AQUI/lib/webapp.sh"
# shellcheck source=SCRIPTDIR/webapp/versoes.conf
source "$AQUI/webapp/versoes.conf"

ENV_ARQ=/etc/unificar/unificar.env
SOMENTE=""
CERTIFICADO=0
INSTALAR=0
while [[ $# -gt 0 ]]; do
    case $1 in
        --env) ENV_ARQ=${2:?}; shift 2 ;;
        --somente) SOMENTE=${2:?}; shift 2 ;;
        --certificado) CERTIFICADO=1; shift ;;
        --instalar) INSTALAR=1; shift ;;
        -h|--help) sed -n '4,42p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || erro "rode como root (sudo ./provisionar.sh)."
carregar_env "$ENV_ARQ"

# ---- Valores (o .env manda; estes são os padrões documentados) ----------------
: "${DOMINIO:?DOMINIO vazio no $ENV_ARQ}"
: "${EMAIL_CERTBOT:?EMAIL_CERTBOT vazio no $ENV_ARQ}"
DOMINIOS_EXTRAS=${DOMINIOS_EXTRAS:-}
HSTS_SEGUNDOS=${HSTS_SEGUNDOS:-300}
SSH_PORTA=${SSH_PORTA:-22}
CHAVE_SSH_DEPLOY=${CHAVE_SSH_DEPLOY:-}
SSH_DESLIGAR_SENHA=${SSH_DESLIGAR_SENHA:-0}
IPS_CONFIAVEIS=${IPS_CONFIAVEIS:-}
USUARIO_DEPLOY=${USUARIO_DEPLOY:-deploy}
USUARIO_APP=${USUARIO_APP:-unificar}
USUARIO_WEB=www-data
BASE=${BASE:-/srv/unificar}
RAIZ=$BASE/portal
CONFIG_DIR=$BASE/portal-config
REPO=$BASE/repo
BACKUPS_DIR=$BASE/backups
REPO_URL=${REPO_URL:-}
RAMO=${RAMO:-main}
PHP_VERSAO=${PHP_VERSAO:-8.4}
PHP_BIN=/usr/bin/php$PHP_VERSAO
MARIADB_ORIGEM=${MARIADB_ORIGEM:-oficial}
MARIADB_SERIE=${MARIADB_SERIE:-11.8}
SWAP_TAMANHO=${SWAP_TAMANHO:-2G}
INNODB_BUFFER_POOL=${INNODB_BUFFER_POOL:-1G}
FPM_MAX_CHILDREN=${FPM_MAX_CHILDREN:-24}
DB_NOME=${DB_NOME:-portal_unificado}
DB_USUARIO=${DB_USUARIO:-unificar}
DB_SENHA=${DB_SENHA:-}
RESTIC_REPOSITORY=${RESTIC_REPOSITORY:-}
RESTIC_PASSWORD_FILE=${RESTIC_PASSWORD_FILE:-/etc/unificar/restic.senha}
SESSOES_DIR=/var/lib/php/sessoes-unificar
FPM_SOCKET=/run/php/php$PHP_VERSAO-fpm-unificar.sock
ACME_RAIZ=/var/www/acme
BACKUP_TRABALHO=/var/lib/unificar/backup-trabalho
RESTIC_CACHE=/var/cache/unificar-restic
TLS_PROPRIO=/etc/unificar/tls
CODINOME=noble
# App novo (etapa webapp): 0 (nada do Node), instalado (tudo do Node, sem
# publicar: unit parada, sem /app/; T-7 da virada) ou 1 (publicado em /app/).
WEBAPP_PUBLICAR=${WEBAPP_PUBLICAR:-0}
# Instalado sem publicar: 1 = a unit ligada, ouvindo só no 127.0.0.1 (o ensaio
# técnico nível 3 da virada), ainda sem /app/ no Nginx.
WEBAPP_INSTALADO_LOCAL=${WEBAPP_INSTALADO_LOCAL:-0}
# PHP no ar (1, o padrão até o dia D e no R2) ou o modo "sem PHP" da virada (0).
PHP_PUBLICAR=${PHP_PUBLICAR:-1}
# Os acréscimos do Nginx do modo PHP para a contingência R2 (0 = não).
R2_ACRESCIMOS=${R2_ACRESCIMOS:-0}
USUARIO_WEBAPP=${USUARIO_WEBAPP:-unificar-webapp}
WEBAPP_PORTA=${WEBAPP_PORTA:-3000}
DB_USUARIO_WEBAPP=${DB_USUARIO_WEBAPP:-unificar_webapp}
WEBAPP_MEMORIA_ALTA=${WEBAPP_MEMORIA_ALTA:-1G}
WEBAPP_MEMORIA_MAX=${WEBAPP_MEMORIA_MAX:-1536M}
# Grupo que divide uploads/documentos entre o PHP-FPM e o Node (permissoes.sh).
GRUPO_DOCUMENTOS=${GRUPO_DOCUMENTOS:-unificar-documentos}
WEBAPP_BASE=$BASE/webapp
WEBAPP_ATUAL=$WEBAPP_BASE/atual
WEBAPP_ENV=/etc/unificar/webapp.env
OPT_UNIFICAR=/opt/unificar
PW_BROWSERS=$OPT_UNIFICAR/pw-browsers
NODE_DIR=$OPT_UNIFICAR/node/atual
PNPM_CJS=$OPT_UNIFICAR/pnpm/atual/package/bin/pnpm.cjs
DOWNLOADS_CACHE=/var/cache/unificar-downloads
[[ $WEBAPP_PUBLICAR == 0 || $WEBAPP_PUBLICAR == 1 || $WEBAPP_PUBLICAR == instalado ]] \
    || erro "WEBAPP_PUBLICAR precisa ser 0, instalado ou 1 (está '$WEBAPP_PUBLICAR')"
[[ $WEBAPP_INSTALADO_LOCAL == 0 || $WEBAPP_INSTALADO_LOCAL == 1 ]] || erro "WEBAPP_INSTALADO_LOCAL precisa ser 0 ou 1 (está '$WEBAPP_INSTALADO_LOCAL')"
[[ $PHP_PUBLICAR == 0 || $PHP_PUBLICAR == 1 ]] || erro "PHP_PUBLICAR precisa ser 0 ou 1 (está '$PHP_PUBLICAR')"
[[ $R2_ACRESCIMOS == 0 || $R2_ACRESCIMOS == 1 ]] || erro "R2_ACRESCIMOS precisa ser 0 ou 1 (está '$R2_ACRESCIMOS')"
[[ $R2_ACRESCIMOS == 0 || ( $PHP_PUBLICAR == 1 && $WEBAPP_PUBLICAR != 1 ) ]] \
    || erro "R2_ACRESCIMOS=1 (a contingência R2) só com PHP_PUBLICAR=1 e WEBAPP_PUBLICAR 0 ou instalado: no R2 o app novo fica desligado (webapp/docs/virada.md V38)."
# Sem o PHP, o portal é o Node publicado: os dois desligados não atendem ninguém.
[[ $PHP_PUBLICAR == 1 || $WEBAPP_PUBLICAR == 1 ]] \
    || erro "PHP_PUBLICAR=0 (o modo sem PHP) só com WEBAPP_PUBLICAR=1: sem os dois, ninguém atende o portal (webapp/docs/virada.md V21)."
# webapp_instalado: o Node está nesta máquina (instalado sem publicar ou publicado).
WEBAPP_INSTALADO=0
[[ $WEBAPP_PUBLICAR != 0 ]] && WEBAPP_INSTALADO=1
# O modo das units e do permissoes.sh: "php" (hoje e no R2) ou "sem-php".
MODO_PHP=php
[[ $PHP_PUBLICAR == 0 ]] && MODO_PHP=sem-php
# Tarefas agendadas do Node (só com WEBAPP_PUBLICAR=1): 0 = units e timers
# instalados e DESLIGADOS (até o dia da virada, quem roda é o cron.php);
# 1 = timers ligados (depois do "unificar-executor node" e da primeira rodada
# à mão; plano §8.5). Mesmo ligados, os comandos só fazem algo com settings
# cron.executor = node.
TAREFAS_NODE=${TAREFAS_NODE:-0}
[[ $TAREFAS_NODE == 0 || $TAREFAS_NODE == 1 ]] || erro "TAREFAS_NODE precisa ser 0 ou 1 (está '$TAREFAS_NODE')"
# Tarefas do Node ligadas só com o app publicado (instalado sem publicar = as
# rotinas continuam com o cron.php; virada.md V13).
[[ $TAREFAS_NODE == 0 || $WEBAPP_PUBLICAR == 1 ]] \
    || erro "TAREFAS_NODE=1 só com WEBAPP_PUBLICAR=1 (está '$WEBAPP_PUBLICAR'): instalado sem publicar, quem roda as rotinas é o cron.php."
# O diretório da página de manutenção (unificar-virada manutencao; V23).
MANUTENCAO_DIR=/usr/local/share/unificar/manutencao
# Redes do SMTP liberadas para a fila-email no lugar de resolver o servidor
# na hora (vazio = resolver; "qualquer" = sem filtro de endereço).
TAREFAS_SMTP_REDE=${TAREFAS_SMTP_REDE:-}
# O comprovante do backup do dia (backup.sh grava; a limpeza do Node lê).
BACKUP_COMPROVANTE=${BACKUP_COMPROVANTE:-/var/lib/unificar/backup-comprovante/ultimo.json}
[[ $BACKUP_COMPROVANTE =~ ^/[A-Za-z0-9._/-]+\.json$ ]] || erro "BACKUP_COMPROVANTE inválido: $BACKUP_COMPROVANTE"
BACKUP_COMPROVANTE_DIR=$(dirname -- "$BACKUP_COMPROVANTE")
# Conta e Administração (etapa 3): o estado.json da tela de status do backup
# (ao lado do comprovante; backup.sh, --conferir e restaurar-ensaio.sh), o
# resultado do último "smoke-test --raiz" (o checkup lê), o usuário que roda
# os comandos do operador e as contas do MariaDB deles (fora do alcance do
# Node; a senha de cada uma só no arquivo do root).
BACKUP_ESTADO=${BACKUP_ESTADO:-$BACKUP_COMPROVANTE_DIR/estado.json}
[[ $BACKUP_ESTADO =~ ^/[A-Za-z0-9._/-]+\.json$ ]] || erro "BACKUP_ESTADO inválido: $BACKUP_ESTADO"
SMOKE_ESTADO=${SMOKE_ESTADO:-/var/lib/unificar/smoke/ultimo.json}
[[ $SMOKE_ESTADO =~ ^/[A-Za-z0-9._/-]+\.json$ ]] || erro "SMOKE_ESTADO inválido: $SMOKE_ESTADO"
USUARIO_CLI=${USUARIO_CLI:-unificar-cli}
DB_USUARIO_MIGRACOES=${DB_USUARIO_MIGRACOES:-unificar_migracoes}
DB_USUARIO_CONTAS=${DB_USUARIO_CONTAS:-unificar_contas}
MIGRACOES_ENV=/etc/unificar/migracoes.env
CONTAS_ENV=/etc/unificar/contas.env

AVISOS=()
lembrar() { AVISOS+=("$*"); aviso "$*"; }

quer() {
    [[ -z $SOMENTE ]] && return 0
    [[ ",$SOMENTE," == *",$1,"* ]]
}

APT_ATUALIZADO=0
apt_atualizar() {
    DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 update -qq
    APT_ATUALIZADO=1
}
apt_instalar() {
    [[ $APT_ATUALIZADO -eq 1 ]] || apt_atualizar
    local faltam=() p
    for p in "$@"; do
        dpkg-query -W -f='${Status}' "$p" 2>/dev/null | grep -q 'install ok installed' || faltam+=("$p")
    done
    [[ ${#faltam[@]} -eq 0 ]] && return 0
    msg "apt: instalando ${faltam[*]}"
    DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 install -y -q \
        -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "${faltam[@]}"
}

# ============================================================================
etapa_sistema() {
    msg "Sistema"
    # shellcheck disable=SC1091
    . /etc/os-release
    [[ ${ID:-} == ubuntu && ${VERSION_ID:-} == 24.04 ]] \
        || erro "este script é para Ubuntu 24.04 LTS (achei ${PRETTY_NAME:-desconhecido})."
    CODINOME=${VERSION_CODENAME:-noble}
    timedatectl set-timezone America/Sao_Paulo 2>/dev/null || ln -sf /usr/share/zoneinfo/America/Sao_Paulo /etc/localtime
    apt_instalar ca-certificates curl gnupg software-properties-common rsync git acl unzip jq openssl logrotate
    ok "Ubuntu $VERSION_ID, fuso America/Sao_Paulo"
}

etapa_swap() {
    msg "Swap de $SWAP_TAMANHO"
    # Swap é colchão, não memória: evita que o OOM killer derrube o MariaDB
    # num pico (um backup pela tela + muitas abas abertas). swappiness baixo
    # para o kernel só usar quando precisar mesmo.
    if swapon --show=NAME --noheadings | grep -q .; then
        ok "já existe swap ativa: $(swapon --show=NAME,SIZE --noheadings | tr '\n' ' ')"
    else
        [[ -f /swapfile ]] || fallocate -l "$SWAP_TAMANHO" /swapfile
        chmod 600 /swapfile
        mkswap /swapfile >/dev/null
        swapon /swapfile
        grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
        ok "swap /swapfile ativa"
    fi
    printf 'vm.swappiness = 10\n' >/etc/sysctl.d/90-unificar.conf
    sysctl -q -p /etc/sysctl.d/90-unificar.conf
}

etapa_usuarios() {
    msg "Usuários: $USUARIO_DEPLOY (publica) e $USUARIO_APP (executa)"
    # Dois usuários de propósito. O do site (PHP-FPM e cron) não é dono do
    # código, não tem shell e só grava em storage/ e uploads/: um upload
    # malicioso que executasse não conseguiria reescrever o sistema. O de
    # deploy é dono do código e entra por chave SSH; não é root.
    if ! id "$USUARIO_APP" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_APP"
    fi
    if ! id "$USUARIO_DEPLOY" >/dev/null 2>&1; then
        useradd --create-home --shell /bin/bash "$USUARIO_DEPLOY"
    fi
    # systemd-journal: ler o log do cron e do backup sem sudo.
    usermod -aG systemd-journal "$USUARIO_DEPLOY"
    if [[ -n $CHAVE_SSH_DEPLOY ]]; then
        local home ssh
        home=$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)
        ssh=$home/.ssh
        install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0700 "$ssh"
        touch "$ssh/authorized_keys"
        grep -qxF "$CHAVE_SSH_DEPLOY" "$ssh/authorized_keys" || printf '%s\n' "$CHAVE_SSH_DEPLOY" >>"$ssh/authorized_keys"
        chown "$USUARIO_DEPLOY:$USUARIO_DEPLOY" "$ssh/authorized_keys"
        chmod 0600 "$ssh/authorized_keys"
        ok "chave SSH do deploy instalada"
    else
        lembrar "CHAVE_SSH_DEPLOY vazia: o usuário $USUARIO_DEPLOY ainda não tem como entrar por chave."
    fi
}

etapa_firewall() {
    msg "Firewall (ufw): SSH $SSH_PORTA, 80 e 443"
    apt_instalar ufw
    ufw default deny incoming >/dev/null
    # A saída fica aberta na máquina; quem a fecha é cada unit (IPAddressDeny=
    # do systemd) e, para a caixa de e-mail pessoal do Meu espaço, a regra
    # nftables por usuário (nftables/unificar-saida-webapp.nft; README §20).
    ufw default allow outgoing >/dev/null
    # "limit": mais de 6 conexões em 30 s do mesmo IP no SSH são recusadas.
    ufw limit "$SSH_PORTA/tcp" comment 'ssh' >/dev/null
    ufw allow 80/tcp comment 'http (ACME + redirecionamento)' >/dev/null
    ufw allow 443/tcp comment 'https' >/dev/null
    ufw --force enable >/dev/null
    ok "$(ufw status | head -1)"
}

etapa_ssh() {
    msg "SSH"
    local senha=yes
    if [[ $SSH_DESLIGAR_SENHA == 1 ]]; then
        local ak
        ak="$(getent passwd "$USUARIO_DEPLOY" | cut -d: -f6)/.ssh/authorized_keys"
        if [[ -s $ak ]]; then
            senha=no
        else
            lembrar "SSH_DESLIGAR_SENHA=1, mas $USUARIO_DEPLOY não tem chave: login por senha CONTINUA ligado (senão ninguém entraria)."
        fi
    fi
    local tmp
    tmp=$(mktemp)
    cat >"$tmp" <<SSH
# PLATAFORMA UNIFICADA — gerado pelo provisionar.sh (não edite aqui)
PermitRootLogin prohibit-password
PasswordAuthentication $senha
KbdInteractiveAuthentication no
X11Forwarding no
MaxAuthTries 4
LoginGraceTime 30
SSH
    [[ $SSH_PORTA == 22 ]] || printf 'Port %s\n' "$SSH_PORTA" >>"$tmp"
    # "10-": o sshd fica com o PRIMEIRO valor que lê, e os arquivos de
    # sshd_config.d entram em ordem alfabética. A imagem de nuvem do Ubuntu
    # traz 50-cloud-init.conf com "PasswordAuthentication yes": um
    # 50-unificar.conf viria depois dele e seria ignorado em silêncio.
    if ! cmp -s "$tmp" /etc/ssh/sshd_config.d/10-unificar.conf 2>/dev/null; then
        install -m 0644 "$tmp" /etc/ssh/sshd_config.d/10-unificar.conf
        sshd -t || erro "configuração do SSH inválida; nada foi recarregado."
        # No 24.04 o SSH sobe por socket: a porta vem do ssh.socket, que um
        # gerador do systemd refaz a partir do sshd_config no daemon-reload.
        # Opções como PasswordAuthentication: reload do ssh.service, se ele
        # estiver de pé (se não estiver, a próxima conexão já o sobe com o
        # arquivo novo). Nunca "start" direto: brigaria pela porta com o socket.
        systemctl daemon-reload
        systemctl restart ssh.socket 2>/dev/null || true
        if systemctl is-active --quiet ssh; then systemctl reload ssh; fi
        ok "SSH reconfigurado (senha: $senha, porta $SSH_PORTA) — TESTE uma nova sessão antes de fechar esta"
    else
        ok "SSH já configurado (senha: $senha, porta $SSH_PORTA)"
    fi
    rm -f "$tmp"
}

etapa_fail2ban() {
    msg "fail2ban (só SSH — ver o porquê no modelo)"
    apt_instalar fail2ban
    if renderizar "$AQUI/fail2ban/unificar.local" /etc/fail2ban/jail.d/unificar.local \
        IPS_CONFIAVEIS="$IPS_CONFIAVEIS" SSH_PORTA="$SSH_PORTA"; then
        systemctl enable --now fail2ban >/dev/null 2>&1
        systemctl restart fail2ban
    fi
    systemctl enable --now fail2ban >/dev/null 2>&1
    ok "fail2ban ativo"
}

etapa_atualizacoes() {
    msg "Atualizações automáticas e relógio"
    apt_instalar unattended-upgrades chrony
    renderizar "$AQUI/apt/52unificar-unattended-upgrades" /etc/apt/apt.conf.d/52unificar-unattended-upgrades || true
    cat >/etc/apt/apt.conf.d/20auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT
    # Relógio certo não é detalhe: TOTP do 2FA, validade do certificado,
    # horário das rotinas e dos registros de auditoria dependem dele.
    systemctl enable --now chrony >/dev/null 2>&1
    ok "unattended-upgrades (Ubuntu + PPA do PHP) e chrony"
}

etapa_php() {
    # Modo sem PHP (V21): o PHP-FPM parado e desativado; pacote, pool,
    # config.php e as sessões ficam (desligado, não removido) até a limpeza
    # de D+1 — o R2 só religa (PHP_PUBLICAR=1 e esta etapa de novo).
    if [[ $PHP_PUBLICAR == 0 ]]; then
        msg "PHP $PHP_VERSAO: DESLIGADO (PHP_PUBLICAR=0, o modo sem PHP da virada)"
        if systemctl is-enabled --quiet "php$PHP_VERSAO-fpm" 2>/dev/null \
            || systemctl is-active --quiet "php$PHP_VERSAO-fpm" 2>/dev/null; then
            systemctl disable --now "php$PHP_VERSAO-fpm" >/dev/null 2>&1 || true
            lembrar "PHP-FPM PARADO e desativado (PHP_PUBLICAR=0). Pacote, pool e config.php ficam até a limpeza de D+1 (o R2 religa com PHP_PUBLICAR=1)."
        else
            ok "PHP-FPM parado e desativado (pacote, pool e config.php ficam até a limpeza)"
        fi
        return 0
    fi
    msg "PHP $PHP_VERSAO (PPA ondrej/php) e pool do portal"
    if ! grep -rqs 'ondrej/php' /etc/apt/sources.list.d/; then
        apt_instalar software-properties-common
        add-apt-repository -y ppa:ondrej/php >/dev/null
        apt_atualizar
    fi
    # Extensões que o código usa (conferido no fonte e no Core\HealthCheck):
    # obrigatórias pdo_mysql, mbstring, json, openssl, zlib; e gd (QR code,
    # imagens), zip (exportações), curl (Moodle, sonda de exposição), intl
    # (datas), xml/dom (Core\HtmlSanitizer), fileinfo (finfo nos uploads),
    # sodium e opcache. json, openssl, zlib, fileinfo, sodium, ctype e iconv
    # vêm no php-common.
    local v=$PHP_VERSAO
    apt_instalar "php$v-fpm" "php$v-cli" "php$v-mysql" "php$v-mbstring" "php$v-curl" "php$v-gd" \
        "php$v-zip" "php$v-intl" "php$v-xml" "php$v-opcache"
    local m faltam=() mods
    mods=$("$PHP_BIN" -m)
    for m in curl dom fileinfo gd intl json mbstring openssl pdo_mysql sodium zip zlib 'Zend OPcache'; do
        grep -qix "$m" <<<"$mods" || faltam+=("$m")
    done
    [[ ${#faltam[@]} -eq 0 ]] || erro "extensões do PHP faltando: ${faltam[*]}"
    ok "extensões conferidas"

    install -d -o "$USUARIO_APP" -g "$USUARIO_APP" -m 0700 "$SESSOES_DIR"
    local mudou=0
    renderizar "$AQUI/php/90-unificar.ini" "/etc/php/$v/fpm/conf.d/90-unificar.ini" && mudou=1
    renderizar "$AQUI/php-fpm/unificar.conf" "/etc/php/$v/fpm/pool.d/unificar.conf" \
        POOL=unificar USUARIO_APP="$USUARIO_APP" USUARIO_WEB="$USUARIO_WEB" FPM_SOCKET="$FPM_SOCKET" \
        PHP_VERSAO="$v" FPM_MAX_CHILDREN="$FPM_MAX_CHILDREN" FPM_LOG_DIR=/var/log \
        FPM_ENV="; (nenhuma variável: o config.php é achado na pasta irmã $CONFIG_DIR)" \
        SESSOES_DIR="$SESSOES_DIR" RAIZ="$RAIZ" && mudou=1
    # O pool "www" do pacote não serve para nada aqui e ocupa processos.
    if [[ -f /etc/php/$v/fpm/pool.d/www.conf ]]; then
        mv "/etc/php/$v/fpm/pool.d/www.conf" "/etc/php/$v/fpm/pool.d/www.conf.desligado"
        mudou=1
    fi
    cat >/etc/logrotate.d/unificar-php <<ROT
/var/log/php$v-fpm-unificar-lento.log {
    weekly
    rotate 8
    missingok
    notifempty
    compress
    delaycompress
    postrotate
        /usr/lib/php/php$v-fpm-reopenlogs >/dev/null 2>&1 || true
    endscript
}
ROT
    "php-fpm$v" -t 2>&1 | tail -1
    systemctl enable "php$v-fpm" >/dev/null 2>&1
    # De volta do modo sem PHP (o R2): o FPM estava parado — liga mesmo sem
    # mudança de configuração.
    if [[ $mudou -eq 1 ]] || ! systemctl is-active --quiet "php$v-fpm"; then
        systemctl restart "php$v-fpm"
        ok "PHP-FPM (re)iniciado"
    else
        ok "PHP-FPM sem mudança"
    fi
}

etapa_mariadb() {
    msg "MariaDB ($MARIADB_ORIGEM)"
    local instalado=""
    instalado=$(dpkg-query -W -f='${Version}' mariadb-server 2>/dev/null || true)
    if [[ $MARIADB_ORIGEM == oficial ]]; then
        if [[ -n $instalado && $instalado != *"$MARIADB_SERIE"* && ! -f /etc/apt/sources.list.d/mariadb.sources ]]; then
            # Trocar a série de um servidor de banco com dados é migração, não
            # provisionamento: tem backup antes, janela combinada e mariadb-upgrade.
            lembrar "MariaDB $instalado já instalado de outra origem: NÃO troquei para $MARIADB_SERIE. Ver README, 'MariaDB: 11.8 ou 10.11'."
        else
            install -d -m 0755 /etc/apt/keyrings
            # A mesma chave e o mesmo endereço que o mariadb_repo_setup oficial usa.
            if [[ ! -s /etc/apt/keyrings/mariadb-keyring.gpg ]]; then
                curl -fsSL https://supplychain.mariadb.com/mariadb-keyring-2019.gpg -o /etc/apt/keyrings/mariadb-keyring.gpg
            fi
            local fonte
            fonte=$(cat <<SRC
# PLATAFORMA UNIFICADA — repositório oficial da MariaDB ($MARIADB_SERIE LTS)
X-Repolib-Name: MariaDB $MARIADB_SERIE
Types: deb
URIs: https://dlm.mariadb.com/repo/mariadb-server/$MARIADB_SERIE/repo/ubuntu
Suites: $CODINOME
Components: main
Signed-By: /etc/apt/keyrings/mariadb-keyring.gpg
SRC
)
            if [[ "$(cat /etc/apt/sources.list.d/mariadb.sources 2>/dev/null)" != "$fonte" ]]; then
                printf '%s\n' "$fonte" >/etc/apt/sources.list.d/mariadb.sources
                apt_atualizar
            fi
        fi
    fi
    apt_instalar mariadb-server mariadb-client mariadb-backup
    if renderizar "$AQUI/mariadb/50-unificar.cnf" /etc/mysql/mariadb.conf.d/50-unificar.cnf \
        INNODB_BUFFER_POOL="$INNODB_BUFFER_POOL"; then
        systemctl restart mariadb
    fi
    systemctl enable --now mariadb >/dev/null 2>&1
    # O que o mariadb-secure-installation faria, sem perguntas.
    mariadb <<'SQL'
DELETE FROM mysql.global_priv WHERE User = '';
DROP DATABASE IF EXISTS test;
FLUSH PRIVILEGES;
SQL
    ok "$(mariadb -N -B -e 'SELECT VERSION()') — colação padrão $(mariadb -N -B -e 'SELECT @@collation_server')"
}

etapa_banco() {
    msg "Banco $DB_NOME e usuário $DB_USUARIO@localhost"
    [[ -n $DB_SENHA ]] || erro "DB_SENHA vazio no $ENV_ARQ (gere com: openssl rand -base64 32)"
    [[ $DB_NOME =~ ^[A-Za-z0-9_]{1,64}$ && $DB_USUARIO =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "DB_NOME/DB_USUARIO inválidos"
    # A senha vai pela entrada padrão do cliente, não pela linha de comando
    # (que qualquer usuário da máquina veria no ps).
    mariadb <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NOME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USUARIO'@'localhost' IDENTIFIED BY '$(escapar_sql "$DB_SENHA")';
ALTER USER '$DB_USUARIO'@'localhost' IDENTIFIED BY '$(escapar_sql "$DB_SENHA")';
GRANT ALL PRIVILEGES ON \`$DB_NOME\`.* TO '$DB_USUARIO'@'localhost';
SQL
    local n
    n=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NOME'")
    ok "banco pronto ($n tabelas). A senha é a mesma de db.pass no config.php."
    [[ $n -gt 0 ]] || lembrar "o banco está vazio: importe o dump da hospedagem (README, 'Migração do banco')."
}

# ---- Instalação nova (só com --instalar) ------------------------------------------

etapa_instalar() {
    [[ $INSTALAR -eq 1 ]] || return 0
    msg "Instalação nova (o install.php do PHP como etapa do provisionamento)"
    [[ -d $REPO/sql ]] || erro "$REPO não tem sql/: clone o repositório antes (README, 'Primeiro deploy')."
    instalar_banco_novo "$REPO" "$DB_NOME"
    lembrar "instalação nova: assuma a conta 'admin' (sem senha até aqui) depois do primeiro 'unificar-publicar': sudo unificar-contas senha admin; sudo unificar-contas dados admin --nome='...' --email='...'; confira com sudo unificar-migrar --status (todas [x])."
}

# ---- App novo (opcional) --------------------------------------------------------

# webapp_valor CHAVE — o valor da chave no webapp.env (sem as aspas).
webapp_valor() {
    valor_env "$WEBAPP_ENV" "$1"
}

webapp_env() {
    if [[ -f $WEBAPP_ENV ]]; then
        local modo dono
        modo=$(stat -c '%a' "$WEBAPP_ENV")
        dono=$(stat -c '%U' "$WEBAPP_ENV")
        if [[ $modo != 600 && $modo != 400 ]] || [[ $dono != root ]]; then
            erro "$WEBAPP_ENV precisa ser do root com modo 600 (está $dono, $modo). Corrija: chown root:root $WEBAPP_ENV && chmod 600 $WEBAPP_ENV"
        fi
        ok "$WEBAPP_ENV já existe (o provisionar.sh não o reescreve)"
        [[ $(webapp_valor APP_URL) == "https://$DOMINIO" ]] \
            || lembrar "APP_URL do webapp.env ($(webapp_valor APP_URL)) não é https://$DOMINIO: confira."
        [[ $(webapp_valor DB_NAME) == "$DB_NOME" ]] \
            || lembrar "DB_NAME do webapp.env ($(webapp_valor DB_NAME)) não é o banco do PHP ($DB_NOME): confira."
        return 0
    fi
    # Segredos novos, só aqui: hexadecimal (nada que precise de escape no
    # SQL, na URL do Redis ou no arquivo do systemd).
    local sessao db_senha redis_senha app_key=""
    # Instalação nova sem PHP (--instalar, sem config.php): a chave das senhas
    # guardadas no banco nasce aqui. Com o PHP, é a app.key dele (à mão).
    if [[ $INSTALAR -eq 1 && ! -f $CONFIG_DIR/config.php ]]; then
        app_key=$(openssl rand -hex 24)
    fi
    sessao=$(openssl rand -hex 32)
    db_senha=$(openssl rand -hex 24)
    redis_senha=$(openssl rand -hex 24)
    (
        umask 077
        renderizar "$AQUI/webapp/webapp.env.modelo" "$WEBAPP_ENV" \
            WEBAPP_PORTA="$WEBAPP_PORTA" APP_URL="https://$DOMINIO" \
            DB_USUARIO_WEBAPP="$DB_USUARIO_WEBAPP" DB_SENHA_WEBAPP="$db_senha" DB_NOME="$DB_NOME" \
            REDIS_URL="redis://:$redis_senha@127.0.0.1:6379" REDIS_PREFIXO="unificar:" \
            SESSION_SECRET="$sessao" RATE_LIMIT_LOGIN=20 RATE_LIMIT_PUBLICO=120 \
            WEBAPP_ATUAL="$WEBAPP_ATUAL" UPLOADS_DIR="$RAIZ/uploads" STORAGE_DIR="$RAIZ/storage" \
            PW_BROWSERS="$PW_BROWSERS" \
            BACKUP_COMPROVANTE="$BACKUP_COMPROVANTE" BACKUP_ESTADO="$BACKUP_ESTADO" SMOKE_ESTADO="$SMOKE_ESTADO" \
            APP_KEY="$app_key"
    ) || true
    [[ -s $WEBAPP_ENV ]] || erro "não consegui gerar $WEBAPP_ENV (marcador sem valor no modelo? veja acima)"
    chown root:root "$WEBAPP_ENV"
    chmod 0600 "$WEBAPP_ENV"
    lembrar "webapp.env NOVO em $WEBAPP_ENV, com segredos gerados agora — COPIE PARA O COFRE DE SENHAS (junto com o unificar.env). Confira APP_NAME e, se usar, o bloco do Moodle."
}

# webapp_conferir_env — as chaves dos serviços do núcleo (etapa 1 da
# migração total) no webapp.env, que o provisionar.sh nunca reescreve: um
# arquivo gerado antes delas recebe só o aviso do que acrescentar à mão.
webapp_conferir_env() {
    local rc=0
    if [[ ! -f $CONFIG_DIR/config.php ]]; then
        # Instalação sem o PHP (--instalar): a chave é a do próprio webapp.env.
        if [[ -n $(webapp_valor APP_KEY) ]]; then
            ok "APP_KEY próprio no webapp.env (instalação sem o config.php do PHP)"
        else
            lembrar "APP_KEY vazio no webapp.env e nenhum config.php para copiar: gere um (openssl rand -hex 24) com sudoedit $WEBAPP_ENV. Sem ele, a fila de e-mail fica retida."
        fi
        rc=-1
    else
        webapp_conferir_app_key "$CONFIG_DIR/config.php" "$WEBAPP_ENV" "$PHP_BIN" || rc=$?
    fi
    case $rc in
        -1) ;;
        0) ok "APP_KEY do webapp.env igual à app.key do config.php (comparadas pelo sha256, sem mostrar)" ;;
        1) lembrar "APP_KEY do webapp.env DIFERENTE da app.key do config.php: as senhas guardadas no banco (SMTP, caixa IMAP) ficam ilegíveis e a fila de e-mail retida. Copie o valor exato (sudoedit $WEBAPP_ENV) e reinicie o unificar-webapp." ;;
        2) lembrar "APP_KEY vazio no webapp.env: copie a app.key do config.php (o valor exato; README, 'Tarefas agendadas do app novo'). Sem ela, a fila de e-mail fica retida." ;;
        4) lembrar "a app.key do $CONFIG_DIR/config.php existe mas está VAZIA: o PHP cifra as senhas com a chave vazia, que nenhum APP_KEY do Node reproduz (o vazio do Node é 'sem chave'). Gere uma chave (openssl rand -hex 32), grave a MESMA em app.key e no APP_KEY do webapp.env, reinicie o PHP-FPM e o unificar-webapp e recadastre as senhas do e-mail (e da caixa IMAP) na tela." ;;
        5) lembrar "APP_KEY vazio no webapp.env e a app.key ausente do config.php: a fila-email recusa APP_KEY vazio em produção. Grave APP_KEY=sem-chave (é a chave de exemplo que o PHP usa sem app.key) ou, melhor, gere uma chave e grave a MESMA nos dois, recadastrando as senhas." ;;
        *) lembrar "não consegui ler a app.key de $CONFIG_DIR/config.php para conferir o APP_KEY do webapp.env: confira à mão." ;;
    esac
    [[ $(webapp_valor DB_CONFIGURACOES_PELA_VISAO) == 1 ]] \
        || lembrar "DB_CONFIGURACOES_PELA_VISAO=1 falta no webapp.env (as tarefas gravam o registro pela visão unificar_webapp_configuracoes; sem a linha, o banco recusa): acrescente à mão."
    [[ $(webapp_valor BACKUP_COMPROVANTE) == "$BACKUP_COMPROVANTE" ]] \
        || lembrar "BACKUP_COMPROVANTE=$BACKUP_COMPROVANTE falta (ou difere) no webapp.env: sem ele a limpeza diária do Node nunca apaga (fica 'recusada'). Acrescente à mão."
    # Conta e Administração (etapa 3): o que as telas e o checkup leem.
    [[ $(webapp_valor MIGRACOES_DIR) == "$WEBAPP_ATUAL/sql/migrations" ]] \
        || lembrar "MIGRACOES_DIR=$WEBAPP_ATUAL/sql/migrations falta (ou difere) no webapp.env: sem ele a tela de Atualizações de banco e o checkup não acham as migrações (e o unificar-migrar recusa). Acrescente à mão."
    [[ $(webapp_valor BACKUP_ESTADO) == "$BACKUP_ESTADO" ]] \
        || lembrar "BACKUP_ESTADO=$BACKUP_ESTADO falta (ou difere) no webapp.env: a tela de status do backup mostra 'Nenhum backup registrado'. Acrescente à mão."
    [[ $(webapp_valor SMOKE_ESTADO) == "$SMOKE_ESTADO" ]] \
        || lembrar "SMOKE_ESTADO=$SMOKE_ESTADO falta (ou difere) no webapp.env: o checkup não mostra a exposição das pastas. Acrescente à mão."
    # Manutenção (DM4/DM105) e RH (docs/porte-rh.md §16): a raiz privada dos arquivos.
    [[ $(webapp_valor STORAGE_DIR) == "$RAIZ/storage" ]] \
        || lembrar "STORAGE_DIR=$RAIZ/storage falta (ou difere) no webapp.env: sem ele o Node não tem a raiz privada da Manutenção nem a do RH (<STORAGE_DIR>/uploads/rh) e recusa as fotos de OS, de limpeza e de inspeção e os certificados de calibração (o registro é gravado sem o arquivo) e os documentos, atestados e certificados do RH enviados pelo /app. Acrescente à mão e rode --somente webapp de novo (a unit e a rotina rh-rotina ganham as pastas)."
}

webapp_apparmor() {
    local perfil=/etc/apparmor.d/unificar-chromium mudou=0
    if renderizar "$AQUI/apparmor/unificar-chromium" "$perfil" PW_BROWSERS="$PW_BROWSERS"; then
        mudou=1
    fi
    chmod 0644 "$perfil"
    if command -v apparmor_parser >/dev/null && [[ -d /sys/kernel/security/apparmor ]]; then
        if [[ $mudou -eq 1 ]] || ! grep -q '^unificar-chromium ' /sys/kernel/security/apparmor/profiles 2>/dev/null; then
            apparmor_parser -r -W "$perfil" || erro "o AppArmor recusou $perfil"
        fi
        ok "perfil AppArmor unificar-chromium carregado (userns só para o headless shell)"
    else
        lembrar "AppArmor inativo nesta máquina: $perfil gravado, mas não carregado (no Ubuntu 24.04 de verdade, sem ele o sandbox do Chromium não sobe)."
    fi
    local restrito
    restrito=$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo '?')
    ok "kernel.apparmor_restrict_unprivileged_userns = $restrito (fica como está: o perfil é a exceção)"
}

webapp_redis() {
    local url senha mudou=0
    url=$(webapp_valor REDIS_URL)
    if [[ ! $url =~ ^redis://:([A-Za-z0-9]+)@127\.0\.0\.1:6379/?$ ]]; then
        lembrar "REDIS_URL do webapp.env não é o Redis local com senha: não mexi na configuração do Redis."
        return 0
    fi
    senha=${BASH_REMATCH[1]}
    if (umask 027; renderizar "$AQUI/redis/unificar.conf" /etc/redis/unificar.conf REDIS_SENHA="$senha"); then
        mudou=1
    fi
    [[ -s /etc/redis/unificar.conf ]] || erro "não consegui gravar /etc/redis/unificar.conf (veja acima)"
    chown root:redis /etc/redis/unificar.conf
    chmod 0640 /etc/redis/unificar.conf
    if ! grep -qxF 'include /etc/redis/unificar.conf' /etc/redis/redis.conf; then
        printf '\n# PLATAFORMA UNIFICADA (provisionar.sh): os valores do app novo vencem os de cima.\ninclude /etc/redis/unificar.conf\n' \
            >>/etc/redis/redis.conf
        mudou=1
    fi
    systemctl enable redis-server >/dev/null 2>&1
    if [[ $mudou -eq 1 ]]; then
        systemctl restart redis-server
    fi
    local i
    for i in 1 2 3 4 5 6 7 8 9 10; do
        REDISCLI_AUTH=$senha redis-cli -h 127.0.0.1 -p 6379 ping 2>/dev/null | grep -q PONG && break
        sleep 0.5
    done
    [[ $i -lt 10 ]] || erro "o Redis não respondeu PONG com a senha do webapp.env"
    if ss -ltnH 'sport = :6379' | awk '{print $4}' | grep -vqE '^(127\.0\.0\.1|\[::1\]):6379$'; then
        erro "o Redis está escutando fora do localhost: $(ss -ltnH 'sport = :6379' | awk '{print $4}' | tr '\n' ' ')"
    fi
    ok "Redis só em localhost, com senha (PONG)"
}

# webapp_banco [DO_D] — o usuário do Node e os GRANT da webapp-privilegios.txt.
# DO_D: "auto" (o padrão: as linhas "migracao-do-d" entram se a tabela e as
# colunas já existem, senão ficam para depois) ou "exigir" (a etapa
# privilegios, o passo pós-migração do runbook; webapp/docs/virada.md V6).
webapp_banco() {
    local do_d=${1:-auto} senha n
    senha=$(webapp_valor DB_PASSWORD)
    [[ -n $senha ]] || erro "DB_PASSWORD vazio no $WEBAPP_ENV"
    [[ $DB_USUARIO_WEBAPP =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "DB_USUARIO_WEBAPP inválido"
    [[ $DB_USUARIO_WEBAPP != "$DB_USUARIO" ]] || erro "DB_USUARIO_WEBAPP não pode ser o usuário do PHP ($DB_USUARIO): o Node tem o dele, com menos privilégios."
    n=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NOME'")
    if [[ $n -eq 0 ]]; then
        lembrar "banco $DB_NOME vazio: o usuário $DB_USUARIO_WEBAPP fica para depois da importação (rode --somente webapp de novo)."
        return 0
    fi
    # Até 20 conexões: o pool da API usa 10; a folga cobre a troca de versão.
    mariadb <<SQL
CREATE USER IF NOT EXISTS '$DB_USUARIO_WEBAPP'@'localhost' IDENTIFIED BY '$(escapar_sql "$senha")';
ALTER USER '$DB_USUARIO_WEBAPP'@'localhost' IDENTIFIED BY '$(escapar_sql "$senha")' WITH MAX_USER_CONNECTIONS 20;
SQL
    local sql
    # A visão de configurações só deixa o Node gravar o servidor SMTP com
    # MAIL_LOCK=0 (com a trava, a tela não grava e a visão também não).
    local trava
    trava=$(webapp_valor MAIL_LOCK)
    [[ $trava == 0 ]] || trava=1
    sql=$(webapp_sql_privilegios "$AQUI/mariadb/webapp-privilegios.txt" "$DB_NOME" "$DB_USUARIO_WEBAPP" "$trava" "$do_d")
    mariadb <<<"$sql"
    ok "usuário $DB_USUARIO_WEBAPP@localhost com $(grep -c '^GRANT' <<<"$sql") tabelas de $DB_NOME (webapp-privilegios.txt), nenhuma outra; MAIL_LOCK=$trava na visão de configurações"
}

# webapp_operador — os comandos do operador da etapa 3 (porte-administracao.md
# §3.4): unificar-migrar e unificar-contas, rodados pelo root no servidor,
# com o Node como o usuário $USUARIO_CLI (sem shell, sem casa, sem grupo de
# ninguém) e cada um com a sua conta do MariaDB, que o Node não tem.
webapp_operador() {
    if ! id "$USUARIO_CLI" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_CLI"
    fi
    install -d -m 0755 /usr/local/lib/unificar
    install -m 0644 "$AQUI/lib/comum.sh" /usr/local/lib/unificar/comum.sh
    install -m 0644 "$AQUI/lib/webapp.sh" /usr/local/lib/unificar/webapp.sh
    install -m 0755 "$AQUI/migrar.sh" /usr/local/sbin/unificar-migrar
    install -m 0755 "$AQUI/contas.sh" /usr/local/sbin/unificar-contas
    # Os da virada (etapa 11, webapp/docs/virada.md V9 e V12): só leitura.
    install -m 0755 "$AQUI/schema-confere.sh" /usr/local/sbin/unificar-schema-confere
    install -m 0755 "$AQUI/arquivos-conferir.sh" /usr/local/sbin/unificar-arquivos-conferir
    webapp_contas_do_operador "$DB_NOME" "$DB_USUARIO_MIGRACOES" "$MIGRACOES_ENV" \
        "$DB_USUARIO_CONTAS" "$CONTAS_ENV" "$AQUI/mariadb/contas-privilegios.txt"
    ok "unificar-migrar, unificar-contas, unificar-schema-confere e unificar-arquivos-conferir (senhas em $MIGRACOES_ENV e $CONTAS_ENV, root 0600)"
}

webapp_unit() {
    local rede escrita cpu mudou=0 unit=/etc/systemd/system/unificar-webapp.service
    # Só a máquina, mais o servidor SMTP e o da caixa de recebimento das telas
    # de e-mail da Administração (teste de entrega, "Processar agora",
    # diagnóstico de portas, teste de recebimento rodam no processo da API);
    # com o Moodle ligado, a saída fica aberta (lib/webapp.sh).
    rede=$(webapp_rede_da_api "$WEBAPP_ENV" "$DB_NOME" "$TAREFAS_SMTP_REDE")
    # Onde o Node grava, pelo modo (lib/webapp.sh, webapp_api_escrita; V15):
    # com o PHP, uploads/layouts e uploads/documentos, a raiz privada da
    # Manutenção (do STORAGE_DIR do webapp.env) e as duas raízes do RH (do
    # STORAGE_DIR e do UPLOADS_DIR); sem o PHP, uploads/ e storage/uploads.
    # Numa atribuição: um caminho inválido para o provisionar, pelo set -e.
    escrita=$(webapp_api_escrita "$WEBAPP_ENV" "$MODO_PHP" "$RAIZ/uploads")
    cpu=$(webapp_api_cpu "$MODO_PHP")
    # Meu espaço e Assistente (etapa 8): início — com a caixa de e-mail
    # pessoal ligada, a regra nftables das portas é gravada e carregada ANTES
    # da unit nova (o ExecStartPre dela lê o arquivo). lib/webapp.sh.
    if grep -qxF "ExecStartPre=+/usr/sbin/nft -f $WEBAPP_NFT_SAIDA" <<<"$rede"; then
        command -v nft >/dev/null 2>&1 || apt_instalar nftables
        webapp_saida_meu "$rede" "$WEBAPP_ENV" "$USUARIO_WEBAPP" "$AQUI/nftables/unificar-saida-webapp.nft"
    fi
    # Meu espaço e Assistente: fim
    if renderizar "$AQUI/systemd/unificar-webapp.service" "$unit" \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$WEBAPP_ENV" WEBAPP_ATUAL="$WEBAPP_ATUAL" \
        NODE_BIN="$NODE_DIR/bin/node" WEBAPP_PORTA="$WEBAPP_PORTA" \
        WEBAPP_ESCRITA="$escrita" WEBAPP_CPU="$cpu" \
        WEBAPP_MEMORIA_ALTA="$WEBAPP_MEMORIA_ALTA" WEBAPP_MEMORIA_MAX="$WEBAPP_MEMORIA_MAX" WEBAPP_REDE="$rede"; then
        mudou=1
        systemctl daemon-reload
    fi
    systemd-analyze verify "$unit" || lembrar "systemd-analyze verify reclamou de $unit (acima)."
    printf '    gravação: %s\n' "$(grep -h '^ReadWritePaths=' "$unit" | cut -d= -f2- | tr '\n' ' ')"
    # Instalado sem publicar (T-7; V13): a unit fica PARADA e desativada (ou,
    # com WEBAPP_INSTALADO_LOCAL=1, ligada só no 127.0.0.1 para o ensaio
    # técnico nível 3, ainda sem /app/ no Nginx).
    if [[ $WEBAPP_PUBLICAR == instalado && $WEBAPP_INSTALADO_LOCAL != 1 ]]; then
        if systemctl is-enabled --quiet unificar-webapp.service 2>/dev/null \
            || systemctl is-active --quiet unificar-webapp.service 2>/dev/null; then
            systemctl disable --now unificar-webapp.service >/dev/null 2>&1 || true
        fi
        ok "unificar-webapp instalado, PARADO e desativado (WEBAPP_PUBLICAR=instalado; versão $(head -1 "$WEBAPP_ATUAL/VERSAO" 2>/dev/null || echo 'nenhuma construída ainda'))"
    else
        systemctl enable unificar-webapp.service >/dev/null 2>&1
        if [[ ! -f $WEBAPP_ATUAL/api/dist/index.js ]]; then
            lembrar "nenhuma versão do app novo publicada ainda: rode 'unificar-publicar' como $USUARIO_DEPLOY (ele constrói o webapp/ e sobe o serviço)."
        else
            if [[ $mudou -eq 1 ]] || ! systemctl is-active --quiet unificar-webapp.service; then
                systemctl restart unificar-webapp.service
            fi
            if webapp_esperar_saude "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz" 30; then
                ok "unificar-webapp no ar (versão $(head -1 "$WEBAPP_ATUAL/VERSAO" 2>/dev/null || echo '?'))"
            else
                lembrar "unificar-webapp não respondeu no /healthz: journalctl -u unificar-webapp -n 80"
            fi
        fi
    fi
    # Meu espaço e Assistente (etapa 8): início — caixa pessoal desligada: a
    # regra das portas sai só agora, depois que a API reiniciou com o
    # "IPAddressDeny=any" de volta (nunca fica a saída aberta sem a regra).
    if ! grep -qxF "ExecStartPre=+/usr/sbin/nft -f $WEBAPP_NFT_SAIDA" <<<"$rede"; then
        webapp_saida_meu "$rede" "$WEBAPP_ENV" "$USUARIO_WEBAPP" "$AQUI/nftables/unificar-saida-webapp.nft"
    fi
    # Meu espaço e Assistente: fim
}

# Os timers das tarefas do Node instalados nesta máquina.
timers_das_tarefas() {
    local f
    for f in /etc/systemd/system/unificar-tarefa@*.timer; do
        [[ -e $f ]] && basename -- "$f"
    done
    return 0
}

# webapp_tarefas — a unit modelo unificar-tarefa@.service, o aviso de falha,
# um timer por tarefa e os complementos (a rede do SMTP para a fila-email;
# o After= do backup e as pastas da limpeza e da rh-rotina), a partir de
# deploy/vps/systemd.
# Os timers só ligam com TAREFAS_NODE=1 (plano §8.5): até o dia da virada,
# ficam instalados e desligados.
webapp_tarefas() {
    local smtp escrita chat escrita_rh t nome
    install -d -m 0755 /usr/local/lib/unificar
    install -m 0644 "$AQUI/lib/comum.sh" /usr/local/lib/unificar/comum.sh
    install -m 0755 "$AQUI/tarefa-falhou.sh" /usr/local/sbin/unificar-tarefa-falhou
    install -m 0755 "$AQUI/executor.sh" /usr/local/sbin/unificar-executor
    smtp=$(webapp_smtp_rede "$WEBAPP_ENV" "$DB_NOME" "$TAREFAS_SMTP_REDE")
    if webapp_smtp_loopback "$WEBAPP_ENV" "$DB_NOME"; then
        lembrar "o servidor SMTP configurado é a própria máquina (localhost/127.0.0.1): o PHP entrega por ele, mas o Node nunca conecta em loopback (porte-administracao.md XA17) e a fila do app novo ficaria sem entregar. Antes de ligar as tarefas do Node (TAREFAS_NODE=1), aponte para o servidor da instituição (numa rede interna, declare-a em EMAIL_REDES_PERMITIDAS do webapp.env)."
    fi
    escrita=$(webapp_limpeza_escrita "$WEBAPP_ENV")
    # Os alvos de arquivo da limpeza (LIMPEZA_LOGS_DIRS e BACKUP_DIR): vazios
    # nos dois modos por padrão (DV16); preenchidos, graváveis pelo Node.
    local problema
    while IFS= read -r problema; do
        lembrar "$problema"
    done < <(webapp_conferir_limpeza "$WEBAPP_ENV" "$USUARIO_WEBAPP")
    chat=$(webapp_chat_escrita "$WEBAPP_ENV")
    escrita_rh=$(webapp_rh_escrita "$WEBAPP_ENV" rotina)
    webapp_renderizar_tarefas "$AQUI/systemd" /etc/systemd/system \
        USUARIO_WEBAPP="$USUARIO_WEBAPP" WEBAPP_ENV="$WEBAPP_ENV" WEBAPP_ATUAL="$WEBAPP_ATUAL" \
        NODE_BIN="$NODE_DIR/bin/node" SMTP_REDE="$smtp" LIMPEZA_ESCRITA="$escrita" CHAT_ESCRITA="$chat" RH_ESCRITA="$escrita_rh" \
        TAREFA_FALHOU_BIN=/usr/local/sbin/unificar-tarefa-falhou
    # Tarefa que saiu do código (o timer ficou de uma versão anterior): para e sai.
    for t in $(timers_das_tarefas); do
        if [[ ! -f $AQUI/systemd/$t ]]; then
            systemctl disable --now "$t" >/dev/null 2>&1 || true
            rm -f "/etc/systemd/system/$t"
            rm -rf "/etc/systemd/system/${t%.timer}.service.d"
            WEBAPP_TAREFAS_MUDOU=1
            lembrar "timer $t removido (a tarefa não está mais em deploy/vps/systemd)."
        fi
    done
    [[ $WEBAPP_TAREFAS_MUDOU -eq 1 ]] && systemctl daemon-reload
    # Cada timer carrega a instância da unit modelo, os complementos dela e
    # o aviso de falha (OnFailure=): o verify confere os três.
    systemd-analyze verify /etc/systemd/system/unificar-tarefa@*.timer \
        || lembrar "systemd-analyze verify reclamou das units das tarefas (acima)."
    printf '    fila-email, rede: %s\n' "$(grep -h '^IPAddress' /etc/systemd/system/unificar-tarefa@fila-email.service.d/smtp.conf 2>/dev/null | tr '\n' ' ' || echo '?')"
    printf '    chat-retencao, gravação: %s\n' "$(grep -h '^ReadWritePaths' /etc/systemd/system/unificar-tarefa@chat-retencao.service.d/anexos.conf 2>/dev/null || echo 'nenhuma (UPLOADS_DIR vazio)')"
    printf '    rh-rotina, gravação: %s\n' "$(grep -h '^ReadWritePaths=' /etc/systemd/system/unificar-tarefa@rh-rotina.service.d/rh.conf 2>/dev/null | cut -d= -f2- || echo '?')"
    # Toda tarefa do código publicado tem o seu timer?
    if [[ -f $WEBAPP_ATUAL/api/dist/tarefas.js ]]; then
        while IFS= read -r nome; do
            [[ -f /etc/systemd/system/unificar-tarefa@$nome.timer ]] \
                || lembrar "a tarefa '$nome' da versão publicada não tem timer (deploy/vps/systemd/unificar-tarefa@$nome.timer): ela não roda."
        done < <(webapp_tarefas_do_codigo "$(readlink -f "$WEBAPP_ATUAL")" "$USUARIO_WEBAPP" || true)
    fi
    if [[ $TAREFAS_NODE == 1 ]]; then
        for t in $(timers_das_tarefas); do
            systemctl enable --now "$t" >/dev/null 2>&1 \
                || lembrar "não consegui ligar $t: systemctl status $t"
        done
        ok "timers das tarefas do Node LIGADOS (TAREFAS_NODE=1): $(timers_das_tarefas | tr '\n' ' ')"
    else
        # Até a virada, quem roda as rotinas é o cron.php: os timers ficam
        # desligados. Depois dela (cron.executor = node), TAREFAS_NODE=0 é
        # engano de operação: os timers NÃO são desligados (ninguém rodaria
        # as rotinas) e o aviso diz PERIGO (carga1-05). lib/comum.sh.
        # shellcheck disable=SC2046  # um nome de timer por palavra
        executor_desligar_tarefas_do_node "$DB_NOME" "TAREFAS_NODE=0" $(timers_das_tarefas)
        ok "tarefas do Node instaladas (TAREFAS_NODE=0): $(timers_das_tarefas | tr '\n' ' ')"
    fi
    # Executor único (§8.5): o que está valendo, e o alarme se as rotinas
    # puderem rodar nos dois lados.
    if ! UNIFICAR_ENV=$ENV_ARQ UNIFICAR_LIB=$AQUI/lib/comum.sh "$AQUI/executor.sh" estado; then
        lembrar "PERIGO: as rotinas podem rodar nos dois lados (PHP e Node) ou em nenhum (unificar-executor estado, acima)."
    fi
}

etapa_webapp() {
    if [[ $WEBAPP_PUBLICAR == 0 ]]; then
        msg "App novo: desligado (WEBAPP_PUBLICAR=0) — só o PHP"
        local t parou=0
        for t in $(timers_das_tarefas); do
            if systemctl is-enabled --quiet "$t" 2>/dev/null || systemctl is-active --quiet "$t" 2>/dev/null; then
                parou=1
            fi
        done
        # Com cron.executor = node, os timers ficam (PERIGO no aviso): sem
        # eles, ninguém rodaria as rotinas (carga1-05).
        # shellcheck disable=SC2046  # um nome de timer por palavra
        executor_desligar_tarefas_do_node "$DB_NOME" "WEBAPP_PUBLICAR=0" $(timers_das_tarefas)
        if systemctl is-enabled --quiet unificar-webapp.service 2>/dev/null \
            || systemctl is-active --quiet unificar-webapp.service 2>/dev/null; then
            systemctl disable --now unificar-webapp.service >/dev/null 2>&1 || true
            lembrar "unificar-webapp PARADO e desativado (WEBAPP_PUBLICAR=0). Ficaram as versões, o webapp.env e o usuário do banco; rode também '--somente nginx,sudoers,scripts' para o /app/ voltar ao 404."
        elif [[ $parou -eq 0 ]]; then
            ok "nada a fazer"
        fi
        return 0
    fi
    if [[ $WEBAPP_PUBLICAR == instalado ]]; then
        msg "App novo INSTALADO SEM PUBLICAR (T-7 da virada): Node $NODE_VERSAO, pnpm $PNPM_VERSAO, Chromium $CHROMIUM_VERSAO"
    else
        msg "App novo em /app/: Node $NODE_VERSAO, pnpm $PNPM_VERSAO, Chromium $CHROMIUM_VERSAO"
    fi
    [[ $(uname -m) == x86_64 ]] || erro "o app novo só é publicado em x86_64 (o Chromium fixado não tem build para $(uname -m)): ver webapp/versoes.conf."
    if ! id "$USUARIO_WEBAPP" >/dev/null 2>&1; then
        useradd --system --user-group --shell /usr/sbin/nologin --home-dir /nonexistent --no-create-home "$USUARIO_WEBAPP"
    fi
    ok "usuário $USUARIO_WEBAPP (executa o Node; não é dono de código nenhum)"
    # Bibliotecas do headless shell: a lista do playwright-core 1.63 para o
    # Ubuntu 24.04 (o que o "install-deps" instalaria, sem rodar script de
    # terceiro como root). Fontes: docs/piloto-intranet.md, §5.5 — métricas
    # iguais às do Windows onde há fonte livre; ttf-mscorefonts não (licença).
    # Emoji e CJK (pdf2-06): sem fonts-noto-color-emoji e fonts-wqy-zenhei,
    # ✅ ❌ 📌 🩺 💉 e texto chinês/japonês saíam como caixas vazias no PDF do
    # servidor (a máquina de testes tem as duas e escondia a diferença).
    apt_instalar xz-utils unzip fontconfig redis-server \
        libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 \
        libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 \
        libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
        fonts-liberation2 fonts-crosextra-carlito fonts-crosextra-caladea fonts-dejavu-core \
        fonts-noto-color-emoji fonts-wqy-zenhei
    install -d -m 0755 "$OPT_UNIFICAR" "$OPT_UNIFICAR/node" "$OPT_UNIFICAR/pnpm" "$PW_BROWSERS"
    install -d -m 0700 "$DOWNLOADS_CACHE"
    instalar_node "$OPT_UNIFICAR" "$DOWNLOADS_CACHE"
    instalar_pnpm "$OPT_UNIFICAR" "$DOWNLOADS_CACHE"
    instalar_chromium "$PW_BROWSERS" "$DOWNLOADS_CACHE"
    webapp_apparmor
    webapp_env
    webapp_conferir_env
    webapp_redis
    webapp_banco
    webapp_operador
    # Versões publicadas e a pasta de construção: do deploy (dono do código),
    # só leitura para o serviço.
    install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0755 \
        "$WEBAPP_BASE" "$WEBAPP_BASE/versoes" "$WEBAPP_BASE/construcao" "$WEBAPP_BASE/pnpm-store"
    # uploads/documentos dividida com o PHP-FPM por um grupo próprio, só dos
    # dois usuários (permissoes.sh). Os processos do pool só ganham o grupo
    # novo quando o FPM os cria de novo: reload só quando o usuário do PHP
    # acabou de entrar no grupo (a primeira vez). Instalado sem publicar, o
    # Node ainda não divide nada (as pastas seguem do PHP); sem o PHP, o Node
    # é o dono de uploads/documentos e o grupo não serve mais (fica no
    # /etc/group até a limpeza de D+1, para o R2).
    if [[ $WEBAPP_PUBLICAR == 1 && $PHP_PUBLICAR == 1 ]]; then
        webapp_grupo_documentos "$GRUPO_DOCUMENTOS" "$USUARIO_APP" "$USUARIO_WEBAPP"
        if [[ $WEBAPP_GRUPO_PHP_MUDOU -eq 1 ]] && systemctl is-active --quiet "php$PHP_VERSAO-fpm"; then
            systemctl reload "php$PHP_VERSAO-fpm"
            ok "PHP-FPM recarregado: o pool já entra no grupo $GRUPO_DOCUMENTOS"
        fi
    fi
    # uploads/layouts (grupo do Node) e uploads/documentos (grupo comum)
    # graváveis pelo Node, como o permissoes.sh decide (pelo WEBAPP_PUBLICAR e
    # pelo PHP_PUBLICAR do unificar.env); depois, a pasta de cada unidade já
    # com o grupo gravando (lib/webapp.sh) — só com o PHP no ar.
    if [[ -f $RAIZ/index.php ]]; then
        "$AQUI/permissoes.sh"
        if [[ $WEBAPP_PUBLICAR == 1 && $PHP_PUBLICAR == 1 ]]; then
            webapp_pastas_unidades "$RAIZ" "$DB_NOME" "$USUARIO_APP"
        fi
    else
        lembrar "$RAIZ ainda sem o código: uploads/layouts e uploads/documentos ficam para o primeiro deploy (unificar-permissoes) e um novo '--somente webapp'."
    fi
    webapp_unit
    webapp_tarefas
}

# etapa_privilegios — o passo pós-migração do dia D (webapp/docs/virada.md,
# runbook T0, passo 10; V6): depois do "sudo unificar-migrar --aplicar" das
# migrações do D, refaz os GRANT do usuário do Node exigindo as linhas
# "migracao-do-d" da webapp-privilegios.txt (tabela ou coluna que falte é
# erro: a migração não foi aplicada). Só roda quando pedida por nome
# (--somente privilegios): fora dela, a etapa webapp já dá esses GRANT assim
# que as colunas existem e pula, com aviso, as que ainda não existem.
etapa_privilegios() {
    [[ ",$SOMENTE," == *",privilegios,"* ]] || return 0
    [[ $WEBAPP_INSTALADO == 1 ]] || erro "a etapa privilegios é do app novo (WEBAPP_PUBLICAR=1 ou instalado no $ENV_ARQ)"
    msg "Privilégios do usuário do Node depois das migrações do D"
    webapp_banco exigir
}

etapa_nginx() {
    msg "Nginx"
    apt_instalar nginx
    install -d -m 0755 "$ACME_RAIZ/.well-known/acme-challenge"
    rm -f /etc/nginx/sites-enabled/default
    local cert chave
    if [[ -s /etc/letsencrypt/live/$DOMINIO/fullchain.pem ]]; then
        cert=/etc/letsencrypt/live/$DOMINIO/fullchain.pem
        chave=/etc/letsencrypt/live/$DOMINIO/privkey.pem
    else
        # Ainda sem Let's Encrypt (DNS não aponta para cá): certificado
        # próprio provisório, só para o Nginx subir e o ensaio por --ip
        # funcionar. O certbot troca depois (etapa certificado).
        cert=$TLS_PROPRIO/autoassinado.crt
        chave=$TLS_PROPRIO/autoassinado.key
        if [[ ! -s $cert ]]; then
            install -d -m 0700 "$TLS_PROPRIO"
            openssl req -x509 -newkey rsa:2048 -nodes -days 90 -subj "/CN=$DOMINIO" \
                -addext "subjectAltName=DNS:$DOMINIO" -keyout "$chave" -out "$cert" 2>/dev/null
            chmod 0600 "$chave"
        fi
        lembrar "Nginx com certificado PROVISÓRIO (autoassinado). Depois da troca de DNS: sudo ./provisionar.sh --somente certificado --certificado"
    fi
    local mudou=0
    # O trecho da passagem para o PHP-FPM, incluído pelos dois pontos de
    # entrada do site (/index.php e o desvio do canal de denúncias) no modo
    # PHP. Sem o PHP ele continua instalado (não incluído): é o do R2.
    local trecho_php=/etc/nginx/snippets/unificar-php.conf
    if renderizar "$AQUI/nginx/unificar-php.conf" "$trecho_php" \
        FPM_SOCKET="$FPM_SOCKET" HSTS_SEGUNDOS="$HSTS_SEGUNDOS"; then
        mudou=1
    fi
    # Os pontos de entrada ("/", "/index.php" e o desvio do canal), o formato
    # do access log e as pastas antigas da Manutenção, pelo modo (lib/comum.sh,
    # nginx_modo; virada.md V16): com o PHP, o de hoje; sem o PHP, "/" → /app/,
    # "/index.php" → o tradutor no Node, o canal antigo → a tela nova sem log.
    nginx_modo "$PHP_PUBLICAR"
    # O código do desvio do canal sem PHP: o ENDERECOS_ANTIGOS_PERMANENTE do
    # webapp.env (302 até a limpeza de D+1, 301 depois; virada.md V27, V29).
    local codigo_enderecos
    codigo_enderecos=$(codigo_enderecos_antigos "$(webapp_valor ENDERECOS_ANTIGOS_PERMANENTE)")
    local trecho_entrada=/etc/nginx/snippets/unificar-entrada.conf
    if renderizar "$AQUI/nginx/$NGINX_MODO_ENTRADA" "$trecho_entrada" \
        NGINX_PHP="$trecho_php" WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS="$HSTS_SEGUNDOS" \
        CODIGO_ENDERECOS_ANTIGOS="$codigo_enderecos"; then
        mudou=1
    fi
    # A página de manutenção (unificar-virada manutencao liga|desliga; V23).
    install -d -m 0755 "$MANUTENCAO_DIR"
    if ! cmp -s "$AQUI/nginx/manutencao.html" "$MANUTENCAO_DIR/manutencao.html"; then
        install -m 0644 "$AQUI/nginx/manutencao.html" "$MANUTENCAO_DIR/manutencao.html"
    fi
    # App novo: com WEBAPP_PUBLICAR=1, o trecho do proxy para o Node e a
    # inclusão dele no site; com 0 ou instalado (sem publicar), a inclusão
    # vira comentário (e /app/ dá 404, como antes). O trecho antigo, se
    # houver, é apagado.
    local app_novo="# (app novo não publicado: WEBAPP_PUBLICAR=$WEBAPP_PUBLICAR no .env — /app/ cai no 404)"
    local trecho_app=/etc/nginx/snippets/unificar-app.conf
    # Contingência R2 (R2_ACRESCIMOS=1, só no modo PHP e com o app desligado;
    # virada.md V38): no lugar do app novo, os acréscimos do R2 e o service
    # worker que se desregistra (servido da pasta da página de manutenção).
    local trecho_r2=/etc/nginx/snippets/unificar-r2.conf
    if [[ $R2_ACRESCIMOS == 1 ]]; then
        if renderizar "$AQUI/nginx/unificar-r2.conf" "$trecho_r2" \
            HSTS_SEGUNDOS="$HSTS_SEGUNDOS" MANUTENCAO_DIR="$MANUTENCAO_DIR"; then
            mudou=1
        fi
        if ! cmp -s "$AQUI/nginx/sw-desregistrar.js" "$MANUTENCAO_DIR/sw-desregistrar.js"; then
            install -m 0644 "$AQUI/nginx/sw-desregistrar.js" "$MANUTENCAO_DIR/sw-desregistrar.js"
        fi
        app_novo="include $trecho_r2;"
        lembrar "Nginx com os acréscimos da contingência R2 (R2_ACRESCIMOS=1): saem com a chave em 0, ou na limpeza de D+1."
    elif [[ -f $trecho_r2 || -f $MANUTENCAO_DIR/sw-desregistrar.js ]]; then
        rm -f -- "$trecho_r2" "$MANUTENCAO_DIR/sw-desregistrar.js"
        mudou=1
    fi
    if [[ $WEBAPP_PUBLICAR == 1 ]]; then
        if renderizar "$AQUI/nginx/unificar-app.conf" "$trecho_app" \
            WEBAPP_PORTA="$WEBAPP_PORTA" HSTS_SEGUNDOS="$HSTS_SEGUNDOS"; then
            mudou=1
        fi
        app_novo="include $trecho_app;"
    elif [[ $R2_ACRESCIMOS == 1 ]]; then
        rm -f -- "$trecho_app"
    elif [[ -f $trecho_app ]]; then
        rm -f "$trecho_app"
        mudou=1
    fi
    # Restrição de rede da TI (allow/deny ou senha básica): arquivos *.conf
    # em $ACESSO_DIR, incluídos pelo site e nunca regravados aqui. Na
    # produção a pasta fica vazia; no VPS de testes é obrigatória (guia do
    # ambiente de testes, §5, item 6).
    local ACESSO_DIR=/etc/unificar/nginx-acesso.d
    install -d -m 0755 "$ACESSO_DIR"
    local acesso
    acesso=$(find "$ACESSO_DIR" -maxdepth 1 -name '*.conf' -type f -printf '%f ' 2>/dev/null || true)
    if [[ -n $acesso ]]; then
        ok "restrição de rede da TI em $ACESSO_DIR: $acesso"
    else
        ok "sem restrição de rede em $ACESSO_DIR (normal na produção; no VPS de TESTES é obrigatória: docs/ambiente-de-testes.md §5, item 6)"
    fi
    if renderizar "$AQUI/nginx/unificar.conf" /etc/nginx/sites-available/unificar.conf \
        PORTA_HTTP=80 PORTA_HTTPS=443 APP_NOVO="$app_novo" ACESSO_DIR="$ACESSO_DIR" \
        LISTEN_HTTP_V6_PADRAO="listen [::]:80 default_server;" LISTEN_HTTPS_V6_PADRAO="listen [::]:443 ssl default_server;" \
        LISTEN_HTTP_V6="listen [::]:80;" LISTEN_HTTPS_V6="listen [::]:443 ssl http2;" \
        DOMINIO="$DOMINIO" DOMINIOS_EXTRAS="$DOMINIOS_EXTRAS" SUFIXO_PORTA_HTTPS="" \
        LOG_DIR=/var/log/nginx ACME_RAIZ="$ACME_RAIZ" RAIZ="$RAIZ" NGINX_ENTRADA="$trecho_entrada" \
        LOG_FORMATO="$NGINX_MODO_LOG" UPLOADS_MANUTENCAO="$NGINX_MODO_UPLOADS_MANUTENCAO" \
        MANUTENCAO_DIR="$MANUTENCAO_DIR" CERT="$cert" CHAVE="$chave" HSTS_SEGUNDOS="$HSTS_SEGUNDOS"; then
        mudou=1
    fi
    ln -sf /etc/nginx/sites-available/unificar.conf /etc/nginx/sites-enabled/unificar.conf
    if [[ $PHP_PUBLICAR == 0 ]]; then
        ok "site SEM o PHP (PHP_PUBLICAR=0): / → /app/, /index.php → tradutor, log só com o caminho"
    fi
    nginx -t 2>&1 | tail -1
    systemctl enable --now nginx >/dev/null 2>&1
    if [[ $mudou -eq 1 ]]; then
        systemctl reload nginx
        ok "site do portal instalado e Nginx recarregado"
    else
        ok "site do portal sem mudança"
    fi
}

etapa_pastas() {
    msg "Pastas em $BASE"
    install -d -o root -g root -m 0755 "$BASE"
    install -d -o "$USUARIO_DEPLOY" -g "$USUARIO_DEPLOY" -m 0755 "$RAIZ" "$REPO"
    install -d -o root -g "$USUARIO_APP" -m 0750 "$CONFIG_DIR"
    install -d -o "$USUARIO_APP" -g "$USUARIO_APP" -m 0750 "$BACKUPS_DIR"
    # /etc/unificar 0755: o deploy precisa ler o publicar.conf. Os arquivos
    # com segredo lá dentro (unificar.env, restic.senha) são 0600 cada um.
    install -d -m 0755 /etc/unificar
    install -d -m 0700 "$BACKUP_TRABALHO" "$RESTIC_CACHE"
    # O comprovante do backup do dia: o backup (root) grava, a limpeza do
    # Node lê — a pasta e o arquivo são legíveis por todos, só o root grava.
    install -d -m 0755 "$BACKUP_COMPROVANTE_DIR"
    # O resultado do último "smoke-test --raiz" (o checkup do app novo lê):
    # só o root grava; legível por todos (só data e ok/problema).
    install -d -m 0755 "$(dirname -- "$SMOKE_ESTADO")"
    if [[ -n $REPO_URL && ! -d $REPO/.git ]]; then
        if [[ -z $(ls -A "$REPO") ]]; then
            msg "Clonando $REPO_URL em $REPO"
            sudo -u "$USUARIO_DEPLOY" git clone --quiet --branch "$RAMO" "$REPO_URL" "$REPO" \
                || lembrar "o clone falhou: repositório privado precisa de uma deploy key para o usuário $USUARIO_DEPLOY (README)."
        fi
    fi
    [[ -d $REPO/.git ]] || lembrar "$REPO ainda não é um clone do git (README, 'Primeiro deploy')."
    if [[ -f $RAIZ/index.php ]]; then
        "$AQUI/permissoes.sh"
    else
        lembrar "$RAIZ ainda não tem o código: rode o primeiro deploy e depois este script de novo."
    fi
    if [[ ! -f $CONFIG_DIR/config.php ]]; then
        lembrar "falta $CONFIG_DIR/config.php (copie o da hospedagem e ajuste: README, 'O que muda em config.php')."
    fi
}

etapa_scripts() {
    msg "Scripts de operação em /usr/local"
    install -d -m 0755 /usr/local/lib/unificar
    install -m 0644 "$AQUI/lib/comum.sh" /usr/local/lib/unificar/comum.sh
    install -m 0644 "$AQUI/publicar.filtro" /usr/local/lib/unificar/publicar.filtro
    install -m 0644 "$AQUI/lib/webapp.sh" /usr/local/lib/unificar/webapp.sh
    install -m 0755 "$AQUI/permissoes.sh" /usr/local/sbin/unificar-permissoes
    install -m 0755 "$AQUI/backup.sh" /usr/local/sbin/unificar-backup
    install -m 0755 "$AQUI/restaurar-ensaio.sh" /usr/local/sbin/unificar-restaurar-ensaio
    install -m 0755 "$AQUI/restaurar.sh" /usr/local/sbin/unificar-restaurar
    install -m 0644 "$AQUI/restaurar-higiene.sql" /usr/local/lib/unificar/restaurar-higiene.sql
    install -m 0755 "$AQUI/publicar.sh" /usr/local/bin/unificar-publicar
    install -m 0755 "$AQUI/smoke-test.sh" /usr/local/bin/unificar-smoke-test
    install -m 0755 "$AQUI/conferir-telas.sh" /usr/local/bin/unificar-conferir-telas
    install -m 0755 "$AQUI/executor.sh" /usr/local/sbin/unificar-executor
    install -m 0755 "$AQUI/tarefa-falhou.sh" /usr/local/sbin/unificar-tarefa-falhou
    # A virada (etapa 11, webapp/docs/virada.md V22 e V23): conferir,
    # contagens, retrato, a página de manutenção e as rotinas à mão.
    install -m 0755 "$AQUI/virada.sh" /usr/local/sbin/unificar-virada
    # A contingência R2 até D+1 (V34–V36: guardar, fila, canal) e a limpeza
    # de D+1 (V40), que recusa antes do fim do R2.
    install -m 0755 "$AQUI/contingencia.sh" /usr/local/sbin/unificar-contingencia
    install -m 0755 "$AQUI/limpeza-virada.sh" /usr/local/sbin/unificar-limpeza-virada
    # Configuração do publicar.sh: só o que não é segredo (o deploy não lê o
    # unificar.env, que é do root).
    cat >/etc/unificar/publicar.conf <<CONF
# Gerado pelo provisionar.sh — lido pelo unificar-publicar (sem segredos).
BASE=$BASE
RAIZ=$RAIZ
REPO=$REPO
RAMO=$RAMO
DOMINIO=$DOMINIO
PHP_VERSAO=$PHP_VERSAO
PHP_BIN=$PHP_BIN
USUARIO_APP=$USUARIO_APP
USUARIO_DEPLOY=$USUARIO_DEPLOY
# App novo: 1 = o publicar constrói e publica o webapp/ do mesmo commit;
# instalado = constrói e ativa a versão sem reiniciar nada (T-7 da virada).
WEBAPP=$WEBAPP_PUBLICAR
# PHP no ar (1) ou o modo sem PHP da virada (0): sem php -l, backup por dump,
# migrações pelo executor do Node, sem reload do PHP-FPM (virada.md V19).
PHP=$PHP_PUBLICAR
WEBAPP_BASE=$WEBAPP_BASE
WEBAPP_PORTA=$WEBAPP_PORTA
NODE_DIR=$NODE_DIR
PNPM_CJS=$PNPM_CJS
PW_BROWSERS=$PW_BROWSERS
CONF
    chmod 0644 /etc/unificar/publicar.conf
    chmod 0755 /etc/unificar
    chmod 0600 "$ENV_ARQ"
    ok "unificar-publicar, -smoke-test, -conferir-telas, -permissoes, -backup, -restaurar-ensaio, -restaurar, -executor, -tarefa-falhou, -virada"
}

etapa_sudoers() {
    msg "sudoers do $USUARIO_DEPLOY"
    local tmp
    tmp=$(mktemp)
    sudoers_do_modo "$PHP_PUBLICAR" "$WEBAPP_PUBLICAR" "$USUARIO_DEPLOY" "$USUARIO_APP" "$PHP_VERSAO" "$PHP_BIN"
    renderizar "$AQUI/sudoers/unificar-deploy" "$tmp" \
        USUARIO_DEPLOY="$USUARIO_DEPLOY" USUARIO_APP="$USUARIO_APP" SUDO_SERVICOS="$SUDOERS_SERVICOS" \
        SUDO_PHP_CLI="$SUDOERS_PHP_CLI" SUDO_WEBAPP="$SUDOERS_WEBAPP" || true
    # Um sudoers inválido tranca o sudo da máquina inteira: valida ANTES.
    visudo -cqf "$tmp" || erro "sudoers gerado é inválido; nada foi instalado."
    install -m 0440 "$tmp" /etc/sudoers.d/unificar-deploy
    rm -f "$tmp"
    ok "/etc/sudoers.d/unificar-deploy ($([[ $PHP_PUBLICAR == 0 ]] && echo 'sem o PHP' || echo 'com o PHP'))"
}

etapa_systemd() {
    msg "systemd: cron.php de hora em hora, backup diário, restic check semanal, smoke diário"
    # Sem o PHP (V21 e V22): o unificar-cron.timer só fica desabilitado com
    # cron.executor = node — o provisionar recusa a ordem errada (desligar o
    # PHP com as rotinas ainda dele as deixaria sem ninguém).
    if [[ $PHP_PUBLICAR == 0 ]]; then
        local exe
        exe=$(ler_executor "$DB_NOME") || erro "PHP_PUBLICAR=0: não consegui ler cron.executor no banco $DB_NOME (fora do ar?). Nada foi tocado no systemd."
        [[ $exe == node ]] || erro "PHP_PUBLICAR=0 com cron.executor = '${exe:-ausente}': antes, 'sudo unificar-executor node --confirmar' (o passo 5 do T0; virada.md §7.3). Nada foi tocado no systemd."
    fi
    local u mudou=0
    for u in unificar-cron.service unificar-cron.timer unificar-backup.service unificar-backup.timer \
             unificar-restic-check.service unificar-restic-check.timer \
             unificar-smoke.service unificar-smoke.timer; do
        renderizar "$AQUI/systemd/$u" "/etc/systemd/system/$u" \
            USUARIO_APP="$USUARIO_APP" RAIZ="$RAIZ" PHP_BIN="$PHP_BIN" BACKUPS_DIR="$BACKUPS_DIR" \
            BACKUP_BIN=/usr/local/sbin/unificar-backup BACKUP_TRABALHO="$BACKUP_TRABALHO" \
            RESTIC_CACHE="$RESTIC_CACHE" BACKUP_COMPROVANTE_DIR="$BACKUP_COMPROVANTE_DIR" \
            SMOKE_BIN=/usr/local/bin/unificar-smoke-test SMOKE_ESTADO_DIR="$(dirname -- "$SMOKE_ESTADO")" \
            DOMINIO="$DOMINIO" WEBAPP_PORTA="$WEBAPP_PORTA" ENV_ARQ="$ENV_ARQ" && mudou=1
    done
    install -d -m 0755 "$BACKUP_COMPROVANTE_DIR"
    if [[ $mudou -eq 1 ]]; then systemctl daemon-reload; fi
    systemd-analyze verify /etc/systemd/system/unificar-*.service /etc/systemd/system/unificar-*.timer \
        || lembrar "systemd-analyze verify reclamou das units (acima)."
    # Executor único (plano §8.5): com settings cron.executor = node, as
    # rotinas são do Node e o timer do cron.php fica desligado — um
    # provisionamento depois da virada não pode religá-lo, nem com o banco
    # fora do ar (a consulta que falha não mexe no timer: carga1-07), nem com
    # "node" escrito com espaço ou tab (a regra de leitura é a do Node:
    # seg1-08). lib/comum.sh, executor_ajustar_cron_do_php.
    executor_ajustar_cron_do_php "$DB_NOME" "$RAIZ" "$CONFIG_DIR"
    # A sonda de exposição do PHP (o checkup dele) sai com o PHP: no lugar, o
    # smoke-test --raiz diário, que grava o SMOKE_ESTADO que o checkup do app
    # lê (porte-administracao.md AD103; virada.md V22). Com o PHP, o timer
    # fica instalado e desligado (o smoke --raiz roda à mão e no publicar).
    if [[ $PHP_PUBLICAR == 0 ]]; then
        systemctl enable --now unificar-smoke.timer >/dev/null 2>&1 \
            || lembrar "não consegui ligar o unificar-smoke.timer: systemctl status unificar-smoke.timer"
        ok "unificar-smoke.timer ligado (smoke --raiz diário para o checkup)"
    elif systemctl is-enabled --quiet unificar-smoke.timer 2>/dev/null; then
        systemctl disable --now unificar-smoke.timer >/dev/null 2>&1 || true
        ok "unificar-smoke.timer desligado (com o PHP, a sonda é a dele)"
    fi
    if [[ -n $RESTIC_REPOSITORY ]]; then
        systemctl enable --now unificar-backup.timer unificar-restic-check.timer >/dev/null 2>&1
        ok "backup e restic check agendados"
        # Sem MONITOR_URL, um backup que falha só deixa a unit em "failed" e
        # uma linha no journal — que ninguém lê até o dia em que precisa do
        # backup. É o pior jeito de descobrir.
        if [[ -z ${MONITOR_URL:-} ]]; then
            lembrar "MONITOR_URL vazio: se o backup falhar, NINGUÉM é avisado (só 'systemctl --failed' mostra). Configure um monitoramento (README, 'Backup e restauração')."
        fi
    else
        lembrar "RESTIC_REPOSITORY vazio: backup para fora da máquina DESLIGADO."
    fi
}

etapa_restic() {
    msg "restic"
    apt_instalar restic
    if [[ ! -s $RESTIC_PASSWORD_FILE ]]; then
        (umask 077; openssl rand -base64 48 >"$RESTIC_PASSWORD_FILE")
        lembrar "senha NOVA do restic gerada em $RESTIC_PASSWORD_FILE — COPIE PARA O COFRE DE SENHAS AGORA. Sem ela o backup é ilegível."
    fi
    chmod 0600 "$RESTIC_PASSWORD_FILE"
    if [[ -n $RESTIC_REPOSITORY ]]; then
        export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE RESTIC_CACHE_DIR=$RESTIC_CACHE
        [[ -n ${AWS_ACCESS_KEY_ID:-} ]] && export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
        [[ -n ${AWS_DEFAULT_REGION:-} ]] && export AWS_DEFAULT_REGION
        if restic cat config >/dev/null 2>&1; then
            ok "repositório restic acessível"
        else
            if restic init; then
                ok "repositório restic criado"
            else
                lembrar "não consegui criar/abrir o repositório restic (endpoint, bucket ou chaves?)."
            fi
        fi
    fi
}

etapa_certificado() {
    [[ $CERTIFICADO -eq 1 ]] || return 0
    msg "Let's Encrypt para $DOMINIO $DOMINIOS_EXTRAS"
    apt_instalar certbot
    local nomes=(-d "$DOMINIO") n
    for n in $DOMINIOS_EXTRAS; do nomes+=(-d "$n"); done
    # webroot: o Nginx continua no ar; o desafio é servido de $ACME_RAIZ
    # pelo bloco de porta 80 (inclusive pela "ponte ACME" do README).
    certbot certonly --webroot -w "$ACME_RAIZ" "${nomes[@]}" --email "$EMAIL_CERTBOT" \
        --agree-tos --no-eff-email --non-interactive --keep-until-expiring
    install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
    printf '#!/bin/sh\n# Renovou: o Nginx passa a servir o certificado novo.\nsystemctl reload nginx\n' \
        >/etc/letsencrypt/renewal-hooks/deploy/unificar-nginx.sh
    chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/unificar-nginx.sh
    systemctl enable --now certbot.timer >/dev/null 2>&1 || true
    etapa_nginx
    ok "certificado emitido; renovação automática pelo certbot.timer"
}

etapa_resumo() {
    msg "Resumo"
    printf '    portal:   https://%s  (raiz %s)\n' "$DOMINIO" "$RAIZ"
    if [[ $PHP_PUBLICAR == 0 ]]; then
        printf '    PHP:      DESLIGADO (PHP_PUBLICAR=0, o modo sem PHP; php%s-fpm %s)\n' "$PHP_VERSAO" \
            "$(systemctl is-active "php$PHP_VERSAO-fpm" 2>/dev/null || echo '?')"
    else
        printf '    PHP:      %s  pool unificar → %s\n' "$("$PHP_BIN" -r 'echo PHP_VERSION;' 2>/dev/null || echo '?')" "$FPM_SOCKET"
    fi
    printf '    banco:    %s em %s\n' "$DB_NOME" "$(mariadb -N -B -e 'SELECT VERSION()' 2>/dev/null || echo '?')"
    printf '    timers:   %s\n' "$(systemctl list-timers 'unificar-*' --no-legend 2>/dev/null | awk '{print $NF}' | tr '\n' ' ')"
    if [[ $WEBAPP_PUBLICAR == 1 ]]; then
        printf '    app novo: https://%s/app/  (unificar-webapp: %s; versão %s)\n' "$DOMINIO" \
            "$(systemctl is-active unificar-webapp 2>/dev/null || echo '?')" \
            "$(head -1 "$WEBAPP_ATUAL/VERSAO" 2>/dev/null || echo 'nenhuma publicada')"
        printf '    tarefas:  %s (TAREFAS_NODE=%s; cron.executor = %s)\n' \
            "$(timers_das_tarefas | tr '\n' ' ')" "$TAREFAS_NODE" \
            "$(ler_executor "$DB_NOME" || echo '?')"
    elif [[ $WEBAPP_PUBLICAR == instalado ]]; then
        printf '    app novo: INSTALADO SEM PUBLICAR (unificar-webapp: %s/%s; versão %s; /app/ dá 404)\n' \
            "$(systemctl is-enabled unificar-webapp 2>/dev/null || echo '?')" \
            "$(systemctl is-active unificar-webapp 2>/dev/null || echo '?')" \
            "$(head -1 "$WEBAPP_ATUAL/VERSAO" 2>/dev/null || echo 'nenhuma construída: rode unificar-publicar')"
        printf '    tarefas:  instaladas e desligadas (cron.executor = %s)\n' "$(ler_executor "$DB_NOME" || echo '?')"
        printf '    falta para o D (webapp/docs/virada.md §7.3): unificar-virada conferir; no T0, retrato,\n'
        printf '              executor node, PHP_PUBLICAR=0 e WEBAPP_PUBLICAR=1 no .env, permissões sem PHP,\n'
        printf '              provisionar nginx,systemd,sudoers,scripts,webapp, migrações do D, GRANT do D, TAREFAS_NODE=1\n'
    else
        printf '    app novo: desligado (WEBAPP_PUBLICAR=0)\n'
    fi
    if [[ ${#AVISOS[@]} -gt 0 ]]; then
        printf '\n    \033[33mPENDÊNCIAS:\033[0m\n'
        printf '      - %s\n' "${AVISOS[@]}"
    fi
    printf '\n    Próximo passo: unificar-smoke-test https://%s  (README, "Checklist de corte")\n' "$DOMINIO"
}

# ============================================================================
for e in sistema swap usuarios firewall ssh fail2ban atualizacoes pastas php mariadb banco instalar \
         webapp privilegios nginx scripts sudoers systemd restic certificado resumo; do
    if quer "$e" || [[ $e == resumo ]]; then
        "etapa_$e"
    fi
done
