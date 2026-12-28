#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — os comandos da virada (dia D), do runbook
#  (webapp/docs/virada.md §7 e §8; requisitos V22 e V23)
#
#  Instalado pelo provisionar.sh como /usr/local/sbin/unificar-virada. Roda
#  como root. NADA aqui grava sem --aplicar: sem ela, cada subcomando só
#  mostra o que faria (ou só lê). Saída só com contagens, ids, nomes de
#  tabela e de pasta — nunca nome, e-mail, CPF ou conteúdo de linha.
#
#      unificar-virada conferir           # as pré-condições de T-7 e T-1 (só lê; sai 1 se faltar algo)
#      unificar-virada contagens [--aplicar]
#                                         # linhas por tabela (com --aplicar, grava o .tsv 0600)
#      unificar-virada retrato [--aplicar]
#                                         # o passo 3 e o 6 do T0: backup com o id do snapshot,
#                                         # dump extra, arquivos e bytes por pasta de envio e as
#                                         # cópias 0600 de unificar.env, publicar.conf e do Nginx
#      unificar-virada manutencao liga [--ip IP]... | desliga | estado [--aplicar]
#                                         # a página de manutenção (503 para todos, menos os IPs)
#      unificar-virada rotinas [--aplicar]
#                                         # o passo 15: cada tarefa do Node uma vez, à mão, com o registro
#
#  Onde grava (com --aplicar): <BACKUPS_DIR>/virada/<AAAAmmdd-HHMMSS>/, pasta
#  0700 do root, arquivos 0600 — FORA da cópia externa (o restic não leva o
#  BACKUPS_DIR; o unificar.env tem a chave do repositório do backup). A página
#  de manutenção: um arquivo em /etc/unificar/nginx-acesso.d (a pasta que o
#  site já inclui), testado com "nginx -t" antes do reload.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$(dirname -- "$LIB")/webapp.sh"

uso() {
    sed -n '4,27p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}

[[ $# -ge 1 ]] || uso
SUB=$1
shift
APLICAR=0
IPS=()
ACAO=""
while [[ $# -gt 0 ]]; do
    case $1 in
        --aplicar) APLICAR=1; shift ;;
        --ip) IPS+=("${2:?--ip precisa de um endereço}"); shift 2 ;;
        liga|desliga|estado) ACAO=$1; shift ;;
        -h|--help) uso ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-virada ...)."
carregar_env "$ENV_ARQ"

BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
BACKUPS_DIR=${BACKUPS_DIR:-$BASE/backups}
DB_NOME=${DB_NOME:-portal_unificado}
USUARIO_APP=${USUARIO_APP:-unificar}
USUARIO_WEBAPP=${USUARIO_WEBAPP:-unificar-webapp}
PHP_VERSAO=${PHP_VERSAO:-8.4}
PHP_BIN=${VIRADA_PHP_BIN:-/usr/bin/php$PHP_VERSAO}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
WEBAPP_BASE=${WEBAPP_BASE:-$BASE/webapp}
NODE_DIR=${NODE_DIR:-/opt/unificar/node/atual}
ACESSO_DIR=${NGINX_ACESSO_DIR:-/etc/unificar/nginx-acesso.d}
EXECUTOR=${UNIFICAR_EXECUTOR:-/usr/local/sbin/unificar-executor}
BACKUP_BIN=${VIRADA_BACKUP_BIN:-/usr/local/sbin/unificar-backup}
REDIS_CONF=${VIRADA_REDIS_CONF:-/etc/redis/unificar.conf}
COMPROVANTE=${BACKUP_COMPROVANTE:-/var/lib/unificar/backup-comprovante/ultimo.json}
ARQ_MANUTENCAO=$ACESSO_DIR/00-unificar-manutencao.conf
[[ $DB_NOME =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "DB_NOME inválido no $ENV_ARQ"

# systemd no ar? (no ensaio local não há: as conferências de unit são puladas)
com_systemd() { [[ -d /run/systemd/system ]]; }

# nginx_testar_e_recarregar — "nginx -t" e reload (o do ensaio, com -c, por
# VIRADA_NGINX_CONF). Sai com 1 se o teste reprovar (nada é recarregado).
# O reload volta antes de os workers novos assumirem: a espera curta no fim
# faz o "curl" de conferência logo depois já ver a mudança.
nginx_testar_e_recarregar() {
    if [[ -n ${VIRADA_NGINX_CONF:-} ]]; then
        nginx -t -q -c "$VIRADA_NGINX_CONF" || return 1
        nginx -s reload -c "$VIRADA_NGINX_CONF"
    else
        nginx -t -q || return 1
        systemctl reload nginx
    fi
    sleep 2
}

# ---------------------------------------------------------------------------
# conferir — as pré-condições de T-7 e T-1 (§8.1), só lendo. Uma linha por
# conferência; sai 1 se alguma faltar.
FALTAS=0
falta() { FALTAS=$((FALTAS + 1)); printf '  \033[31mFALTA\033[0m %s\n' "$*"; }
certo() { printf '  \033[32mok\033[0m    %s\n' "$*"; }
# php_do_config CÓDIGO — roda CÓDIGO (com o config.php em $argv[1]) no PHP,
# como o usuário do PHP (o config.php é 0640 root:<PHP>); vazio sem o PHP.
php_do_config() {
    if [[ -x $PHP_BIN && -r $CONFIG_DIR/config.php ]]; then
        (cd / && setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- \
            "$PHP_BIN" -r "$1" "$CONFIG_DIR/config.php" 2>/dev/null) || true
    fi
}
# certo_ou_falta CONDIÇÃO_OK MSG_OK MSG_FALTA — CONDIÇÃO_OK é 0 ou 1.
certo_ou_falta() {
    if [[ $1 -eq 1 ]]; then certo "$2"; else falta "$3"; fi
}
# preenchido CHAVE — 1 se a chave tem valor no webapp.env, 0 se não.
preenchido() { [[ -n $(valor_env "$WEBAPP_ENV" "$1") ]] && echo 1 || echo 0; }

conferir() {
    msg "Pré-condições da virada (T-7 e T-1; webapp/docs/virada.md §7.1 e §7.2)"
    # 1. migrações do PHP sem pendência (ele não vê as do D, em node/).
    if [[ -x $PHP_BIN && -f $RAIZ/scripts/migrate.php ]]; then
        local st
        if st=$(cd / && setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- \
            "$PHP_BIN" "$RAIZ/scripts/migrate.php" --status 2>&1); then
            if grep -q '\[ \]' <<<"$st"; then
                falta "migrate.php --status: $(grep -c '\[ \]' <<<"$st") migração(ões) do PHP pendente(s) — aplique antes do D"
            else
                certo "migrate.php --status sem pendência ($(grep -c '\[x\]' <<<"$st") aplicadas)"
            fi
        else
            falta "migrate.php --status falhou (código ou banco?)"
        fi
    else
        certo "migrate.php: sem o PHP nesta máquina (modo sem PHP) — conferência do T-1 já passada"
    fi
    # 2. webapp.env completo.
    if [[ ! -r $WEBAPP_ENV ]]; then
        falta "$WEBAPP_ENV não existe (provisionar.sh com WEBAPP_PUBLICAR=instalado)"
    else
        local k v
        certo_ou_falta "$(preenchido APP_KEY)" "APP_KEY preenchido" "APP_KEY vazio no webapp.env (a app.key do config.php)"
        for k in MAIL_ENABLED MAIL_FROM LOGIN_MAX_ATTEMPTS LOGIN_LOCKOUT_MIN; do
            certo_ou_falta "$(preenchido "$k")" "$k preenchido" "$k vazio no webapp.env"
        done
        if [[ $(valor_env "$WEBAPP_ENV" MAIL_ENABLED) == 1 ]]; then
            for k in MAIL_HOST MAIL_PORT; do
                certo_ou_falta "$(preenchido "$k")" "$k preenchido" "$k vazio com MAIL_ENABLED=1"
            done
        fi
        if [[ $(valor_env "$WEBAPP_ENV" MOODLE_ENABLED) == 1 ]]; then
            for k in MOODLE_URL MOODLE_SERVICE MOODLE_ADMIN_TOKEN; do
                certo_ou_falta "$(preenchido "$k")" "$k preenchido" "$k vazio com MOODLE_ENABLED=1 (o login pelo Moodle não funcionaria)"
            done
        else
            local moodle_php
            # shellcheck disable=SC2016  # código PHP
            moodle_php=$(php_do_config '$c = require $argv[1]; echo !empty($c["moodle"]["enabled"]) ? "1" : "0";')
            if [[ $moodle_php == 1 ]]; then
                falta "MOODLE_ENABLED não é 1 no webapp.env, mas o PHP tem o Moodle ligado: o login pelo Moodle pararia no D (MOODLE_*)"
            else
                certo "Moodle desligado nos dois lados"
            fi
        fi
        v=$(valor_env "$WEBAPP_ENV" APP_URL)
        if [[ -z $v ]]; then
            falta "APP_URL vazio no webapp.env"
        else
            local base_php
            # shellcheck disable=SC2016  # código PHP
            base_php=$(php_do_config '$c = require $argv[1]; echo rtrim((string) ($c["app"]["base_url"] ?? ""), "/");')
            if [[ -z $base_php ]]; then
                certo "APP_URL preenchido (sem o config.php do PHP para comparar)"
            elif [[ ${v%/} == "$base_php" ]]; then
                certo "APP_URL igual ao app.base_url do config.php (PDA2)"
            else
                falta "APP_URL do webapp.env diferente do app.base_url do config.php (PDA2): os links dos e-mails mudariam de endereço no D"
            fi
        fi
        if [[ $(valor_env "$WEBAPP_ENV" UPLOADS_URL) == /uploads ]]; then
            certo "UPLOADS_URL=/uploads"
        else
            falta "UPLOADS_URL não é /uploads no webapp.env (XA4: no D, as imagens públicas saem do próprio domínio)"
        fi
        # 3. Os interruptores (decisão de 27/12/2026): ligados só com a saída.
        local ia email
        ia=$(webapp_config_banco "$DB_NOME" ia.ativo 2>/dev/null || true)
        if [[ $ia == 1 ]]; then
            if [[ -z $(valor_env "$WEBAPP_ENV" IA_REDES) ]]; then
                falta "Assistente LIGADO (ia.ativo = 1) sem IA_REDES no webapp.env: sem a saída de rede ele responde 'indisponível' (desligue — o corte — ou fixe as redes)"
            elif [[ -z $(valor_env "$WEBAPP_ENV" IA_MODELOS) && -z $(webapp_config_banco "$DB_NOME" ia.modelos 2>/dev/null || true) ]]; then
                falta "Assistente LIGADO sem a lista de modelos e preços (IA_MODELOS ou Administração > Assistente): copiar no D, sem escrever os nomes em arquivo versionado"
            else
                certo "Assistente ligado, com a saída e a lista de modelos"
            fi
        else
            certo "Assistente desligado (ia.ativo = ${ia:-ausente})"
        fi
        email=$(webapp_config_banco "$DB_NOME" meu.email.ativo 2>/dev/null || true)
        if [[ $email != 0 ]]; then
            if [[ $(valor_env "$WEBAPP_ENV" MEU_EMAIL_SAIDA) == 1 ]]; then
                certo "e-mail pessoal ligado, com a saída (MEU_EMAIL_SAIDA=1)"
            else
                falta "e-mail pessoal LIGADO (meu.email.ativo = ${email:-ausente, o padrão do PHP}) sem MEU_EMAIL_SAIDA=1: a caixa fica indisponível no D (desligue — meu.email.ativo = 0, o corte — ou libere a saída IMAP/SMTP, §10 item 12)"
            fi
        else
            certo "e-mail pessoal desligado (meu.email.ativo = 0)"
        fi
    fi
    # 4. O Node instalado, com a versão construída.
    if [[ -x $NODE_DIR/bin/node ]]; then certo "Node em $NODE_DIR"; else falta "Node não instalado em $NODE_DIR (provisionar.sh, WEBAPP_PUBLICAR=instalado)"; fi
    if [[ -f $WEBAPP_BASE/atual/api/dist/index.js ]]; then
        certo "versão do app construída: $(head -1 "$WEBAPP_BASE/atual/VERSAO" 2>/dev/null | cut -c1-12)"
    else
        falta "nenhuma versão do app construída em $WEBAPP_BASE/atual (unificar-publicar no modo instalado)"
    fi
    # 5. Units desligadas até o D (instalado sem publicar).
    if com_systemd; then
        local u t lig=0
        for u in unificar-webapp.service $(cd /etc/systemd/system 2>/dev/null && ls unificar-tarefa@*.timer 2>/dev/null); do
            if systemctl is-enabled --quiet "$u" 2>/dev/null || systemctl is-active --quiet "$u" 2>/dev/null; then
                lig=$((lig + 1))
                t=$u
            fi
        done
        if [[ $lig -eq 0 ]]; then certo "unit do Node e timers das tarefas desligados (instalado sem publicar)"; else falta "$lig unit(s) do Node ligada(s) antes do D (ex.: $t)"; fi
    else
        certo "units: sem o systemd nesta máquina (ensaio) — conferência pulada"
    fi
    # 6. Executor único.
    if [[ -x $EXECUTOR ]] && UNIFICAR_ENV=$ENV_ARQ "$EXECUTOR" estado >/dev/null 2>&1; then
        certo "unificar-executor estado: as rotinas de um lado só"
    else
        falta "unificar-executor estado reprovou (as rotinas podem rodar nos dois lados ou em nenhum)"
    fi
    # 7. Redis com OBJECT e MONITOR desligados.
    if [[ -r $REDIS_CONF ]] && grep -qE '^rename-command OBJECT ""' "$REDIS_CONF" && grep -qE '^rename-command MONITOR ""' "$REDIS_CONF"; then
        certo "Redis com rename-command de OBJECT e MONITOR"
    else
        falta "Redis sem rename-command de OBJECT e MONITOR em $REDIS_CONF (provisionar.sh --somente webapp)"
    fi
    printf '\n'
    if [[ $FALTAS -eq 0 ]]; then
        printf '\033[32mTUDO CERTO\033[0m: as pré-condições da virada estão de pé.\n'
        return 0
    fi
    printf '\033[31m%d pré-condição(ões) FALTANDO\033[0m (acima).\n' "$FALTAS"
    return 1
}

# ---------------------------------------------------------------------------
# contagens — linhas por tabela (COUNT(*) de verdade), uma por linha:
# "tabela<TAB>n". Só nomes de tabela e números.
contagens_tsv() {
    local t n
    mariadb -N -B -e "SELECT table_name FROM information_schema.tables
                      WHERE table_schema = '$DB_NOME' AND table_type = 'BASE TABLE'
                      ORDER BY table_name" | while read -r t; do
        n=$(mariadb -N -B -e "SELECT COUNT(*) FROM \`${t//\`/\`\`}\`" "$DB_NOME" </dev/null) \
            || erro "não consegui contar as linhas de $t"
        [[ $n =~ ^[0-9]+$ ]] || erro "contagem inválida para $t"
        printf '%s\t%s\n' "$t" "$n"
    done
}

# pasta_da_virada — a pasta desta rodada, 0700 do root, fora da cópia externa.
pasta_da_virada() {
    local raiz=$BACKUPS_DIR/virada d
    [[ ! -L $BACKUPS_DIR && ! -L $raiz ]] || erro "$raiz (ou a mãe) é um link simbólico: recusando."
    install -d -o root -g root -m 0700 "$raiz"
    d=$raiz/$(date '+%Y%m%d-%H%M%S')
    install -d -o root -g root -m 0700 "$d"
    printf '%s' "$d"
}

contagens() {
    if [[ $APLICAR -eq 0 ]]; then
        contagens_tsv
        printf '(só mostrado; com --aplicar, gravado num .tsv 0600 em %s/virada/)\n' "$BACKUPS_DIR" >&2
        return 0
    fi
    local d
    d=$(pasta_da_virada)
    (umask 077; contagens_tsv >"$d/contagens.tsv")
    ok "contagens de $(wc -l <"$d/contagens.tsv") tabelas em $d/contagens.tsv (0600)"
}

# arquivos_por_pasta — arquivos e bytes por pasta de envio (uploads/ e
# storage/uploads/, um nível e as subpastas do RH e da Manutenção): só o
# nome da pasta e os dois números.
arquivos_por_pasta() {
    local d n b
    for d in "$RAIZ"/uploads/*/ "$RAIZ"/uploads/rh/*/ "$RAIZ"/storage/uploads/*/ "$RAIZ"/storage/uploads/*/*/; do
        [[ -d $d && ! -L ${d%/} ]] || continue
        n=$(find "$d" -type f | wc -l)
        b=$(find "$d" -type f -printf '%s\n' | awk '{s+=$1} END {print s+0}')
        printf '%s\t%s\t%s\n' "${d#"$RAIZ"/}" "$n" "$b"
    done
}

# ---------------------------------------------------------------------------
# retrato — o passo 3 (e o 6) do T0, com a página de manutenção no ar e o
# cron do PHP desligado: o backup do dia (o id do snapshot é o retrato da
# virada), um dump extra local, as contagens, arquivos e bytes por pasta e as
# cópias 0600 da configuração de antes do D (o R2 volta com elas).
# marcas_do_retrato — o maior id de cada tabela que a contingência R2 corta
# pelo retrato (0 se vazia), no formato CHAVE=valor do RETRATO.txt.
marcas_do_retrato() {
    local t chave n
    for t in rh_complaints:canal_ultima_denuncia rh_complaint_messages:canal_ultima_mensagem \
             audit_log:auditoria_ultima notifications:avisos_ultimo mail_queue:fila_ultima; do
        chave=${t#*:}; t=${t%%:*}
        n=$(mariadb -N -B "$DB_NOME" -e "SELECT COALESCE(MAX(id), 0) FROM \`$t\`" 2>/dev/null || echo "")
        [[ $n =~ ^[0-9]+$ ]] || erro "não consegui ler o maior id de $t (o retrato não foi completado)"
        printf '%s=%s\n' "$chave" "$n"
    done
}

retrato() {
    if [[ $APLICAR -eq 0 ]]; then
        msg "retrato (SIMULAÇÃO — nada gravado; rode com --aplicar)"
        printf '      %s\n' "1. $BACKUP_BIN (o backup do dia; o id do snapshot do comprovante é o retrato da virada)" \
            "2. dump extra do banco $DB_NOME (0600) em $BACKUPS_DIR/virada/<data>/" \
            "3. contagens por tabela e arquivos/bytes por pasta de envio (.tsv 0600)" \
            "4. cópias 0600 de $ENV_ARQ, /etc/unificar/publicar.conf e da configuração do Nginx (site e trechos)"
        printf '      pastas de envio agora: %s\n' "$(arquivos_por_pasta | wc -l)"
        return 0
    fi
    local d snap inicio=$SECONDS
    d=$(pasta_da_virada)
    msg "Retrato da virada em $d"
    "$BACKUP_BIN" || erro "o unificar-backup falhou: o retrato NÃO foi tirado (não siga com a virada)."
    snap=$(sed -n 's/.*"snapshot":"\([0-9a-f]*\)".*/\1/p' "$COMPROVANTE" 2>/dev/null || true)
    [[ $snap =~ ^[0-9a-f]{8,64}$ ]] || erro "não achei o id do snapshot no comprovante ($COMPROVANTE)"
    (
        umask 077
        printf 'snapshot=%s\nem=%s\nbanco=%s\n' "$snap" "$(date '+%F %T %z')" "$DB_NOME" >"$d/RETRATO.txt"
        # Os últimos ids no retrato (só números): a contingência R2 separa por
        # eles o que nasceu depois do D — as denúncias e as mensagens do canal
        # a reinserir, a auditoria do que redigitar, os avisos e a fila
        # (unificar-contingencia; virada.md V34).
        marcas_do_retrato >>"$d/RETRATO.txt"
        mariadb-dump --single-transaction --quick --routines --triggers --events \
            --hex-blob --default-character-set=utf8mb4 --skip-dump-date "$DB_NOME" >"$d/$DB_NOME.sql"
        tail -n 1 "$d/$DB_NOME.sql" | grep -q '^-- Dump completed' || erro "o dump extra não terminou"
        contagens_tsv >"$d/contagens.tsv"
        arquivos_por_pasta >"$d/arquivos-por-pasta.tsv"
        install -d -m 0700 "$d/config"
        cp -p -- "$ENV_ARQ" "$d/config/unificar.env"
        [[ -f /etc/unificar/publicar.conf ]] && cp -p -- /etc/unificar/publicar.conf "$d/config/publicar.conf"
        [[ -f /etc/nginx/sites-available/unificar.conf ]] && cp -p -- /etc/nginx/sites-available/unificar.conf "$d/config/nginx-site.conf"
        local f
        for f in /etc/nginx/snippets/unificar-*.conf; do
            [[ -f $f ]] && cp -p -- "$f" "$d/config/nginx-$(basename -- "$f")"
        done
        true
    )
    find "$d" -type f -exec chmod 0600 {} +
    find "$d" -type d -exec chmod 0700 {} +
    ok "snapshot da virada: $snap (anote no runbook)"
    ok "dump extra de $(du -h "$d/$DB_NOME.sql" | cut -f1), $(wc -l <"$d/contagens.tsv") tabelas, $(wc -l <"$d/arquivos-por-pasta.tsv") pastas de envio, cópias da configuração — em $((SECONDS - inicio)) s"
}

# ---------------------------------------------------------------------------
# manutencao liga|desliga|estado — a página de manutenção (V23). Ligada: um
# arquivo na pasta de acesso que o site inclui no nível do servidor, ANTES do
# desvio do canal; 503 para tudo, com a página estática do bloco
# @unificar_manutencao (sem access log, error_log em /dev/null), menos para os
# IPs dados com --ip (a TI e os usuários-chave conferem os passos 11 a 19).
manutencao() {
    case $ACAO in
        liga)
            local ip alternativas="" escapado
            for ip in "${IPS[@]}"; do
                [[ $ip =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ || $ip =~ ^[0-9A-Fa-f:]+$ ]] || erro "--ip '$ip' não é um endereço IPv4 ou IPv6 (sem rede/CIDR)"
                escapado=${ip//./\\.}
                alternativas+="${alternativas:+|}$escapado"
            done
            [[ -d $ACESSO_DIR ]] || erro "$ACESSO_DIR não existe (provisionar.sh --somente nginx)"
            local tmp
            tmp=$(mktemp "$ACESSO_DIR/.manutencao.XXXXXX")
            # shellcheck disable=SC2016  # o $ é das variáveis do Nginx
            {
                printf '# unificar-virada manutencao liga — %s; "unificar-virada manutencao desliga" apaga.\n' "$(date '+%F %T')"
                printf '# 503 com a página estática para todos, menos os IPs da lista (%d).\n' "${#IPS[@]}"
                printf 'set $unificar_manutencao 1;\n'
                [[ -n $alternativas ]] && printf 'if ($remote_addr ~ "^(%s)$") { set $unificar_manutencao 0; }\n' "$alternativas"
                printf 'error_page 503 @unificar_manutencao;\n'
                printf 'if ($unificar_manutencao) { return 503; }\n'
            } >"$tmp"
            chmod 0644 "$tmp"
            if [[ $APLICAR -eq 0 ]]; then
                msg "manutencao liga (SIMULAÇÃO — nada gravado; rode com --aplicar): gravaria $ARQ_MANUTENCAO com"
                sed 's/^/      /' "$tmp"
                rm -f -- "$tmp"
                return 0
            fi
            mv -f -- "$tmp" "$ARQ_MANUTENCAO"
            if ! nginx_testar_e_recarregar; then
                rm -f -- "$ARQ_MANUTENCAO"
                nginx_testar_e_recarregar || true
                erro "o nginx -t reprovou a página de manutenção: nada foi ligado."
            fi
            ok "página de manutenção LIGADA (503 para todos, menos ${#IPS[@]} IP(s) da lista)"
            ;;
        desliga)
            if [[ -f $ARQ_MANUTENCAO && $APLICAR -eq 0 ]]; then
                msg "manutencao desliga (SIMULAÇÃO — rode com --aplicar): apagaria $ARQ_MANUTENCAO e recarregaria o Nginx"
            elif [[ -f $ARQ_MANUTENCAO ]]; then
                rm -f -- "$ARQ_MANUTENCAO"
                nginx_testar_e_recarregar || erro "o nginx -t reprovou ao desligar a manutenção (veja acima)"
                ok "página de manutenção DESLIGADA"
            else
                ok "a página de manutenção já estava desligada"
            fi
            ;;
        estado)
            if [[ -f $ARQ_MANUTENCAO ]]; then
                printf 'ligada (%s)\n' "$(grep -o '([0-9]*)\.$' "$ARQ_MANUTENCAO" | head -1 | tr -d '().') IP(s) liberado(s)"
            else
                printf 'desligada\n'
            fi
            ;;
        *) erro "use: unificar-virada manutencao liga [--ip IP]... | desliga | estado" ;;
    esac
}

