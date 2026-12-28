#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — backup para fora da máquina (restic)
#
#  Instalado como /usr/local/sbin/unificar-backup. Chamado todo dia pelo
#  unificar-backup.timer e toda semana (com --conferir) pelo
#  unificar-restic-check.timer. Roda como root.
#
#      unificar-backup              # backup + retenção (o que o timer faz)
#      unificar-backup --conferir   # restic check, lendo uma fatia dos dados
#      unificar-backup --listar     # snapshots existentes
#      unificar-backup --dump-publicar  # só o dump do banco, 0600, antes de
#                                   # publicar no modo sem PHP (o publicar.sh
#                                   # chama pelo sudo; virada.md V19)
#
#  O QUE ENTRA EM CADA SNAPSHOT (um snapshot = um momento coerente):
#    banco/<DB>.sql            mariadb-dump --single-transaction --routines
#                              --triggers --events (sem CREATE DATABASE/USE:
#                              restaurar em outro banco não pode, nem por
#                              engano, escrever no banco de produção)
#    banco/contagens-*.tsv     linhas por tabela ANTES e DEPOIS do dump — é o
#                              que o restaurar-ensaio.sh usa para conferir
#    <RAIZ>/uploads            anexos e imagens
#    <RAIZ>/storage            anexos privados e logs, SEM cache/ e backups/
#    <BASE>/portal-config      config.php: a app.key decifra a senha do SMTP
#                              guardada no banco; sem ela, o backup volta
#                              "quase inteiro"
#
#  Por que pastas e não um .tar: o restic guarda arquivo por arquivo, com
#  deduplicação. Um anexo de 5 MB que não mudou não é enviado de novo, e dá
#  para restaurar UM atestado sem baixar tudo. Um tar diário seria um arquivo
#  novo por dia, regravado em disco local antes de subir (o dobro do espaço),
#  e só restaurável inteiro. O restic também guarda dono e modo de cada
#  arquivo, que é o que o tar traria a mais.
#
#  O que NÃO entra: <BASE>/backups (pacotes do backup interno do sistema — o
#  mesmo banco, de novo) e o /etc/unificar/unificar.env (tem a chave do
#  repositório: guardá-lo dentro do próprio repositório seria trancar a chave
#  dentro do cofre). Este fica no cofre de senhas da TI. Pelo mesmo motivo, o
#  /etc/unificar/webapp.env do app novo (APP_KEY, que decifra as senhas
#  guardadas no banco, e SESSION_SECRET) também NÃO entra: ele vive no cofre
#  junto com o unificar.env (no modo sem PHP é a cópia de lá que restaura a
#  APP_KEY; o config.php do PHP segue no snapshot até a limpeza de D+1).
#  Os anexos do canal de denúncias (storage/uploads/rh/complaints) entram
#  como estão, sem cifra própria: a cópia externa é cifrada pelo restic, o
#  dump e os arquivos de trabalho são 0600/0700 do root, e a retenção é a de
#  baixo (DR218: prazo curto para as cópias com as denúncias, a confirmar
#  pelo dono; webapp/docs/virada.md DV19).
#
#  Retenção: 7 diários, 4 semanais, 12 mensais (restic forget --prune).
#  Comprovante: ao terminar bem o envio, grava BACKUP_COMPROVANTE (padrão
#  /var/lib/unificar/backup-comprovante/ultimo.json, 0644) só com a hora de
#  término e o id curto do snapshot — {"fim":"AAAA-MM-DD hh:mm:ss",
#  "snapshot":"<hex>"}. A limpeza diária do app novo só apaga diante do
#  comprovante do dia (webapp/docs/porte-nucleo.md §4.2): é a ordem "backup
#  antes da limpeza" que o cron.php garantia por rodar tudo num processo só.
#  Estado para a tela de status (decisão DA1, webapp/docs/porte-administracao.md
#  AD106): ao lado do comprovante, BACKUP_ESTADO (padrão estado.json na mesma
#  pasta, 0644) com o último backup (término, id curto do snapshot, tamanho
#  do dump, arquivos no snapshot, bytes acrescentados ao repositório) e a
#  última conferência (--conferir: término e resultado); o restaurar-ensaio.sh
#  acrescenta o último ensaio. Só números, datas e o id curto. O app novo só
#  LÊ esse arquivo; nem ele nem o PHP têm escrita nesta pasta.
#  Monitoramento: se MONITOR_URL estiver no .env, chama a URL ao terminar bem
#  e URL/fail quando falha (convenção do healthchecks). Só o resultado vai —
#  nenhum dado, nenhum trecho de log.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

