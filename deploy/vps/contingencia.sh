#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — a contingência R2 ("volta ao retrato"), só até a
#  manhã de D+1 (webapp/docs/migracao-total.md §8.12; virada.md §8, V34–V36)
#
#  Instalado pelo provisionar.sh como /usr/local/sbin/unificar-contingencia.
#  Roda como root. NADA aqui grava sem --aplicar: sem ela, cada subcomando só
#  mostra o que faria, com contagens. Saída SÓ com contagens — nunca nome,
#  e-mail, protocolo, chave, assunto ou caminho de anexo. Nada vai ao log, ao
#  journal nem à auditoria (o canal de denúncias não audita, por desenho).
#
#      unificar-contingencia guardar [--retrato DIR] [--aplicar] [--de-novo]
#          passo 3, NO BANCO DE DEPOIS DO D (o Node já parado): (a) o dump do
#          banco inteiro; (b) À PARTE, as denúncias e as mensagens do canal
#          criadas depois do D (pelos ids anotados no retrato) e os anexos
#          delas; (c) a lista do que redigitar (da audit_log: só ids,
#          módulo, ação e entidade) e a das mensagens da fila que o Node já
#          enviou; e quantos avisos as rotinas do Node deram, por módulo
#      unificar-contingencia fila [--retrato DIR] [--aplicar]
#          passo 6, NO BANCO RESTAURADO, antes de religar o timer do PHP:
#          marca como enviadas as mensagens que o Node já enviou (por id); as
#          pendentes de antes do D continuam pendentes. As marcas de
#          deduplicação das rotinas NÃO são copiadas (virada.md DV40): só o
#          aviso de quantos avisos podem sair de novo
#      unificar-contingencia canal [--retrato DIR] [--aplicar]
#          passo 7, NO BANCO RESTAURADO: reinsere as denúncias e as mensagens
#          copiadas com o mesmo protocolo e o mesmo resumo da chave, numa
#          transação só, devolve os anexos à pasta, recria para a comissão
#          um aviso por denúncia e por mensagem do denunciante reinserida (o
#          formato do PHP, com a hora cheia) e DESTRÓI a cópia do passo 3 (b)
#
#  Onde grava: <retrato>/r2/ (0700 do root, arquivos 0600) — o retrato é a
#  pasta mais nova de <BACKUPS_DIR>/virada/ com o RETRATO.txt (unificar-virada
#  retrato), fora da cópia externa; a cópia do canal fica em <retrato>/r2/canal,
#  separada do dump. O dump de depois do D entra no prazo de destruição
#  decidido pelo dono (§10, item 15).
#
#  As migrações do D não tocam no canal (o teste
#  test/unidade/migracoes-do-d-canal.test.ts reprova a que tocar sem uma
#  conversão de volta declarada em CONVERSOES_DE_VOLTA, abaixo).
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

uso() {
    sed -n '4,36p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}

# Conversões de volta das migrações do D que tocarem no canal (rh_complaints,
# rh_complaint_messages, o resumo da chave ou o caminho dos anexos): o nome da
# migração (node/<arquivo>) e a função que leva as linhas copiadas do formato
# de depois do D ao do PHP. Nenhuma das migrações do D toca no canal hoje.
CONVERSOES_DE_VOLTA=()

[[ $# -ge 1 ]] || uso
SUB=$1
shift
APLICAR=0
RETRATO=""
DE_NOVO=0
while [[ $# -gt 0 ]]; do
    case $1 in
        --aplicar) APLICAR=1; shift ;;
        --retrato) RETRATO=${2:?--retrato precisa da pasta}; shift 2 ;;
        --de-novo) DE_NOVO=1; shift ;;
        -h | --help) uso ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done
case $SUB in guardar | fila | canal) ;; *) uso ;; esac

