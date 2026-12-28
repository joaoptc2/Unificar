#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — ensaio de restauração do backup restic
#
#  Instalado como /usr/local/sbin/unificar-restaurar-ensaio. Roda como root.
#
#      unificar-restaurar-ensaio                    # último snapshot
#      unificar-restaurar-ensaio --snapshot 1a2b3c4d
#      unificar-restaurar-ensaio --manter           # não apaga o ensaio no fim
#
#  Opções: --snapshot ID  --banco NOME  --pasta DIR  --manter
#
#  Restaura num banco e numa pasta DE ENSAIO — nunca no banco nem na pasta de
#  produção — e confere:
#    - todas as tabelas do dump voltaram;
#    - as linhas de cada tabela batem com as contadas na hora do backup. Para
#      tabela que mudou DURANTE o dump (contagem antes ≠ depois), aceita-se
#      qualquer valor entre as duas: o dump é um retrato coerente tirado no
#      meio desse intervalo;
#    - a quantidade de arquivos restaurados bate com a do snapshot;
#    - o config.php voltou e é PHP válido (no modo sem PHP: a APP_KEY do
#      webapp.env é a app.key dele — virada.md V20).
#
#  Backup que nunca foi restaurado é esperança, não backup: rode uma vez por
#  mês (README, "Restauração") e anote o tempo que levou — é o seu RTO real.
#  O resultado (término, conferido ou não, duração) vai para o estado.json da
#  tela de status do backup (BACKUP_ESTADO, ao lado do comprovante; decisão
#  DA1 de webapp/docs/porte-administracao.md, AD106): só datas e números.
#
#  LGPD: o ensaio é uma CÓPIA COMPLETA dos dados de saúde e de RH. Por isso
#  tudo é apagado no fim (banco e pasta), a menos que --manter seja pedido; e
#  com --manter, apague assim que terminar de olhar.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

SNAP=latest
BANCO=unificar_restauro_ensaio
PASTA=""
MANTER=0
while [[ $# -gt 0 ]]; do
    case $1 in
        --snapshot) SNAP=${2:?}; shift 2 ;;
        --banco) BANCO=${2:?}; shift 2 ;;
        --pasta) PASTA=${2:?}; shift 2 ;;
        --manter) MANTER=1; shift ;;
        -h|--help) sed -n '4,12p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || erro "rode como root."
carregar_env "$ENV_ARQ"
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}" "${DB_NOME:?}"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
export RESTIC_CACHE_DIR=${RESTIC_CACHE_DIR:-/var/cache/unificar-restic}
[[ -n ${AWS_ACCESS_KEY_ID:-} ]] && export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
[[ -n ${AWS_DEFAULT_REGION:-} ]] && export AWS_DEFAULT_REGION
HOST_RESTIC=${RESTIC_HOST:-unificar}
BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
PHP_BIN=${PHP_BIN:-/usr/bin/php}
COMPROVANTE=${BACKUP_COMPROVANTE:-/var/lib/unificar/backup-comprovante/ultimo.json}
ESTADO=${BACKUP_ESTADO:-$(dirname -- "$COMPROVANTE")/estado.json}