MODO=backup
case ${1:-} in
    "") ;;
    --conferir) MODO=conferir ;;
    --listar) MODO=listar ;;
    --dump-publicar) MODO=dump-publicar ;;
    -h|--help) sed -n '4,13p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
    *) erro "opção desconhecida: $1" ;;
esac

[[ $EUID -eq 0 ]] || erro "rode como root."
# Todo arquivo que este script grava (o dump, as contagens, a saída do
# restic) nasce 0600/0700 do root, qualquer que seja a umask de quem chamou.
umask 077
carregar_env "$ENV_ARQ"

BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
TRABALHO=${BACKUP_TRABALHO:-/var/lib/unificar/backup-trabalho}

# --dump-publicar (modo sem PHP; virada.md V19): o dump do banco antes de uma
# publicação, no lugar do scripts/backup.php do PHP. Só o banco, num arquivo
# 0600 do root numa pasta 0700 do root em <BACKUPS_DIR>/antes-de-publicar;
# ficam os 5 mais novos. Não usa o restic (a cópia externa é a do backup
# diário). Sai com 0 só com o dump inteiro (a linha final do mariadb-dump).
if [[ $MODO == dump-publicar ]]; then
    : "${DB_NOME:?DB_NOME vazio no $ENV_ARQ}"
    DUMPS=${BACKUPS_DIR:-$BASE/backups}/antes-de-publicar
    [[ ! -L $DUMPS ]] || erro "$DUMPS é um link simbólico: recusando."
    install -d -o root -g root -m 0700 "$DUMPS"
    arq=$DUMPS/$(date '+%Y%m%d-%H%M%S').sql
    msg "Dump do banco $DB_NOME antes de publicar"
    mariadb-dump --single-transaction --quick --routines --triggers --events \
        --hex-blob --default-character-set=utf8mb4 --skip-dump-date "$DB_NOME" >"$arq.parcial" \
        || { rm -f -- "$arq.parcial"; erro "o mariadb-dump falhou: nada foi publicado."; }
    tail -n 1 "$arq.parcial" | grep -q '^-- Dump completed' \
        || { rm -f -- "$arq.parcial"; erro "o dump não terminou (falta a linha final '-- Dump completed')"; }
    mv -f -- "$arq.parcial" "$arq"
    chmod 0600 "$arq"
    # Os 5 mais novos ficam (o nome é a data: a ordem do ls é a do tempo).
    find "$DUMPS" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | sort -r | tail -n +6 \
        | while read -r velho; do rm -f -- "${DUMPS:?}/$velho"; done
    ok "dump de $(du -h "$arq" | cut -f1) em $arq (0600, root)"
    exit 0
fi

COMPROVANTE=${BACKUP_COMPROVANTE:-/var/lib/unificar/backup-comprovante/ultimo.json}
ESTADO=${BACKUP_ESTADO:-$(dirname -- "$COMPROVANTE")/estado.json}
export RESTIC_CACHE_DIR=${RESTIC_CACHE_DIR:-/var/cache/unificar-restic}
: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY vazio no $ENV_ARQ}"
: "${RESTIC_PASSWORD_FILE:?RESTIC_PASSWORD_FILE vazio no $ENV_ARQ}"
: "${DB_NOME:?DB_NOME vazio no $ENV_ARQ}"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
[[ -n ${AWS_ACCESS_KEY_ID:-} ]] && export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
[[ -n ${AWS_DEFAULT_REGION:-} ]] && export AWS_DEFAULT_REGION
HOST_RESTIC=${RESTIC_HOST:-unificar}
[[ -r $RESTIC_PASSWORD_FILE ]] || erro "não consigo ler $RESTIC_PASSWORD_FILE"