[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-contingencia ...)."
carregar_env "$ENV_ARQ"
BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
BACKUPS_DIR=${BACKUPS_DIR:-$BASE/backups}
DB_NOME=${DB_NOME:-portal_unificado}
[[ $DB_NOME =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "DB_NOME inválido no $ENV_ARQ"
# A pasta dos anexos do canal: <STORAGE>/uploads/rh/complaints (a espera do
# Node em .espera/, até a hora cheia seguinte).
DENUNCIAS_DIR=${CONTINGENCIA_DENUNCIAS_DIR:-$RAIZ/storage/uploads/rh/complaints}
umask 077

# ---------------------------------------------------------------------------
if [[ -z $RETRATO ]]; then
    RETRATO=$(find "$BACKUPS_DIR/virada" -mindepth 2 -maxdepth 2 -name RETRATO.txt -printf '%h\n' 2>/dev/null | LC_ALL=C sort | tail -1)
fi
[[ -n $RETRATO && -f $RETRATO/RETRATO.txt ]] || erro "não achei o retrato da virada (<BACKUPS_DIR>/virada/<data>/RETRATO.txt; unificar-virada retrato --aplicar no T0)."
[[ $(sed -n 's/^banco=//p' "$RETRATO/RETRATO.txt" | tail -1) == "$DB_NOME" ]] || erro "o retrato $RETRATO é de outro banco (não de $DB_NOME)."
R2=$RETRATO/r2
CANAL=$R2/canal

# marca CHAVE TABELA — o maior id da TABELA no retrato: o anotado no
# RETRATO.txt (unificar-virada retrato) ou, num retrato sem a anotação, o
# AUTO_INCREMENT da tabela no dump extra menos 1.
marca() {
    local v ai
    v=$(sed -n "s/^$1=//p" "$RETRATO/RETRATO.txt" | tail -1)
    if [[ ! $v =~ ^[0-9]+$ ]]; then
        ai=$(grep -m1 -A80 "^CREATE TABLE \`$2\`" "$RETRATO/$DB_NOME.sql" 2>/dev/null \
            | grep -m1 -oE '^\) ENGINE=.*' | grep -oE 'AUTO_INCREMENT=[0-9]+' | cut -d= -f2 || true)
        [[ $ai =~ ^[0-9]+$ ]] && v=$((ai - 1))
        [[ $v =~ ^[0-9]+$ ]] || v=0
    fi
    printf '%s' "$v"
}
sqlc() { mariadb -N -B --default-character-set=utf8mb4 "$DB_NOME" -e "$1"; }
contar() { local n; n=$(sqlc "$1") || erro "consulta falhou em $DB_NOME"; printf '%s' "${n:-0}"; }
cada_arquivo_0600() {
    find "$R2" -type d -exec chmod 0700 {} +
    find "$R2" -type f -exec chmod 0600 {} +
    chown -R root:root "$R2"
}

ND=$(marca canal_ultima_denuncia rh_complaints)
NM=$(marca canal_ultima_mensagem rh_complaint_messages)
NA=$(marca auditoria_ultima audit_log)
NN=$(marca avisos_ultimo notifications)
NF=$(marca fila_ultima mail_queue)
EM=$(sed -n 's/^em=//p' "$RETRATO/RETRATO.txt" | tail -1 | cut -c1-19)
[[ $EM =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}:[0-9]{2}$ ]] || erro "o RETRATO.txt não tem a data (em=)"

# A comissão do canal, como o Perms::usersWith('rh', 'complaints.view') do
# PHP (o notifyCommittee): contas ativas que são administradoras, ou com a
# concessão direta, ou com a de um grupo sem a negação individual.
SQL_COMISSAO="SELECT u.id FROM users u WHERE u.active = 1 AND (u.is_admin = 1
    OR EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = u.id
               AND g.module_slug = 'rh' AND g.perm_key = 'complaints.view' AND g.allowed = 1)
    OR (EXISTS (SELECT 1 FROM permission_grants g JOIN user_group_members m ON m.group_id = g.subject_id
                WHERE g.subject_type = 'group' AND m.user_id = u.id
                  AND g.module_slug = 'rh' AND g.perm_key = 'complaints.view' AND g.allowed = 1)
        AND NOT EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = u.id
                        AND g.module_slug = 'rh' AND g.perm_key = 'complaints.view' AND g.allowed = 0)))"