# A trava contra o pior engano possível: restaurar POR CIMA da produção.
[[ $BANCO =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "nome de banco inválido: $BANCO"
[[ $BANCO != "$DB_NOME" ]] || erro "o banco de ensaio não pode ser o de produção ($DB_NOME)."
[[ $BANCO == *ensaio* || $BANCO == *restauro* ]] || erro "o banco de ensaio precisa ter 'ensaio' ou 'restauro' no nome (é ele que será APAGADO e recriado)."
PASTA=${PASTA:-/var/lib/unificar/restauro-ensaio}
case $(realpath -m "$PASTA") in
    "$(realpath -m "$BASE")"|"$(realpath -m "$BASE")"/*|/|/srv|/var|/var/lib) erro "pasta de ensaio perigosa: $PASTA" ;;
esac

inicio=$(date +%s)
FALHAS=0
ENSAIOU=0
falha() { FALHAS=$((FALHAS + 1)); printf '    \033[31mFALHA\033[0m %s\n' "$*"; }

# shellcheck disable=SC2317  # chamada pelo trap
limpar() {
    local cod=$?
    # Um ensaio que chegou ao snapshot fica registrado para a tela de status,
    # conferido ou não (um erro no meio também é resultado).
    if [[ $ENSAIOU -eq 1 ]]; then
        local ok_json=false
        [[ $cod -eq 0 && $FALHAS -eq 0 ]] && ok_json=true
        escrever_estado_backup "$ESTADO" ensaio "$(printf '{"fim":"%s","ok":%s,"segundos":%d}' \
            "$(TZ=America/Sao_Paulo date '+%F %T')" "$ok_json" "$(( $(date +%s) - inicio ))")"
    fi
    if [[ $MANTER -eq 1 ]]; then
        aviso "ensaio MANTIDO: banco $BANCO e pasta $PASTA têm dados reais. Apague assim que terminar:"
        aviso "  mariadb -e 'DROP DATABASE \`$BANCO\`'; rm -rf '$PASTA'"
        return
    fi
    mariadb -e "DROP DATABASE IF EXISTS \`$BANCO\`" || true
    rm -rf -- "${PASTA:?}"
}
trap limpar EXIT

# ---- 1. snapshot ----------------------------------------------------------------
msg "Snapshot $SNAP do repositório $RESTIC_REPOSITORY"
info=$(restic snapshots --host "$HOST_RESTIC" --tag unificar --json "$SNAP") || erro "não consegui ler o snapshot $SNAP"
id=$(jq -r '.[-1].short_id // empty' <<<"$info")
quando=$(jq -r '.[-1].time // empty' <<<"$info")
[[ -n $id ]] || erro "nenhum snapshot encontrado para host=$HOST_RESTIC tag=unificar"
ok "snapshot $id de $quando"
ENSAIOU=1

# ---- 2. arquivos ------------------------------------------------------------------
rm -rf -- "${PASTA:?}"
install -d -m 0700 "$PASTA"
msg "Restaurando os arquivos em $PASTA"
# --verify: depois de gravar, o restic LÊ de volta cada arquivo restaurado e
# confere o conteúdo com o hash guardado no snapshot. Sem isso, a conferência
# abaixo só contaria arquivos — um arquivo corrompido no caminho passaria.
restic restore "$id" --target "$PASTA" --verify >/dev/null
ok "conteúdo de cada arquivo conferido contra o hash do snapshot (restic restore --verify)"
# Só arquivos: o "total_file_count" do restic stats soma as pastas também.
esperado=$(restic ls "$id" --json | jq -c 'select(.struct_type == "node" and .type == "file")' | wc -l)
obtido=$(find "$PASTA" -type f | wc -l)
if [[ $obtido -eq $esperado ]]; then
    ok "$obtido arquivos restaurados (o snapshot tem $esperado)"
else
    falha "$obtido arquivos restaurados, mas o snapshot tem $esperado"
fi

dump=$(find "$PASTA" -path '*/banco/*.sql' -type f | head -1)
antes=$(find "$PASTA" -path '*/banco/contagens-antes.tsv' -type f | head -1)
depois=$(find "$PASTA" -path '*/banco/contagens-depois.tsv' -type f | head -1)
[[ -n $dump && -n $antes && -n $depois ]] || erro "o snapshot não tem banco/<db>.sql e as contagens"
# A mesma trava do backup.sh, do lado de cá: um dump sem a linha final foi
# cortado no meio e restauraria um banco pela metade sem erro nenhum.
if tail -n 1 "$dump" | grep -q '^-- Dump completed'; then
    ok "o dump termina com '-- Dump completed' (não foi cortado)"
else
    falha "o dump não termina com '-- Dump completed': está truncado"
fi

cfg=$PASTA$CONFIG_DIR/config.php
if modo_sem_php "$ENV_ARQ"; then
    # Sem o PHP (V20): o que importa é a APP_KEY do webapp.env (a cópia do
    # cofre; o webapp.env não vai no snapshot) decifrar o que o banco
    # restaurado guarda — é a mesma app.key do config.php que voltou. Sem o
    # PHP para ler o config.php, a conferência é pelo texto da linha da chave.
    wenv=${WEBAPP_ENV:-/etc/unificar/webapp.env}
    chave_env=$(valor_env_arquivo "$wenv" APP_KEY)
    if [[ -z $chave_env ]]; then
        falha "APP_KEY vazio ou $wenv ilegível: sem a chave, as senhas guardadas no banco restaurado não se decifram"
    elif [[ -f $cfg ]] && grep -qF -- "$chave_env" "$cfg"; then
        ok "APP_KEY do webapp.env é a app.key do config.php que voltou no snapshot"
    elif [[ -f $cfg ]]; then
        falha "APP_KEY do webapp.env NÃO é a app.key do config.php do snapshot (as senhas do banco não se decifram)"
    else
        falha "config.php ausente no snapshot ($cfg): sem a app.key de referência"
    fi
elif [[ -f $cfg ]] && "$PHP_BIN" -l "$cfg" >/dev/null 2>&1; then
    ok "config.php voltou e é PHP válido"
else
    falha "config.php ausente ou inválido no snapshot ($cfg)"
fi
for p in uploads storage; do
    if [[ -d $PASTA$RAIZ/$p ]]; then ok "$p/ voltou ($(find "$PASTA$RAIZ/$p" -type f | wc -l) arquivos)"; else falha "$p/ não está no snapshot"; fi
done

# ---- 3. banco ---------------------------------------------------------------------
# Segunda trava: um dump com CREATE DATABASE/USE escreveria no banco que ELE
# nomeia, não no de ensaio. O backup.sh não gera isso; se aparecer, recusa.
if grep -qE '^(USE |CREATE DATABASE)' "$dump"; then
    erro "o dump tem USE/CREATE DATABASE: restaurá-lo poderia escrever na produção. Recusado."
fi
msg "Importando o dump em $BANCO ($(du -h "$dump" | cut -f1))"
mariadb -e "DROP DATABASE IF EXISTS \`$BANCO\`; CREATE DATABASE \`$BANCO\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
t0=$(date +%s)
mariadb --default-character-set=utf8mb4 "$BANCO" <"$dump"
ok "importado em $(( $(date +%s) - t0 )) s"

# ---- 4. contagens -----------------------------------------------------------------
msg "Conferindo tabela por tabela"
declare -A ANTES DEPOIS
while IFS=$'\t' read -r t n; do ANTES[$t]=$n; done <"$antes"
while IFS=$'\t' read -r t n; do DEPOIS[$t]=$n; done <"$depois"
tabelas=0 iguais=0 intervalo=0
for t in "${!ANTES[@]}"; do
    tabelas=$((tabelas + 1))
    a=${ANTES[$t]}; d=${DEPOIS[$t]:-${ANTES[$t]}}
    if ! r=$(mariadb -N -B -e "SELECT COUNT(*) FROM \`${t//\`/\`\`}\`" "$BANCO" 2>/dev/null); then
        falha "tabela $t não voltou"
        continue
    fi
    lo=$(( a < d ? a : d )); hi=$(( a > d ? a : d ))
    if [[ $a -eq $d && $r -eq $a ]]; then
        iguais=$((iguais + 1))
    elif [[ $r -ge $lo && $r -le $hi ]]; then
        intervalo=$((intervalo + 1))
        printf '    ~  %-40s %s (mudou durante o dump: %s → %s)\n' "$t" "$r" "$a" "$d"
    else
        falha "$t: $r linhas restauradas, esperado $a${d:+ (depois: $d)}"
    fi
done
extras=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$BANCO' AND table_type='BASE TABLE'")
ok "$tabelas tabelas no backup: $iguais idênticas, $intervalo dentro do intervalo do dump; $extras tabelas no banco restaurado"
[[ $extras -eq $tabelas ]] || falha "o banco restaurado tem $extras tabelas, o backup contou $tabelas"

# ---- 5. resultado -----------------------------------------------------------------
duracao=$(( $(date +%s) - inicio ))
echo
if [[ $FALHAS -eq 0 ]]; then
    printf '\033[32mRESTAURAÇÃO CONFERIDA\033[0m: snapshot %s (%s) em %d s\n' "$id" "$quando" "$duracao"
    exit 0
fi
printf '\033[31m%d conferência(s) FALHARAM\033[0m no snapshot %s\n' "$FALHAS" "$id"
exit 1