# A trava mora na pasta de trabalho, e não em /run/lock: sob o
# ProtectSystem=strict da unit, /run é somente leitura para este processo.
install -d -m 0700 "$TRABALHO" "$RESTIC_CACHE_DIR"
exec 9>"$TRABALHO/.trava"
# O backup não espera: se outro está rodando, este sai (e o monitoramento
# acusa). A conferência de domingo ESPERA até 2 h: cair justo na hora de um
# backup demorado não é falha do repositório, e um "falhou" falso toda vez
# que os dois se encostam ensina a ignorar o alarme.
if [[ $MODO == conferir ]]; then
    flock -w 7200 9 || erro "esperei 2 h por outro backup ou conferência e ele não terminou."
else
    flock -n 9 || erro "já há um backup ou conferência em andamento."
fi

# avisar SUFIXO — o ping do monitoramento. Nunca derruba o backup: um
# monitoramento fora do ar não pode virar "backup falhou".
avisar() {
    [[ -n ${MONITOR_URL:-} ]] || return 0
    curl -fsS -m 10 --retry 3 -o /dev/null "${MONITOR_URL%/}$1" || aviso "o ping de monitoramento falhou"
}
# Na saída, com sucesso ou não: apaga o dump local (tem o banco inteiro) e,
# se algo falhou — inclusive por erro(), que sai sem passar por ERR —, avisa
# o monitoramento.
CONFERINDO=0
final() {
    local cod=$?
    [[ -n ${TRABALHO:-} ]] && rm -rf -- "${TRABALHO:?}/banco" "${TRABALHO:?}/restic-saida.json"
    # A conferência que chegou a rodar e falhou fica registrada para a tela.
    if [[ $CONFERINDO -eq 1 && $cod -ne 0 ]]; then
        escrever_estado_backup "$ESTADO" conferencia \
            "{\"fim\":\"$(TZ=America/Sao_Paulo date '+%F %T')\",\"ok\":false}"
    fi
    if [[ $cod -ne 0 ]]; then
        avisar /fail
        printf '\033[1;31mERRO:\033[0m o %s terminou com código %s\n' "$MODO" "$cod" >&2
    fi
}
trap final EXIT

if [[ $MODO == listar ]]; then
    restic snapshots --host "$HOST_RESTIC" --tag unificar
    exit 0
fi

if [[ $MODO == conferir ]]; then
    # Estrutura do repositório inteira + LEITURA de uma fatia sorteada dos
    # dados. Toda semana uma fatia diferente: em poucos meses tudo foi lido.
    msg "restic check (estrutura + 8% dos dados, sorteados)"
    CONFERINDO=1
    restic check --read-data-subset=8%
    CONFERINDO=0
    ok "repositório íntegro"
    escrever_estado_backup "$ESTADO" conferencia "{\"fim\":\"$(TZ=America/Sao_Paulo date '+%F %T')\",\"ok\":true}"
    avisar ""
    exit 0
fi

# ---- backup -----------------------------------------------------------------------
rm -rf -- "${TRABALHO:?}/banco"
install -d -m 0700 "$TRABALHO/banco"

# Repositório novo: inicializa uma vez (o provisionar.sh também faz isso).
if ! restic cat config >/dev/null 2>&1; then
    msg "Inicializando o repositório restic em $RESTIC_REPOSITORY"
    restic init
fi