# ---------------------------------------------------------------------------
# guardar — passo 3 do R2, no banco de depois do D.
guardar() {
    local nd nm na nf
    nd=$(contar "SELECT COUNT(*) FROM rh_complaints WHERE id > $ND")
    nm=$(contar "SELECT COUNT(*) FROM rh_complaint_messages WHERE id > $NM")
    na=$(contar "SELECT COUNT(*) FROM audit_log WHERE id > $NA")
    nf=$(contar "SELECT COUNT(*) FROM mail_queue WHERE status = 'sent' AND id <= $NF AND sent_at >= '$EM' - INTERVAL 1 DAY")
    if [[ $APLICAR -eq 0 ]]; then
        msg "guardar (SIMULAÇÃO — nada gravado; rode com --aplicar)"
        printf '      %s\n' "(a) dump do banco $DB_NOME inteiro em $R2/depois-do-d.sql (0600)" \
            "(b) à parte, em $CANAL: $nd denúncia(s) e $nm mensagem(ns) do canal de depois do D e os anexos delas" \
            "(c) $na registro(s) da auditoria de depois do D (só ids, módulo, ação e entidade) e $nf mensagem(ns) da fila enviada(s) desde o D"
        return 0
    fi
    if [[ -e $R2/depois-do-d.sql && $DE_NOVO -eq 0 ]]; then
        erro "já existe $R2/depois-do-d.sql: o guardar já rodou (rodar de novo depois da restauração apagaria o que ele guardou). Se o banco ainda é o de depois do D, use --de-novo."
    fi
    if [[ $(contar "SELECT COUNT(*) FROM schema_migrations WHERE filename LIKE 'node/%'") -eq 0 ]]; then
        aviso "o banco não tem nenhuma migração do D: é mesmo o banco de depois do D (e não o restaurado)?"
    fi
    local inicio=$SECONDS
    install -d -m 0700 "$R2"
    rm -rf -- "$CANAL"
    install -d -m 0700 "$CANAL" "$CANAL/anexos"

    msg "(a) dump do banco de depois do D"
    mariadb-dump --single-transaction --quick --routines --triggers --events --hex-blob \
        --default-character-set=utf8mb4 --skip-dump-date "$DB_NOME" >"$R2/depois-do-d.sql"
    tail -n 1 "$R2/depois-do-d.sql" | grep -q '^-- Dump completed' || erro "o dump de depois do D não terminou: não siga com a restauração."
    ok "dump de $(du -h "$R2/depois-do-d.sql" | cut -f1)"

    msg "(b) o canal de denúncias de depois do D, à parte"
    local t onde
    for t in "rh_complaints:id > $ND:denuncias" "rh_complaint_messages:id > $NM:mensagens"; do
        onde=${t#*:}; onde=${onde%:*}
        # --complete-insert: a reinserção falha inteira (sem metade) se uma
        # coluna mudou depois do D sem a conversão de volta.
        mariadb-dump --single-transaction --no-create-info --complete-insert --skip-triggers --skip-add-locks \
            --skip-disable-keys --hex-blob --default-character-set=utf8mb4 --skip-dump-date \
            --where="$onde" "$DB_NOME" "${t%%:*}" >"$CANAL/${t##*:}.sql"
        tail -n 1 "$CANAL/${t##*:}.sql" | grep -q '^-- Dump completed' || erro "a cópia de ${t%%:*} não terminou"
    done
    local caminho base n_anexos=0 sem_arquivo=0
    while IFS= read -r caminho; do
        base=${caminho##*/}
        if [[ ! $base =~ ^[A-Za-z0-9._-]{1,200}$ || $base == .* ]]; then sem_arquivo=$((sem_arquivo + 1)); continue; fi
        if [[ -f $DENUNCIAS_DIR/$base && ! -L $DENUNCIAS_DIR/$base ]]; then
            cp -p -- "$DENUNCIAS_DIR/$base" "$CANAL/anexos/$base"
        elif [[ -f $DENUNCIAS_DIR/.espera/$base && ! -L $DENUNCIAS_DIR/.espera/$base ]]; then
            cp -p -- "$DENUNCIAS_DIR/.espera/$base" "$CANAL/anexos/$base"
        else
            sem_arquivo=$((sem_arquivo + 1)); continue
        fi
        n_anexos=$((n_anexos + 1))
    done < <(sqlc "SELECT attachment_path FROM rh_complaints WHERE id > $ND AND attachment_path IS NOT NULL AND attachment_path <> ''")
    local nmd
    nmd=$(contar "SELECT COUNT(*) FROM rh_complaint_messages WHERE id > $NM AND author = 'denunciante'")
    printf 'denuncias=%s\nmensagens=%s\nmensagens_do_denunciante=%s\nanexos=%s\n' "$nd" "$nm" "$nmd" "$n_anexos" >"$CANAL/contagens.txt"
    ok "$nd denúncia(s), $nm mensagem(ns) ($nmd do denunciante), $n_anexos anexo(s) copiado(s)"
    [[ $sem_arquivo -eq 0 ]] || aviso "$sem_arquivo anexo(s) de denúncia sem arquivo na pasta do canal (a denúncia volta sem ele)"

    msg "(c) o que redigitar e a fila"
    {
        printf 'id\tuser_id\tmodulo\tacao\tentidade\tentidade_id\n'
        sqlc "SELECT id, COALESCE(user_id, ''), module, action, COALESCE(entity, ''), COALESCE(entity_id, '')
                FROM audit_log WHERE id > $NA
                 AND COALESCE(entity, '') NOT LIKE '%complaint%' AND COALESCE(entity, '') NOT LIKE '%denuncia%'
               ORDER BY id"
    } >"$R2/redigitar.tsv"
    # Cada linha é uma tupla SQL pronta (QUOTE do próprio MariaDB): id, tentativas, entrega e envio.
    sqlc "SELECT CONCAT('(', id, ',', attempts, ',', QUOTE(delivery), ',', QUOTE(sent_at), ')')
            FROM mail_queue WHERE status = 'sent' AND id <= $NF AND sent_at >= '$EM' - INTERVAL 1 DAY ORDER BY id" \
        >"$R2/fila-enviadas.sql"
    sqlc "SELECT module, COUNT(*) FROM notifications WHERE id > $NN GROUP BY module ORDER BY module" >"$R2/avisos-depois-do-d.tsv"
    cada_arquivo_0600
    ok "$(($(wc -l <"$R2/redigitar.tsv") - 1)) registro(s) a redigitar (redigitar.tsv), $(wc -l <"$R2/fila-enviadas.sql") mensagem(ns) da fila enviada(s) desde o D"
    ok "guardado em $((SECONDS - inicio)) s, em $R2 (0700/0600 do root; a cópia do canal em canal/, separada do dump)"
}

# ---------------------------------------------------------------------------
# fila — passo 6 do R2, no banco restaurado.
fila() {
    [[ -f $R2/fila-enviadas.sql ]] || erro "falta $R2/fila-enviadas.sql: rode 'unificar-contingencia guardar --aplicar' (passo 3) antes da restauração."
    local lista=$R2/fila-enviadas.sql n_lista pendentes
    n_lista=$(wc -l <"$lista")
    pendentes=$(contar "SELECT COUNT(*) FROM mail_queue WHERE status = 'pending'")
    corpo_sql() {
        printf 'SET NAMES utf8mb4;\n'
        printf 'CREATE TEMPORARY TABLE r2_enviadas AS SELECT id, attempts, delivery, sent_at FROM mail_queue LIMIT 0;\n'
        printf 'ALTER TABLE r2_enviadas ADD PRIMARY KEY (id);\n'
        if [[ $n_lista -gt 0 ]]; then
            awk 'NR % 500 == 1 { if (NR > 1) print ";"; printf "INSERT INTO r2_enviadas (id, attempts, delivery, sent_at) VALUES %s", $0; next }
                 { printf ",%s", $0 } END { print ";" }' "$lista"
        fi
    }
    local marcar
    marcar=$( { corpo_sql; printf "SELECT COUNT(*) FROM mail_queue q JOIN r2_enviadas e ON e.id = q.id WHERE q.status <> 'sent';\n"; } \
        | mariadb -N -B --default-character-set=utf8mb4 "$DB_NOME") || erro "não consegui ler a fila de $DB_NOME"
    if [[ $APLICAR -eq 0 ]]; then
        msg "fila (SIMULAÇÃO — nada gravado; rode com --aplicar)"
        printf '      marcaria como enviada(s) %s mensagem(ns) que o Node já enviou (de %s na lista); %s pendente(s) no banco agora\n' \
            "${marcar:-0}" "$n_lista" "$pendentes"
    else
        local feitas
        feitas=$( { corpo_sql
            printf "UPDATE mail_queue q JOIN r2_enviadas e ON e.id = q.id
                       SET q.status = 'sent', q.attempts = e.attempts, q.delivery = e.delivery, q.sent_at = e.sent_at,
                           q.reserved_by = NULL, q.reserved_at = NULL, q.last_error = NULL, q.error_code = NULL
                     WHERE q.status <> 'sent';\nSELECT ROW_COUNT();\n"; } \
            | mariadb -N -B --default-character-set=utf8mb4 "$DB_NOME") || erro "o acerto da fila falhou (nada foi marcado: é um UPDATE só)"
        ok "fila: ${feitas:-0} mensagem(ns) que o Node já enviou marcada(s) como enviada(s); $(contar "SELECT COUNT(*) FROM mail_queue WHERE status = 'pending'") pendente(s) de antes do D continuam pendente(s)"
    fi
    # As marcas de deduplicação das rotinas (vencimentos, vacinas,
    # aniversariantes, preventivas) voltaram às de antes do D: só o aviso.
    if [[ -s $R2/avisos-depois-do-d.tsv ]]; then
        local total
        total=$(awk -F'\t' '{ s += $2 } END { print s + 0 }' "$R2/avisos-depois-do-d.tsv")
        aviso "as rotinas e o app deram $total aviso(s) no sino depois do D ($(awk -F'\t' '{ printf "%s%s: %s", (NR > 1 ? ", " : ""), $1, $2 }' "$R2/avisos-depois-do-d.tsv")); as marcas de deduplicação voltaram às de antes do D e os avisos das rotinas podem sair de novo: diga isso no aviso a todos (passo 11)."
    fi
}

# ---------------------------------------------------------------------------
# canal — passo 7 do R2, no banco restaurado.
canal() {
    [[ -f $CANAL/contagens.txt && -f $CANAL/denuncias.sql && -f $CANAL/mensagens.sql ]] \
        || erro "falta a cópia do canal em $CANAL: ou o guardar (passo 3) não rodou, ou o canal já foi reinserido (a cópia é destruída no fim)."
    local nd nm nmd na
    nd=$(sed -n 's/^denuncias=//p' "$CANAL/contagens.txt")
    nm=$(sed -n 's/^mensagens=//p' "$CANAL/contagens.txt")
    nmd=$(sed -n 's/^mensagens_do_denunciante=//p' "$CANAL/contagens.txt")
    na=$(find "$CANAL/anexos" -maxdepth 1 -type f | wc -l)
    local depois
    depois=$(contar "SELECT (SELECT COUNT(*) FROM rh_complaints WHERE id > $ND) + (SELECT COUNT(*) FROM rh_complaint_messages WHERE id > $NM)")
    [[ $depois -eq 0 ]] || erro "o banco ainda tem $depois linha(s) do canal depois do retrato: ele não é o banco restaurado (passo 4)."
    local comissao
    comissao=$(contar "SELECT COUNT(*) FROM ($SQL_COMISSAO) c")
    if [[ $APLICAR -eq 0 ]]; then
        msg "canal (SIMULAÇÃO — nada gravado; rode com --aplicar)"
        printf '      reinseriria %s denúncia(s) e %s mensagem(ns), devolveria %s anexo(s), avisaria %s conta(s) da comissão (%s aviso(s) cada) e destruiria a cópia\n' \
            "$nd" "$nm" "$na" "$comissao" "$((nd + nmd))"
        return 0
    fi
    local v
    for v in "${CONVERSOES_DE_VOLTA[@]}"; do
        "volta_${v//[^A-Za-z0-9]/_}" "$CANAL"
    done
    # Uma transação só: as linhas copiadas (com o mesmo protocolo e o mesmo
    # resumo da chave) e os avisos da comissão no formato do PHP
    # (Complaint::notifyCommittee e notifyReply), com a hora cheia (o
    # truncarHoraDasNotificacoes).
    local rotulo="CASE c.category WHEN 'assedio_moral' THEN 'Assédio moral' WHEN 'assedio_sexual' THEN 'Assédio sexual'
        WHEN 'discriminacao' THEN 'Discriminação' WHEN 'fraude' THEN 'Fraude / desvio / corrupção'
        WHEN 'seguranca' THEN 'Segurança do paciente / do trabalho' WHEN 'conduta' THEN 'Conduta antiética / conflito de interesses'
        ELSE 'Outro' END"
    local resultado
    resultado=$( {
        printf 'SET NAMES utf8mb4;\nSET autocommit = 0;\n'
        cat "$CANAL/denuncias.sql" "$CANAL/mensagens.sql"
        printf 'SET NAMES utf8mb4;\n'
        printf "SET @hora = DATE_FORMAT(NOW(), '%%Y-%%m-%%d %%H:00:00');\n"
        printf "INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
            SELECT u.id, 'rh', 'warning', CONCAT('Nova denúncia ', c.protocol), CONCAT('Categoria: ', %s, '. Abra para apurar.'),
                   CONCAT('index.php?m=rh&page=complaints&action=show&id=', c.id), @hora
              FROM rh_complaints c JOIN (%s) u WHERE c.id > %s ORDER BY c.id, u.id;\n" "$rotulo" "$SQL_COMISSAO" "$ND"
        printf "SET @avisos_denuncias = ROW_COUNT();\n"
        printf "INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
            SELECT u.id, 'rh', 'info', CONCAT('Nova mensagem na denúncia ', c.protocol), 'O denunciante respondeu.',
                   CONCAT('index.php?m=rh&page=complaints&action=show&id=', c.id), @hora
              FROM rh_complaint_messages m JOIN rh_complaints c ON c.id = m.complaint_id JOIN (%s) u
             WHERE m.id > %s AND m.author = 'denunciante' ORDER BY m.id, u.id;\n" "$SQL_COMISSAO" "$NM"
        printf "SET @avisos_mensagens = ROW_COUNT();\n"
        printf "SELECT (SELECT COUNT(*) FROM rh_complaints WHERE id > %s), (SELECT COUNT(*) FROM rh_complaint_messages WHERE id > %s), @avisos_denuncias, @avisos_mensagens;\n" "$ND" "$NM"
        printf 'COMMIT;\n'
    } | mariadb -N -B --default-character-set=utf8mb4 "$DB_NOME" 2>&1) \
        || erro "a reinserção do canal falhou e NADA foi gravado (uma transação só). Se uma migração do D mudou o canal, falta a conversão de volta (plano §2, item 1). A cópia continua em $CANAL."
    local rd rmsg ad am
    read -r rd rmsg ad am <<<"$(tail -1 <<<"$resultado")"
    [[ $rd == "$nd" && $rmsg == "$nm" ]] || erro "reinseridas $rd de $nd denúncia(s) e $rmsg de $nm mensagem(ns): confira antes de abrir o site (a cópia continua em $CANAL)."
    ok "reinseridas $rd denúncia(s) e $rmsg mensagem(ns), com o mesmo protocolo e o mesmo resumo da chave"
    ok "comissão avisada: $ad aviso(s) de denúncia e $am de mensagem, com a hora cheia ($comissao conta(s))"

    local f dono devolvidos=0
    if [[ $na -gt 0 ]]; then
        [[ -d $DENUNCIAS_DIR && ! -L $DENUNCIAS_DIR ]] || erro "a pasta dos anexos do canal não existe ($DENUNCIAS_DIR): restaure os arquivos (passo 5) antes; a cópia continua em $CANAL."
        dono=$(stat -c '%U:%G' "$DENUNCIAS_DIR")
        for f in "$CANAL"/anexos/*; do
            [[ -f $f ]] || continue
            # O mtime da hora cheia (o do Node) vem junto (cp -p).
            if [[ -e $DENUNCIAS_DIR/${f##*/} ]]; then aviso "um anexo já estava na pasta do canal: mantido o que estava"; continue; fi
            cp -p -- "$f" "$DENUNCIAS_DIR/${f##*/}"
            chown "$dono" "$DENUNCIAS_DIR/${f##*/}"
            chmod 0640 "$DENUNCIAS_DIR/${f##*/}"
            devolvidos=$((devolvidos + 1))
        done
    fi
    ok "$devolvidos anexo(s) devolvido(s) à pasta do canal"
    rm -rf -- "$CANAL"
    [[ ! -e $CANAL ]] || erro "não consegui apagar a cópia do canal ($CANAL): apague à mão."
    ok "a cópia do canal (passo 3 b) foi destruída"
}

case $SUB in
    guardar) guardar ;;
    fila) fila ;;
    canal) canal ;;
esac
