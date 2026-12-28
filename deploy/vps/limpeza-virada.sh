#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — a limpeza de D+1, quando a contingência R2 expira
#  (webapp/docs/migracao-total.md §8.13 e §8.8; virada.md §9, V40)
#
#  Instalado pelo provisionar.sh como /usr/local/sbin/unificar-limpeza-virada.
#  Roda como root. Sem --aplicar, só mostra o que faria (com contagens).
#
#      unificar-limpeza-virada                          # o que sairia
#      unificar-limpeza-virada --aplicar --config-guardada
#
#  RECUSA (nos dois modos, código 3): antes do fim do R2 (R2_PRAZO no
#  unificar.env, "AAAA-MM-DD HH:MM"; sem ele, o dia seguinte ao do retrato da
#  virada às 12:00 — DV45); com o cron.executor diferente de "node"; com o
#  unificar.env no modo PHP (PHP_PUBLICAR diferente de 0) ou o PHP-FPM no ar.
#  Com --aplicar, recusa também sem --config-guardada: o config.php (com as
#  senhas do PHP) é apagado do servidor, e a cópia dele vai antes para o
#  cofre da TI.
#
#  O QUE FAZ (com --aplicar), na ordem:
#    1. apt purge dos pacotes do PHP e o PPA ondrej/php fora;
#    2. o pool, o socket e as sessões do PHP; o unificar-cron.* do systemd;
#    3. o código PHP de RAIZ (ficam uploads/ e storage/; de storage/, saem
#       logs/ e cache/ — o php_errors.log pode ter dado pessoal — e o resto
#       fica: os pacotes do backup interno têm o prazo do dono, §10 item 15);
#       modules/rh/storage/cache e modules/documentos/logs saem com o código;
#    4. o config.php do servidor (a cópia, no cofre);
#    5. DROP USER do usuário do banco do PHP (DB_USUARIO);
#    6. os endereços antigos e o desvio do canal em 301
#       (ENDERECOS_ANTIGOS_PERMANENTE=1 no webapp.env), o Nginx sem os
#       acréscimos do R2 (R2_ACRESCIMOS=0 no unificar.env) pelo
#       "provisionar.sh --somente nginx" e o Node reiniciado;
#    7. as cópias do unificar.env, do publicar.conf e do Nginx do passo 6 do
#       T0 (<BACKUPS_DIR>/virada/*/config) e a cópia local dos uploads, se
#       houver — haja ou não R2.
#  NÃO destrói o snapshot da virada, o dump extra, o dump de depois do D do
#  R2 nem os pacotes do backup interno: têm o prazo decidido pelo dono (§10,
#  item 15). O que sai em CÓDIGO depois (o modo com PHP dos scripts, o
#  unificar-executor, LEGACY_URL → UPLOADS_URL, o contorno do EPERM) está na
#  lista do virada.md §9.
#
#  Saída só com nomes de pasta, de pacote e contagens.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

uso() {
    sed -n '4,44p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}
recusar() { printf '\033[1;31mRECUSADO:\033[0m %s\n' "$*" >&2; exit 3; }

APLICAR=0
CONFIG_GUARDADA=0
while [[ $# -gt 0 ]]; do
    case $1 in
        --aplicar) APLICAR=1; shift ;;
        --config-guardada) CONFIG_GUARDADA=1; shift ;;
        -h | --help) uso ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-limpeza-virada ...)."