# contagens ARQUIVO — linhas por tabela, exatas (COUNT(*), não a estimativa
# do information_schema, que no InnoDB erra por dezenas de por cento).
#
# Uma contagem que falha não pode virar um campo vazio em silêncio: o
# restaurar-ensaio.sh só descobriria meses depois, no dia do ensaio. Cada
# número é conferido aqui, e o backup inteiro falha se faltar um.
contagens() {
    local t n
    mariadb -N -B -e "SELECT table_name FROM information_schema.tables
                      WHERE table_schema = '$(escapar_sql "$DB_NOME")' AND table_type = 'BASE TABLE'
                      ORDER BY table_name" | while read -r t; do
        n=$(mariadb -N -B -e "SELECT COUNT(*) FROM \`${t//\`/\`\`}\`" "$DB_NOME" </dev/null) \
            || erro "não consegui contar as linhas de $t"
        [[ $n =~ ^[0-9]+$ ]] || erro "contagem inválida para $t: '$n'"
        printf '%s\t%s\n' "$t" "$n"
    done >"$1"
    [[ -s $1 ]] || erro "nenhuma tabela encontrada em $DB_NOME (banco vazio ou sem permissão?)"
}

msg "Contando linhas (antes do dump)"
contagens "$TRABALHO/banco/contagens-antes.tsv"

# root fala com o banco pelo socket, autenticado pelo usuário do sistema
# (unix_socket): nenhuma senha guardada em arquivo para o backup funcionar.
msg "Dump do banco $DB_NOME"
mariadb-dump --single-transaction --quick --routines --triggers --events \
    --hex-blob --default-character-set=utf8mb4 --skip-dump-date \
    "$DB_NOME" >"$TRABALHO/banco/$DB_NOME.sql"
# O mariadb-dump só escreve a última linha quando termina BEM. Sem ela, o
# arquivo pode estar truncado (disco cheio, conexão caída) e ainda assim ter
# saído com código 0 por algum caminho estranho: não sobe.
tail -n 1 "$TRABALHO/banco/$DB_NOME.sql" | grep -q '^-- Dump completed' \
    || erro "o dump não terminou (falta a linha final '-- Dump completed')"

contagens "$TRABALHO/banco/contagens-depois.tsv"
printf 'banco=%s\nem=%s\nservidor=%s\n' "$DB_NOME" "$(date '+%F %T %z')" "$(mariadb -N -B -e 'SELECT VERSION()')" \
    >"$TRABALHO/banco/LEIA-ME.txt"
chmod 0600 "$TRABALHO/banco/$DB_NOME.sql" "$TRABALHO/banco/contagens-antes.tsv" "$TRABALHO/banco/contagens-depois.tsv"
ok "dump de $(du -h "$TRABALHO/banco/$DB_NOME.sql" | cut -f1) (0600) e $(wc -l <"$TRABALHO/banco/contagens-antes.tsv") tabelas contadas"

caminhos=("$TRABALHO/banco")
for p in "$RAIZ/uploads" "$RAIZ/storage" "$CONFIG_DIR"; do
    if [[ -d $p ]]; then caminhos+=("$p"); else aviso "pasta não existe, fica de fora: $p"; fi
done
# O webapp.env (APP_KEY e SESSION_SECRET do app novo) nunca entra: vive no
# cofre de senhas, como o unificar.env (virada.md V20). A linha de aviso
# lembra disso a cada backup no modo sem PHP, em que a APP_KEY do webapp.env é
# a única cópia viva da chave fora do config.php do PHP.
if modo_sem_php "$ENV_ARQ"; then
    aviso "modo sem PHP: o /etc/unificar/webapp.env (APP_KEY, SESSION_SECRET) NÃO vai na cópia externa — a cópia dele é a do cofre de senhas (junto com o unificar.env)."
fi