# ---------------------------------------------------------------------------
# rotinas — o passo 15 do T0: cada tarefa do Node uma vez, à mão, e o
# registro dela (situação e fim); só com cron.executor = node. Com --aplicar
# roda; sem, mostra a lista. Os timers continuam com o provisionar
# (TAREFAS_NODE=1), depois desta rodada.
rotinas() {
    local exe t reg falhou=0
    exe=$(ler_executor "$DB_NOME") || erro "não consegui ler cron.executor no banco $DB_NOME"
    [[ $exe == node ]] || erro "cron.executor = '${exe:-ausente}': as tarefas do Node não rodam (antes, 'unificar-executor node --confirmar')."
    local tarefas=()
    for t in "${VIRADA_UNITS_DIR:-/etc/systemd/system}"/unificar-tarefa@*.timer; do
        [[ -e $t ]] || continue
        t=${t##*/unificar-tarefa@}
        tarefas+=("${t%.timer}")
    done
    [[ ${#tarefas[@]} -gt 0 ]] || erro "nenhum timer de tarefa instalado (provisionar.sh --somente webapp)"
    if [[ $APLICAR -eq 0 ]]; then
        msg "rotinas (SIMULAÇÃO): rodaria uma vez cada: ${tarefas[*]}"
        return 0
    fi
    for t in "${tarefas[@]}"; do
        msg "tarefa $t"
        local inicio=$SECONDS
        if [[ -n ${VIRADA_RODAR_TAREFA:-} ]]; then
            "$VIRADA_RODAR_TAREFA" "$t" || true
        else
            systemctl start "unificar-tarefa@$t.service" || true
        fi
        # shellcheck disable=SC2016  # o $ é do caminho JSON do MariaDB
        reg=$(mariadb -N -B "$DB_NOME" -e "SELECT CONCAT_WS(' | ', JSON_VALUE(setting_value, '$.situacao'), JSON_VALUE(setting_value, '$.fim')) FROM settings WHERE setting_key = 'tarefas.$t.ultima_execucao'" 2>/dev/null || true)
        if [[ ${reg%% *} == ok ]]; then
            ok "$t: $reg ($((SECONDS - inicio)) s)"
        else
            aviso "$t: ${reg:-sem registro} ($((SECONDS - inicio)) s) — journalctl -u unificar-tarefa@$t"
            falhou=1
        fi
    done
    [[ $falhou -eq 0 ]] || erro "alguma tarefa não terminou com ok (acima): NÃO ligue os timers antes de entender."
    ok "todas as tarefas rodaram uma vez com ok: ligue os timers (TAREFAS_NODE=1 e provisionar.sh --somente webapp)"
}

case $SUB in
    conferir) conferir ;;
    contagens) contagens ;;
    retrato) retrato ;;
    manutencao) manutencao ;;
    rotinas) rotinas ;;
    *) uso ;;
esac