carregar_env "$ENV_ARQ"
BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
BACKUPS_DIR=${BACKUPS_DIR:-$BASE/backups}
REPO=${REPO:-$BASE/repo}
DB_NOME=${DB_NOME:-portal_unificado}
DB_USUARIO=${DB_USUARIO:-unificar}
DB_USUARIO_WEBAPP=${DB_USUARIO_WEBAPP:-unificar_webapp}
PHP_VERSAO=${PHP_VERSAO:-8.4}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
# Os comandos e a raiz do sistema podem ser trocados (o ensaio local roda
# sem apt e sem systemd, com as pastas do sistema imitadas numa pasta sua).
SIS=${LIMPEZA_RAIZ_SISTEMA:-}
APT=${LIMPEZA_APT:-apt-get}
DPKG_QUERY=${LIMPEZA_DPKG_QUERY:-dpkg-query}
SYSTEMCTL=${LIMPEZA_SYSTEMCTL:-systemctl}
PROVISIONAR=${LIMPEZA_PROVISIONAR:-$REPO/deploy/vps/provisionar.sh}
[[ $DB_USUARIO =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "DB_USUARIO inválido no $ENV_ARQ"
[[ $DB_USUARIO != "$DB_USUARIO_WEBAPP" ]] || erro "DB_USUARIO é o mesmo usuário do banco do Node: nada a apagar."
[[ -d $RAIZ && $RAIZ == /* && $RAIZ != / ]] || erro "RAIZ inválida: $RAIZ"

# ---- recusas ---------------------------------------------------------------
retrato=$(find "$BACKUPS_DIR/virada" -mindepth 2 -maxdepth 2 -name RETRATO.txt -printf '%h\n' 2>/dev/null | LC_ALL=C sort | tail -1)
prazo=${R2_PRAZO:-}
if [[ -z $prazo ]]; then
    [[ -n $retrato ]] || recusar "sem R2_PRAZO no $ENV_ARQ e sem o retrato da virada para calcular o fim da contingência."
    dia=$(sed -n 's/^em=//p' "$retrato/RETRATO.txt" | tail -1 | cut -c1-10)
    [[ $dia =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || recusar "o RETRATO.txt não tem a data (em=)."
    prazo="$(date -d "$dia + 1 day" +%F) 12:00"
fi
fim=$(date -d "$prazo" +%s 2>/dev/null) || recusar "R2_PRAZO '$prazo' não é uma data (AAAA-MM-DD HH:MM)."
agora=$(date +%s)
[[ $agora -ge $fim ]] || recusar "a contingência R2 vale até $prazo: a limpeza só depois disso."
executor=$(ler_executor "$DB_NOME" 2>/dev/null || echo '?')
[[ $executor == node ]] || recusar "cron.executor é '$executor', não 'node': as rotinas não estão no Node."
[[ ${PHP_PUBLICAR:-1} == 0 ]] || recusar "o $ENV_ARQ está no modo PHP (PHP_PUBLICAR=${PHP_PUBLICAR:-1}): a limpeza é do modo sem PHP."
if [[ -z $SIS ]] && "$SYSTEMCTL" is-active --quiet "php$PHP_VERSAO-fpm.service" 2>/dev/null; then
    recusar "o php$PHP_VERSAO-fpm está no ar."
fi
if [[ $APLICAR -eq 1 && $CONFIG_GUARDADA -eq 0 ]]; then
    recusar "o $CONFIG_DIR/config.php (com as senhas do PHP) será apagado: guarde uma cópia no cofre da TI e rode de novo com --config-guardada."
fi

# ---- o que sai ---------------------------------------------------------------
# shellcheck disable=SC2016  # o ${...} é do formato do dpkg-query
mapfile -t pacotes < <("$DPKG_QUERY" -W -f='${db:Status-Abbrev} ${Package}\n' "php$PHP_VERSAO*" 'php-*' 2>/dev/null | awk '$1 ~ /^.i/ { print $2 }' | LC_ALL=C sort -u)
mapfile -t ppas < <(find "$SIS/etc/apt/sources.list.d" -maxdepth 1 -type f \( -name 'ondrej-*php*' \) 2>/dev/null | LC_ALL=C sort)
sistema=("$SIS/etc/php/$PHP_VERSAO/fpm/pool.d/unificar.conf" "$SIS/run/php/php$PHP_VERSAO-fpm-unificar.sock"
    "$SIS/var/lib/php/sessoes-unificar" "$SIS/etc/systemd/system/unificar-cron.service" "$SIS/etc/systemd/system/unificar-cron.timer"
    "$SIS/etc/systemd/system/timers.target.wants/unificar-cron.timer")
mapfile -t codigo < <(find "$RAIZ" -mindepth 1 -maxdepth 1 ! -name uploads ! -name storage -printf '%f\n' | LC_ALL=C sort)
mapfile -t copias < <(find "$BACKUPS_DIR/virada" -mindepth 2 -maxdepth 2 -type d \( -name config -o -name uploads-local \) 2>/dev/null | LC_ALL=C sort)
n_php=$(find "$RAIZ" -path "$RAIZ/uploads" -prune -o -path "$RAIZ/storage" -prune -o -type f -name '*.php' -print | wc -l)
usuario_existe=$(mariadb -N -B -e "SELECT COUNT(*) FROM mysql.user WHERE User = '$DB_USUARIO' AND Host = 'localhost'")

if [[ $APLICAR -eq 0 ]]; then
    msg "limpeza de D+1 (SIMULAÇÃO — nada mudou; rode com --aplicar --config-guardada)"
    printf '      %s\n' \
        "contingência R2 vencida em $prazo; cron.executor = node; modo sem PHP" \
        "1. apt purge de ${#pacotes[@]} pacote(s) do PHP${pacotes[*]:+ (${pacotes[*]})}; ${#ppas[@]} lista(s) do PPA ondrej/php" \
        "2. pool, socket, sessões do PHP e unificar-cron.* do systemd ($(for f in "${sistema[@]}"; do [[ -e $f || -L $f ]] && echo x; done | wc -l) de ${#sistema[@]} existem)" \
        "3. o código PHP de $RAIZ: ${#codigo[@]} entrada(s) na raiz, $n_php arquivo(s) .php; de storage/, logs/ e cache/ (ficam uploads/ e storage/uploads)" \
        "4. $CONFIG_DIR/config.php ($([[ -f $CONFIG_DIR/config.php ]] && echo existe || echo 'não existe'); a cópia vai antes para o cofre)" \
        "5. DROP USER '$DB_USUARIO'@'localhost' ($([[ $usuario_existe -gt 0 ]] && echo existe || echo 'não existe'))" \
        "6. ENDERECOS_ANTIGOS_PERMANENTE=1 (301), R2_ACRESCIMOS=0, provisionar.sh --somente nginx e o Node reiniciado" \
        "7. ${#copias[@]} cópia(s) do passo 6 do T0 (config/) e da cópia local dos uploads" \
        "fica: o snapshot da virada, o dump extra, o dump de depois do D e os pacotes do backup interno (§10, item 15)"
    exit 0
fi

msg "Limpeza de D+1 (a contingência R2 venceu em $prazo)"
inicio=$SECONDS
# 1. pacotes e PPA
if [[ ${#pacotes[@]} -gt 0 ]]; then
    DEBIAN_FRONTEND=noninteractive "$APT" purge -y -q "${pacotes[@]}" >/dev/null
    DEBIAN_FRONTEND=noninteractive "$APT" autoremove -y -q >/dev/null || true
fi
if [[ ${#ppas[@]} -gt 0 ]]; then
    rm -f -- "${ppas[@]}"
    "$APT" update -q >/dev/null 2>&1 || aviso "apt-get update falhou depois de tirar o PPA (rode à mão)"
fi
ok "1. ${#pacotes[@]} pacote(s) do PHP removido(s) (purge); ${#ppas[@]} lista(s) do PPA ondrej/php fora"
# 2. pool, socket, sessões, unificar-cron.*
"$SYSTEMCTL" disable --now unificar-cron.timer >/dev/null 2>&1 || true
n=0
for f in "${sistema[@]}"; do
    if [[ -e $f || -L $f ]]; then rm -rf -- "$f"; n=$((n + 1)); fi
done
rm -rf -- "$SIS/etc/php/$PHP_VERSAO"
"$SYSTEMCTL" daemon-reload >/dev/null 2>&1 || true
ok "2. pool, socket, sessões do PHP e unificar-cron.* ($n item(ns)) apagados"
# 3. o código PHP de RAIZ
for f in "${codigo[@]}"; do
    [[ -n $f && $f != . && $f != .. ]] || continue
    rm -rf -- "${RAIZ:?}/$f"
done
rm -rf -- "$RAIZ/storage/logs" "$RAIZ/storage/cache"
restam=$(find "$RAIZ" -path "$RAIZ/uploads" -prune -o -path "$RAIZ/storage" -prune -o -type f -name '*.php' -print | wc -l)
[[ $restam -eq 0 ]] || erro "sobraram $restam arquivo(s) .php fora de uploads/ e storage/"
ok "3. o código PHP de $RAIZ apagado (${#codigo[@]} entrada(s), $n_php .php); storage/logs e storage/cache fora; ficam uploads/ e storage/"
# 4. config.php
rm -f -- "$CONFIG_DIR/config.php"
ok "4. $CONFIG_DIR/config.php apagado do servidor (a cópia está no cofre)"
# 5. o usuário do banco do PHP
mariadb -e "DROP USER IF EXISTS '$DB_USUARIO'@'localhost'"
[[ $(mariadb -N -B -e "SELECT COUNT(*) FROM mysql.user WHERE User = '$DB_USUARIO'") -eq 0 ]] || aviso "o usuário $DB_USUARIO ainda existe noutro host do MariaDB: confira (SELECT User, Host FROM mysql.user)"
ok "5. DROP USER '$DB_USUARIO'@'localhost'"
# 6. 301 e o Nginx sem os acréscimos do R2
if grep -q '^ENDERECOS_ANTIGOS_PERMANENTE=' "$WEBAPP_ENV"; then
    sed -i 's/^ENDERECOS_ANTIGOS_PERMANENTE=.*/ENDERECOS_ANTIGOS_PERMANENTE=1/' "$WEBAPP_ENV"
else
    printf 'ENDERECOS_ANTIGOS_PERMANENTE=1\n' >>"$WEBAPP_ENV"
fi
if grep -q '^R2_ACRESCIMOS=' "$ENV_ARQ"; then
    sed -i 's/^R2_ACRESCIMOS=.*/R2_ACRESCIMOS=0/' "$ENV_ARQ"
fi
[[ -x $PROVISIONAR || -f $PROVISIONAR ]] || erro "não achei o provisionar.sh ($PROVISIONAR): rode à mão 'provisionar.sh --somente nginx' e 'systemctl restart unificar-webapp'."
bash "$PROVISIONAR" --somente nginx >/dev/null || erro "o 'provisionar.sh --somente nginx' falhou (veja rodando à mão)"
"$SYSTEMCTL" restart unificar-webapp
ok "6. endereços antigos e o desvio do canal em 301; Nginx sem os acréscimos do R2; Node reiniciado"
# 7. as cópias do passo 6 do T0
for f in "${copias[@]}"; do rm -rf -- "$f"; done
ok "7. ${#copias[@]} cópia(s) do passo 6 do T0 (e a cópia local dos uploads, se havia) destruída(s)"
printf '\n\033[32mLIMPEZA FEITA\033[0m em %d s. Agora: o smoke sem PHP (sudo unificar-smoke-test --raiz %s ...) e o checkup do app.\n' \
    "$((SECONDS - inicio))" "$RAIZ"
printf '    No prazo do dono (§10, item 15): o snapshot da virada, o dump extra, o dump de depois do D (se houve R2) e os pacotes do backup interno.\n'