msg "Enviando para o restic ($RESTIC_REPOSITORY)"
# --json --quiet: só o resumo final, numa linha JSON (o id do snapshot, os
# arquivos e os bytes acrescentados), lido pelo comprovante e pelo estado.
# A área de espera dos anexos do canal de denúncias do RH (parte c, revisão 1,
# seg1-04) fica de fora: ali o arquivo ainda tem o ctime do envio (o restic
# guarda o ctime); na hora seguinte o passo canal da rh-rotina o muda para a
# complaints/, já com as datas da hora cheia, e é de lá que ele entra.
restic backup --json --quiet --host "$HOST_RESTIC" --tag unificar \
    --exclude "$RAIZ/storage/uploads/rh/complaints/.espera" \
    --exclude "$RAIZ/storage/cache" \
    --exclude "$RAIZ/storage/backups" \
    --exclude "$RAIZ/storage/cron*.lock" \
    --exclude "$RAIZ/storage/logs/*.tmp" \
    "${caminhos[@]}" >"$TRABALHO/restic-saida.json"
resumo=$(jq -c 'select(.message_type == "summary")' "$TRABALHO/restic-saida.json" | tail -1)
[[ -n $resumo ]] || erro "o restic não devolveu o resumo do backup"
snapshot=$(jq -r '.snapshot_id // empty' <<<"$resumo" | cut -c1-8)
arquivos=$(jq -r '.total_files_processed // 0' <<<"$resumo")
adicionados=$(jq -r '.data_added // 0' <<<"$resumo")
printf '    snapshot %s saved\n' "$snapshot"
printf '    Added to the repository: %s bytes (%s arquivos novos, %s alterados, %s sem mudança)\n' "$adicionados" \
    "$(jq -r '.files_new // 0' <<<"$resumo")" "$(jq -r '.files_changed // 0' <<<"$resumo")" "$(jq -r '.files_unmodified // 0' <<<"$resumo")"

# escrever_comprovante SNAPSHOT — o comprovante do backup do dia, por troca
# de nome (a limpeza nunca lê um arquivo pela metade). Um comprovante que
# não grava NÃO derruba o backup (os dados já estão no repositório): a
# limpeza do dia é que fica recusada, e avisa.
escrever_comprovante() {
    local snap=$1 dir tmp
    dir=$(dirname -- "$COMPROVANTE")
    if [[ ! $snap =~ ^[0-9a-f]{8,64}$ ]]; then
        aviso "não achei o id do snapshot na saída do restic: comprovante do backup do dia NÃO gravado (a limpeza de hoje será recusada)."
        return 0
    fi
    if [[ ! -d $dir ]] || ! tmp=$(mktemp "$dir/.comprovante.XXXXXX" 2>/dev/null); then
        aviso "não consegui gravar em $dir: comprovante do backup do dia NÃO gravado (a limpeza de hoje será recusada; 'provisionar.sh --somente systemd' cria a pasta)."
        return 0
    fi
    printf '{"fim":"%s","snapshot":"%s"}\n' "$(TZ=America/Sao_Paulo date '+%F %T')" "$snap" >"$tmp"
    chmod 0644 "$tmp"
    mv -f -- "$tmp" "$COMPROVANTE"
    ok "comprovante do backup do dia: $COMPROVANTE (snapshot $snap)"
}
escrever_comprovante "$snapshot"

# O estado da tela de status (AD106): o mesmo snapshot, o tamanho do dump,
# os arquivos do snapshot e os bytes que subiram desta vez.
if [[ $snapshot =~ ^[0-9a-f]{8,64}$ && $arquivos =~ ^[0-9]+$ && $adicionados =~ ^[0-9]+$ ]]; then
    escrever_estado_backup "$ESTADO" backup "$(printf '{"fim":"%s","snapshot":"%s","bytesBanco":%s,"arquivos":%s,"bytesAdicionados":%s}' \
        "$(TZ=America/Sao_Paulo date '+%F %T')" "$snapshot" "$(stat -c %s "$TRABALHO/banco/$DB_NOME.sql")" "$arquivos" "$adicionados")"
fi

msg "Retenção: 7 diários, 4 semanais, 12 mensais"
restic forget --host "$HOST_RESTIC" --tag unificar --group-by host,tags \
    --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune

ok "backup concluído"
avisar ""
