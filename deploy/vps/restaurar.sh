#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — restauração de verdade do backup restic, POR CIMA da
#  produção (webapp/docs/porte-administracao.md AD107, decisão DA1: o backup
#  oficial é o dump do MariaDB + a cópia externa do backup.sh; a restauração é
#  pela linha de comando, nunca pela tela)
#
#  Instalado como /usr/local/sbin/unificar-restaurar. Roda como root.
#
#      unificar-restaurar                         # último snapshot, pergunta antes
#      unificar-restaurar --snapshot 1a2b3c4d
#      unificar-restaurar --sem-arquivos          # só o banco (uploads/ e storage/ ficam)
#      unificar-restaurar --fila-email apagar     # cancelar (padrão) | apagar | manter
#      unificar-restaurar --confirmar <banco>     # sem a pergunta (o nome do banco de produção)
#
#  NA ORDEM, e parando no primeiro erro antes de tocar no banco:
#    1. lê o snapshot (o último, ou o pedido) e o restaura numa pasta de
#       trabalho do root (0700), conferindo cada arquivo contra o hash
#       (restic restore --verify); confere que o dump termina com
#       "-- Dump completed" e não tem USE/CREATE DATABASE;
#    2. pede a confirmação digitada (o nome do banco de produção);
#    3. segura a trava do backup (backup e restauração nunca juntos) e PARA o
#       que escreve no banco: o app novo, os timers das tarefas do Node e do
#       cron.php e o PHP-FPM (anota o que estava no ar, para religar igual);
#    4. dump de SEGURANÇA do banco atual (recusa seguir se falhar: DDL não tem
#       rollback, e cada DROP TABLE do dump é definitivo — a mesma regra do
#       core/src/BackupRestore.php);
#    5. carrega o dump no banco de produção;
#    6. sem --sem-arquivos: devolve uploads/ e storage/ como estavam no
#       snapshot (rsync --delete, sem tocar no cache, nos pacotes antigos e
#       nas travas, que o backup não leva) e roda o unificar-permissoes;
#    7. a MESMA higiene do PHP (core/src/BackupRestore.php
#       higieneProducao + sessionEpochBump), no SQL versionado
#       restaurar-higiene.sql: fila de e-mail pendente cancelada (ou apagada,
#       ou mantida), password_resets e login_attempts zerados e a época de
#       sessão avançada (toda sessão nascida antes cai, no PHP e no Node); e,
#       como o comparaMigracoes do PHP, compara as migrações do banco
#       restaurado com as da versão publicada (MIGRACOES_DIR): avisa as que
#       faltam (rode o unificar-migrar --aplicar antes de liberar o uso) e as
#       que sobram — só avisa;
#    8. limpa no Redis do app novo, sob o REDIS_PREFIX do webapp.env, as
#       sessões, os logins pela metade (2FA), a anti-repetição do TOTP e as
#       configurações de 2FA em andamento e o número de migrações pendentes
#       do aviso do topo e os bilhetes do canal de denúncias do RH ainda
#       não gastos (REDIS_RESTAURACAO, abaixo);
#    9. religa o que estava no ar.
#
#  Pacotes antigos do PHP (.tar.gz do Core\Backup): NÃO são deste script — só
#  restauram com o código PHP (php scripts/restore.php --inspect e
#  --restore=ID; README, "Restaurar o banco de produção", Pacotes antigos do PHP).
#
#  SAÍDA SÓ COM IDS E CONTAGENS: o id curto do snapshot, quantas mensagens da
#  fila, pedidos de senha, tentativas e chaves do Redis, a época nova. Nunca
#  um nome, e-mail, assunto ou trecho do dump. O dump de segurança e a pasta
#  de trabalho são CÓPIAS COMPLETAS dos dados de saúde e de RH (root, 0700):
#  apague assim que a restauração for conferida (o caminho sai no fim).
#
#  Códigos de saída: 0 restaurado; 1 falhou; 2 uso inválido; 3 recusada
#  (confirmação errada, backup em andamento ou dump suspeito — nada mudou).
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

uso() {
    sed -n '10,15p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}
recusar() { printf '\033[1;31mRECUSADO:\033[0m %s\n' "$*" >&2; exit 3; }

SNAP=latest
SEM_ARQUIVOS=0
FILA=cancelar
CONFIRMACAO=""
while [[ $# -gt 0 ]]; do
    case $1 in
        --snapshot) SNAP=${2:-}; [[ -n $SNAP ]] || uso; shift 2 ;;
        --sem-arquivos) SEM_ARQUIVOS=1; shift ;;
        --fila-email) FILA=${2:-}; shift 2 ;;
        --confirmar) CONFIRMACAO=${2:-}; [[ -n $CONFIRMACAO ]] || uso; shift 2 ;;
        -h | --help) uso ;;
        *) printf 'opção desconhecida: %s\n' "$1" >&2; uso ;;
    esac
done
case $FILA in cancelar | apagar | manter) ;; *) printf -- '--fila-email: cancelar, apagar ou manter\n' >&2; exit 2 ;; esac
[[ $SNAP == latest || $SNAP =~ ^[0-9a-f]{8,64}$ ]] || { printf -- '--snapshot: o id (hexadecimal) ou nada\n' >&2; exit 2; }

[[ $EUID -eq 0 ]] || erro "rode como root."
carregar_env "$ENV_ARQ"
: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY vazio no $ENV_ARQ}" "${RESTIC_PASSWORD_FILE:?}" "${DB_NOME:?}"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
export RESTIC_CACHE_DIR=${RESTIC_CACHE_DIR:-/var/cache/unificar-restic}
[[ -n ${AWS_ACCESS_KEY_ID:-} ]] && export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
[[ -n ${AWS_DEFAULT_REGION:-} ]] && export AWS_DEFAULT_REGION
[[ $DB_NOME =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "DB_NOME inválido no $ENV_ARQ"
HOST_RESTIC=${RESTIC_HOST:-unificar}
BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
TRABALHO=${BACKUP_TRABALHO:-/var/lib/unificar/backup-trabalho}
PHP_VERSAO=${PHP_VERSAO:-8.4}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
RESTAURACOES=${RESTAURACOES_DIR:-/var/lib/unificar/restauracao}
HIGIENE=${UNIFICAR_HIGIENE:-/usr/local/lib/unificar/restaurar-higiene.sql}
[[ -f $HIGIENE ]] || HIGIENE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/restaurar-higiene.sql"
[[ -f $HIGIENE ]] || erro "não achei o restaurar-higiene.sql ($HIGIENE)"
# As chaves do Redis do app novo que uma restauração derruba (sob o
# REDIS_PREFIX): sessões e o índice de sessões por conta (nucleo/sessao.ts),
# o login pela metade à espera do 2FA, a anti-repetição do código TOTP
# (nucleo/totp.ts), o segredo de 2FA em configuração (nucleo/doisFatores.ts)
# e o número de migrações pendentes guardado para o aviso do topo
# (admin/migracoes.ts; no PHP ele morava na sessão e caía com ela).
# O bilhete da abertura de denúncia (parte c do RH) não mora no Redis desde
# a revisão 1: é assinado com uma chave da memória do Node, e o reinício do
# app aqui embaixo troca a chave — nenhum bilhete de antes vale depois.
REDIS_RESTAURACAO=('sess:*' 'user:*:sessions' 'pre2fa:*' 'totp:ultimo:*' '2fa:configurando:*' 'migracoes:pendentes')

inicio=$(date +%s)
carimbo=$(date +%Y%m%d-%H%M%S)
TEM_SYSTEMD=0
[[ -d /run/systemd/system ]] && TEM_SYSTEMD=1

# ---- 1. snapshot ----------------------------------------------------------------
msg "Snapshot $SNAP do repositório"
info=$(restic snapshots --host "$HOST_RESTIC" --tag unificar --json "$SNAP") || erro "não consegui ler o snapshot $SNAP"
id=$(jq -r '.[-1].short_id // empty' <<<"$info")
quando_iso=$(jq -r '.[-1].time // empty' <<<"$info")
[[ $id =~ ^[0-9a-f]{8,64}$ ]] || erro "nenhum snapshot encontrado para host=$HOST_RESTIC tag=unificar"
quando=$(TZ=America/Sao_Paulo date -d "$quando_iso" '+%d/%m/%Y %H:%M' 2>/dev/null || printf '%s' "${quando_iso:0:16}")
ok "snapshot $id de $quando (horário de São Paulo)"

install -d -m 0700 "$RESTAURACOES"
PASTA=$RESTAURACOES/$carimbo-$id
install -d -m 0700 "$PASTA"
msg "Restaurando o snapshot na pasta de trabalho (conferindo cada arquivo contra o hash)"
if [[ $SEM_ARQUIVOS -eq 1 ]]; then
    restic restore "$id" --target "$PASTA/snapshot" --include "$TRABALHO/banco" --verify >/dev/null
else
    restic restore "$id" --target "$PASTA/snapshot" --verify >/dev/null
fi
dump=$(find "$PASTA/snapshot" -path '*/banco/*.sql' -type f | head -1)
[[ -n $dump ]] || erro "o snapshot $id não tem banco/<db>.sql"
tail -n 1 "$dump" | grep -q '^-- Dump completed' || recusar "o dump do snapshot $id não termina com '-- Dump completed' (cortado): nada foi mudado."
if grep -qE '^(USE |CREATE DATABASE)' "$dump"; then
    recusar "o dump do snapshot $id tem USE/CREATE DATABASE: nada foi mudado."
fi
ok "dump de $(du -h "$dump" | cut -f1), íntegro"

# ---- 2. confirmação -------------------------------------------------------------
if [[ -z $CONFIRMACAO ]]; then
    [[ -t 0 ]] || recusar "sem terminal para confirmar: use --confirmar $DB_NOME"
    printf '\n\033[1;33mATENÇÃO:\033[0m o banco %s e %s serão SUBSTITUÍDOS pelo snapshot %s (%s).\n' \
        "$DB_NOME" "$([[ $SEM_ARQUIVOS -eq 1 ]] && echo 'nada mais' || echo 'uploads/ e storage/')" "$id" "$quando"
    printf 'O site fica fora do ar até o fim. Digite o nome do banco para confirmar: '
    read -r CONFIRMACAO
fi
[[ $CONFIRMACAO == "$DB_NOME" ]] || recusar "confirmação diferente do nome do banco: nada foi mudado."

# ---- 3. trava e serviços ---------------------------------------------------------
install -d -m 0700 "$TRABALHO"
exec 9>"$TRABALHO/.trava"
flock -n 9 || recusar "há um backup ou conferência em andamento (a mesma trava do unificar-backup): nada foi mudado."

PARADOS=()
parar() {
    local u
    if [[ $TEM_SYSTEMD -ne 1 ]]; then
        aviso "sem systemd: os serviços não foram parados (no VPS, o app novo, as tarefas, o cron.php e o PHP-FPM param aqui)"
        return 0
    fi
    for u in unificar-cron.timer $(systemctl list-units --plain --no-legend 'unificar-tarefa@*.timer' 2>/dev/null | awk '{print $1}') \
             unificar-webapp.service "php$PHP_VERSAO-fpm.service"; do
        if systemctl is-active --quiet "$u" 2>/dev/null; then
            systemctl stop "$u"
            PARADOS+=("$u")
        fi
    done
    # As rodadas em andamento terminam antes da carga (oneshot: o stop espera).
    for u in unificar-cron.service $(systemctl list-units --plain --no-legend 'unificar-tarefa@*.service' 2>/dev/null | awk '{print $1}'); do
        systemctl stop "$u" 2>/dev/null || true
    done
    ok "parados: ${PARADOS[*]:-nada estava no ar}"
}
# Depois que a carga começa não há volta: se algo falhar dali em diante, os
# serviços ficam PARADOS (religar o PHP e o Node num banco pela metade seria
# pior) e a saída diz como voltar o dump de segurança.
SEM_VOLTA=0
# shellcheck disable=SC2317  # chamada pelo trap
religar() {
    local u
    [[ $TEM_SYSTEMD -eq 1 && ${#PARADOS[@]} -gt 0 ]] || return 0
    if [[ $SEM_VOLTA -eq 1 ]]; then
        aviso "a restauração não terminou: ficaram PARADOS ${PARADOS[*]}. Confira, volte o dump de segurança se preciso e religue à mão."
        return 0
    fi
    for u in "${PARADOS[@]}"; do
        systemctl start "$u" || aviso "não consegui religar $u: systemctl status $u"
    done
    ok "religados: ${PARADOS[*]}"
}
trap religar EXIT
parar

# ---- 4. dump de segurança --------------------------------------------------------
SEGURANCA=$PASTA/seguranca-$DB_NOME.sql
msg "Dump de segurança do banco atual (antes de qualquer DROP TABLE)"
if ! mariadb-dump --single-transaction --quick --routines --triggers --events --hex-blob \
        --default-character-set=utf8mb4 --skip-dump-date "$DB_NOME" >"$SEGURANCA" \
    || ! tail -n 1 "$SEGURANCA" | grep -q '^-- Dump completed'; then
    rm -f -- "$SEGURANCA"
    recusar "o dump de segurança falhou: o banco NÃO foi tocado."
fi
chmod 0600 "$SEGURANCA"
ok "dump de segurança de $(du -h "$SEGURANCA" | cut -f1)"

# ---- 5. carga ---------------------------------------------------------------------
msg "Carregando o dump do snapshot $id em $DB_NOME"
SEM_VOLTA=1
t0=$(date +%s)
mariadb --default-character-set=utf8mb4 "$DB_NOME" <"$dump" \
    || erro "a carga falhou no meio: o banco pode estar parcial. Volte o dump de segurança: mariadb --default-character-set=utf8mb4 $DB_NOME < $SEGURANCA"
ok "carregado em $(( $(date +%s) - t0 )) s ($(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB_NOME' AND table_type = 'BASE TABLE'") tabelas)"

# ---- 6. arquivos ------------------------------------------------------------------
if [[ $SEM_ARQUIVOS -eq 0 ]]; then
    msg "uploads/ e storage/ como estavam no snapshot"
    for p in uploads storage; do
        if [[ -d $PASTA/snapshot$RAIZ/$p ]]; then
            install -d "$RAIZ/$p"
            # O que o backup não leva (cache, pacotes antigos, travas, temporários
            # dos logs) fica: sem --delete-excluded, o rsync não apaga excluído.
            rsync -a --delete --exclude '/cache/' --exclude '/backups/' --exclude '/cron*.lock' --exclude '/logs/*.tmp' \
                "$PASTA/snapshot$RAIZ/$p/" "$RAIZ/$p/"
            ok "$p/: $(find "$RAIZ/$p" -type f | wc -l) arquivos"
        else
            aviso "$p/ não está no snapshot: ficou como estava"
        fi
    done
    if [[ -x /usr/local/sbin/unificar-permissoes ]]; then
        /usr/local/sbin/unificar-permissoes >/dev/null && ok "donos e modos acertados (unificar-permissoes)"
    else
        aviso "unificar-permissoes não instalado: rode 'provisionar.sh --somente scripts' e depois 'unificar-permissoes'"
    fi
else
    ok "--sem-arquivos: uploads/ e storage/ ficaram como estavam"
fi

# ---- 7. higiene (a mesma do PHP) ---------------------------------------------------
msg "Higiene depois da carga (fila de e-mail: $FILA)"
resultado=$(mariadb --default-character-set=utf8mb4 -N -B "$DB_NOME" <<SQL
SET @pacote = '$id';
SET @quando = '$quando';
SET @modo_fila = '$FILA';
SOURCE $HIGIENE;
SQL
) || erro "a higiene falhou: rode à mão (README, 'Restauração de verdade') antes de religar"
read -r _modo canceladas apagadas mantidas resets tentativas epoca <<<"$(tail -1 <<<"$resultado")"
ok "fila: $canceladas cancelada(s), $apagadas apagada(s), $mantidas mantida(s); password_resets: $resets; login_attempts: $tentativas; época de sessão: $epoca"

# ---- 8. Redis do app novo -----------------------------------------------------------
limpar_redis() {
    if [[ ! -f $WEBAPP_ENV ]]; then
        ok "sem $WEBAPP_ENV: o app novo não está instalado (nada no Redis)"
        return 0
    fi
    local url prefixo senha host porta total=0 n p
    url=$(valor_env_simples "$WEBAPP_ENV" REDIS_URL)
    prefixo=$(valor_env_simples "$WEBAPP_ENV" REDIS_PREFIX)
    if [[ ! $url =~ ^redis://(:([A-Za-z0-9]+)@)?([A-Za-z0-9.-]+):([0-9]+)/?$ ]]; then
        aviso "REDIS_URL do webapp.env fora do formato esperado: limpe as sessões à mão (README)"
        return 0
    fi
    senha=${BASH_REMATCH[2]}
    host=${BASH_REMATCH[3]}
    porta=${BASH_REMATCH[4]}
    [[ -n $prefixo && $prefixo =~ ^[A-Za-z0-9:_-]+$ ]] || { aviso "REDIS_PREFIX vazio ou estranho: o Redis não foi limpo"; return 0; }
    local lista=$PASTA/redis-chaves
    # A senha vai pelo ambiente (nunca por argumento); sem senha na URL, nem
    # o REDISCLI_AUTH (vazio, o redis-cli mandaria um AUTH que o Redis recusa).
    local cli=(env)
    [[ -n $senha ]] && cli+=("REDISCLI_AUTH=$senha")
    cli+=(redis-cli -h "$host" -p "$porta")
    for p in "${REDIS_RESTAURACAO[@]}"; do
        "${cli[@]}" --scan --pattern "$prefixo$p" >"$lista" \
            || { aviso "não consegui ler o Redis ($host:$porta): limpe as sessões à mão (README)"; return 0; }
        n=$(wc -l <"$lista")
        if [[ $n -gt 0 ]]; then
            xargs -r -d '\n' -n 500 "${cli[@]}" DEL <"$lista" >/dev/null
        fi
        total=$((total + n))
    done
    rm -f -- "$lista"
    ok "Redis do app novo: $total chave(s) de sessão e de 2FA apagadas (prefixo do webapp.env)"
}
# O valor de uma chave num arquivo CHAVE=valor (sem expansão, aspas tiradas).
valor_env_simples() {
    local v
    v=$(sed -n "s/^$2=//p" "$1" | tail -1)
    v=${v#\"}; v=${v%\"}
    printf '%s' "$v"
}
# As migrações do banco restaurado × as da versão publicada (passo 7; o
# comparaMigracoes do PHP). Só avisa.
comparar_migracoes "$DB_NOME" "$([[ -f $WEBAPP_ENV ]] && valor_env_simples "$WEBAPP_ENV" MIGRACOES_DIR)"
limpar_redis

# ---- 9. fim ---------------------------------------------------------------------------
SEM_VOLTA=0
religar
PARADOS=()
duracao=$(( $(date +%s) - inicio ))
printf '\n\033[32mRESTAURADO\033[0m: snapshot %s em %d s.\n' "$id" "$duracao"
printf '    O dump de segurança e o snapshot restaurado estão em %s (root, 0700):\n' "$PASTA"
printf '    CÓPIAS COMPLETAS dos dados — confira o sistema e apague: rm -rf %s\n' "$PASTA"
