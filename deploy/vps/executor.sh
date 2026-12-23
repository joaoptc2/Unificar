#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — quem roda as rotinas: o cron.php do PHP ou as
#  tarefas do Node (webapp/docs/migracao-total.md §8.5, §8.11 e §8.12)
#
#  Instalado pelo provisionar.sh como /usr/local/sbin/unificar-executor.
#  Roda como root. PREPARADO para o dia da virada e para o retorno; até lá o
#  executor continua "php" e ninguém precisa rodar nada além do "estado".
#
#      unificar-executor                       # = estado: o que vale agora
#      unificar-executor node --confirmar      # virada: §8.5 passos 1 e 4
#      unificar-executor travar-php --confirmar    # virada: §8.5 passo 3
#      unificar-executor php --confirmar       # retorno R1 (§8.12)
#      unificar-executor destravar-php --confirmar # retorno R1
#
#  O QUE CADA UM FAZ
#    estado         settings cron.executor, os timers do PHP e do Node, o
#                   PHP-FPM e se o usuário do banco do PHP está travado; sai
#                   com 1 se as rotinas puderem rodar nos DOIS lados ou, com
#                   o executor node e o systemd, em NENHUM (nenhum timer de
#                   tarefa do Node ligado: carga1-05). O cron.executor é lido
#                   pela regra única (executor_normalizado, lib/comum.sh).
#    node           desliga o unificar-cron.timer e espera o cron.php em
#                   andamento terminar; confere o cron por URL desligado
#                   (cron_secret vazio); grava cron.executor = node. NÃO liga
#                   os timers do Node: a primeira rodada de cada tarefa é à
#                   mão e conferida (§8.5 passo 6); depois, TAREFAS_NODE=1 no
#                   unificar.env e "provisionar.sh --somente webapp".
#    travar-php     ACCOUNT LOCK no usuário do banco do PHP (DB_USUARIO): o
#                   cron.php não conecta mais, nem por engano, nem pela
#                   hospedagem antiga. Recusa com o PHP-FPM no ar (o site
#                   inteiro cairia): no runbook, vem junto com o
#                   "systemctl disable --now php8.4-fpm" (§8.11, passo 7).
#    php            desliga os timers das tarefas do Node, espera as que
#                   estiverem rodando, fecha como falha (INTERROMPIDO) a
#                   mensagem da fila que derrubou a tarefa na 3ª tentativa
#                   (o PHP não a pegaria mais: vc-carga-03) e grava
#                   cron.executor = php.
#    destravar-php  ACCOUNT UNLOCK do usuário do PHP (antes de religar o
#                   PHP-FPM e o unificar-cron.timer).
#
#  Nada do PHP muda (nenhuma linha de código): a trava do lado dele é o
#  ACCOUNT LOCK; a do Node é o próprio comando das tarefas, que só roda com
#  cron.executor = node (e o GET_LOCK de cada tarefa).
#
#  SEM SYSTEMD (o ensaio local, num contêiner): os passos de timer e de
#  serviço são pulados com aviso e só os do banco rodam — é o que o
#  "ensaio-local.sh tarefas" usa para provar a troca e a trava.
#
#  A saída só tem nomes de unidades, estados e o nome do usuário do banco do
#  PHP (que é o da instalação): nenhuma senha, nenhum dado do banco.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

uso() {
    sed -n '9,14p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}

ACAO=estado
CONFIRMAR=0
ESPERA=${UNIFICAR_EXECUTOR_ESPERA:-3600}
while [[ $# -gt 0 ]]; do
    case $1 in
        estado | node | php | travar-php | destravar-php) ACAO=$1; shift ;;
        --confirmar) CONFIRMAR=1; shift ;;
        -h | --help) uso ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || erro "rode como root."
carregar_env "$ENV_ARQ"
DB_NOME=${DB_NOME:-portal_unificado}
DB_USUARIO=${DB_USUARIO:-unificar}
PHP_VERSAO=${PHP_VERSAO:-8.4}
BASE=${BASE:-/srv/unificar}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
[[ $DB_NOME =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "DB_NOME inválido no $ENV_ARQ"
[[ $DB_USUARIO =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "DB_USUARIO inválido no $ENV_ARQ"
[[ $PHP_VERSAO =~ ^[0-9]+\.[0-9]+$ ]] || erro "PHP_VERSAO inválido no $ENV_ARQ"

if [[ $ACAO != estado && $CONFIRMAR -ne 1 ]]; then
    erro "'$ACAO' muda quem roda as rotinas da produção: repita com --confirmar (e siga o runbook, webapp/docs/migracao-total.md §8.11)."
fi

# ---- systemd ----------------------------------------------------------------
# As duas pastas podem ser trocadas por variável só para os testes
# (implantacao.test.ts), com um systemctl falso no PATH.
TEM_SYSTEMD=0
[[ -d ${UNIFICAR_RUN_SYSTEMD:-/run/systemd/system} ]] && TEM_SYSTEMD=1
UNITS=${UNIFICAR_SYSTEMD_DIR:-/etc/systemd/system}

# Os timers das tarefas do Node instalados (um por tarefa, provisionar.sh).
timers_do_node() {
    local f
    for f in "$UNITS"/unificar-tarefa@*.timer; do
        [[ -e $f ]] && basename -- "$f"
    done
    return 0
}

estado_unit() {
    local u=$1 hab ativo
    if [[ $TEM_SYSTEMD -ne 1 ]]; then
        printf 'sem systemd'
        return 0
    fi
    hab=$(systemctl is-enabled "$u" 2>/dev/null || true)
    ativo=$(systemctl is-active "$u" 2>/dev/null || true)
    printf '%s, %s' "${hab:-ausente}" "${ativo:-?}"
}

# esperar_inativa UNIT... — espera cada unit oneshot terminar (até $ESPERA s).
esperar_inativa() {
    local u t
    [[ $TEM_SYSTEMD -eq 1 ]] || return 0
    for u in "$@"; do
        for ((t = 0; t < ESPERA; t += 5)); do
            case $(systemctl is-active "$u" 2>/dev/null || true) in
                active | activating | deactivating | reloading) ;;
                *) continue 2 ;;
            esac
            ((t % 60 == 0)) && msg "esperando $u terminar (a rodada em andamento não é interrompida)"
            sleep 5
        done
        erro "$u continua rodando depois de $ESPERA s: confira (journalctl -u $u) antes de seguir."
    done
}

# ---- banco ------------------------------------------------------------------
# A regra é a do Node (seg1-08): lib/comum.sh, ler_executor.
executor_atual() {
    ler_executor "$DB_NOME" || erro "não consegui ler settings em $DB_NOME (o root entra pelo socket?)"
}

gravar_executor() {
    mariadb "$DB_NOME" -e "INSERT INTO settings (setting_key, setting_value) VALUES ('cron.executor', '$1')
                           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    [[ $(executor_atual) == "$1" ]] || erro "cron.executor não ficou '$1'"
    ok "settings cron.executor = $1"
}

# usuario_php_travado → "sim", "não" ou "ausente" (MariaDB 10.4+: global_priv).
usuario_php_travado() {
    local v
    v=$(mariadb -N -B -e "SELECT COALESCE(JSON_VALUE(Priv, '$.account_locked'), 'false')
                          FROM mysql.global_priv WHERE User = '$DB_USUARIO' AND Host = 'localhost'" 2>/dev/null || true)
    # O MariaDB devolve 1/0 (ou true/false, conforme a versão) para o booleano.
    case $v in
        true | 1) printf 'sim' ;;
        false | 0) printf 'não' ;;
        *) printf 'ausente' ;;
    esac
}

conexoes_do_php() {
    mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE USER = '$DB_USUARIO'" 2>/dev/null || echo '?'
}

# cron_secret do config.php vazio? Só "vazio", "definido" ou "?" — o valor
# nunca sai daqui.
cron_por_url() {
    local cfg=$CONFIG_DIR/config.php php=/usr/bin/php$PHP_VERSAO
    [[ -x $php ]] || php=$(command -v php || true)
    [[ -r $cfg && -n $php ]] || { printf '?'; return 0; }
    # shellcheck disable=SC2016  # código PHP, não do shell
    "$php" -r '$c = @include $argv[1]; echo (is_array($c) && (string)($c["cron_secret"] ?? "") !== "") ? "definido" : "vazio";' "$cfg" 2>/dev/null || printf '?'
}

# ---- ações ------------------------------------------------------------------
estado() {
    local exe travado cron_t cron_s fpm t rc=0 timers=() ligados=0
    exe=$(executor_atual)
    travado=$(usuario_php_travado)
    mapfile -t timers < <(timers_do_node)
    msg "Quem roda as rotinas"
    printf '    cron.executor (settings):      %s\n' "${exe:-ausente (= php)}"
    cron_t=$(estado_unit unificar-cron.timer)
    cron_s=$(estado_unit unificar-cron.service)
    fpm=$(estado_unit "php$PHP_VERSAO-fpm.service")
    printf '    unificar-cron.timer (PHP):     %s\n' "$cron_t"
    printf '    unificar-cron.service (PHP):   %s\n' "$cron_s"
    printf '    php%s-fpm:                    %s\n' "$PHP_VERSAO" "$fpm"
    printf '    usuário %s no banco:    travado: %s\n' "$DB_USUARIO" "$travado"
    printf '    cron por URL (cron_secret):    %s\n' "$(cron_por_url)"
    if [[ ${#timers[@]} -eq 0 ]]; then
        printf '    timers das tarefas do Node:    nenhum instalado\n'
    fi
    for t in "${timers[@]}"; do
        printf '    %-30s %s\n' "$t:" "$(estado_unit "$t")"
        [[ $TEM_SYSTEMD -eq 1 ]] && systemctl is-enabled --quiet "$t" 2>/dev/null && ligados=$((ligados + 1))
    done

    if [[ $exe == node ]]; then
        if [[ $TEM_SYSTEMD -eq 1 ]] && { systemctl is-enabled --quiet unificar-cron.timer 2>/dev/null \
            || systemctl is-active --quiet unificar-cron.service 2>/dev/null; } && [[ $travado != sim ]]; then
            aviso "PERIGO: cron.executor = node e o cron.php do PHP pode rodar (timer ligado ou rodando, usuário do banco destravado). As rotinas rodariam nos DOIS lados: 'unificar-executor node --confirmar' desliga o timer; 'travar-php' tranca o banco."
            rc=1
        elif [[ $travado != sim ]]; then
            aviso "cron.executor = node, mas o usuário $DB_USUARIO do banco não está travado (§8.5 passo 3: 'unificar-executor travar-php --confirmar', com o PHP-FPM parado)."
        fi
        # Ninguém roda as rotinas (carga1-05): o cron.php fica desligado com o
        # executor node, e sem timer as tarefas do Node também não rodam. É o
        # estado certo só na janela da virada, entre o "node --confirmar" e a
        # primeira rodada à mão (§8.5 passo 6) — e o alarme vale lá também.
        if [[ $TEM_SYSTEMD -eq 1 && $ligados -eq 0 ]]; then
            aviso "PERIGO: cron.executor = node e nenhum timer de tarefa do Node ligado: NINGUÉM roda as rotinas (fila de e-mail, limpeza). Depois da primeira rodada à mão, TAREFAS_NODE=1 no unificar.env e 'provisionar.sh --somente webapp'."
            rc=1
        fi
        [[ $rc -eq 0 ]] && ok "executor único: o Node"
    else
        [[ -n $exe && $exe != php ]] && aviso "cron.executor = '$exe' não é 'php' nem 'node': as tarefas do Node não rodam (só com 'node'), o cron.php roda."
        [[ $ligados -gt 0 ]] && aviso "há timers do Node ligados com o executor PHP: eles rodam e não fazem nada (saem com 'executor é o PHP')."
        if [[ $TEM_SYSTEMD -eq 1 ]] && ! systemctl is-enabled --quiet unificar-cron.timer 2>/dev/null; then
            aviso "unificar-cron.timer desligado e cron.executor = php: NINGUÉM roda as rotinas agora (fila de e-mail, avisos, limpeza)."
        fi
        [[ $travado == sim ]] && aviso "o usuário $DB_USUARIO do banco está travado: o PHP (site e cron) não conecta."
        ok "executor único: o PHP"
    fi
    return $rc
}

virar_para_node() {
    msg "Executor → Node (§8.5)"
    if [[ $TEM_SYSTEMD -eq 1 ]]; then
        systemctl disable --now unificar-cron.timer >/dev/null 2>&1 || true
        esperar_inativa unificar-cron.service
        ok "unificar-cron.timer desligado; nenhum cron.php rodando"
    else
        aviso "sem systemd nesta máquina: o timer do PHP não foi tocado (ensaio)."
    fi
    case $(cron_por_url) in
        vazio) ok "cron por URL desligado (cron_secret vazio no config.php)" ;;
        definido) aviso "cron_secret DEFINIDO no config.php: esvazie-o ('cron_secret' => ''), senão quem souber o token roda o cron.php por URL (§8.5 passo 2). O Nginx do VPS já não executa cron.php, mas a hospedagem antiga, se existir, sim." ;;
        *) aviso "não consegui conferir o cron_secret do config.php: confira à mão (§8.5 passo 2)." ;;
    esac
    gravar_executor node
    if [[ $(usuario_php_travado) != sim ]]; then
        aviso "falta travar o usuário $DB_USUARIO do banco, junto com o PHP-FPM parado: 'unificar-executor travar-php --confirmar' (§8.5 passo 3, §8.11 passo 7)."
    fi
    msg "Próximos passos (§8.5 passo 6): a primeira rodada de cada tarefa à mão, conferindo o journal"
    local t
    while IFS= read -r t; do
        printf '      systemctl start %s && journalctl -u %s -n 20\n' "${t%.timer}.service" "${t%.timer}.service"
    done < <(timers_do_node)
    printf '      depois: TAREFAS_NODE=1 no unificar.env e provisionar.sh --somente webapp (liga os timers)\n'
}

# O last_error da linha que derrubou a tarefa da fila três vezes: o MESMO
# texto de Nucleo.FILA_EMAIL.erroInterrompido (packages/shared; conferido pelo
# executor-unico.test.ts).
readonly ERRO_INTERROMPIDO='A tarefa da fila parou no meio do envio desta mensagem três vezes (falta de memória, prazo ou parada); a mensagem não foi aceita pelo servidor.'

# fila_fechar_interrompidas — antes de devolver a fila ao PHP (vc-carga-03):
# no Node, a tentativa conta ao pegar a linha (carga2-01, XN28), então a que
# caiu na 3ª vez fica pending, attempts = 3 e reservada, e só a rodada
# seguinte do Node a leva a failed (INTERROMPIDO). O MailQueue::process do PHP
# reserva só attempts < 3: sem isto, ela ficaria pendente para sempre, sem
# aparecer como falha nem como retida. Faz o que a próxima rodada do Node
# faria. Com o systemd, as tarefas do Node já pararam (esperar_inativa): toda
# reserva que sobrou é de uma rodada morta. Sem ele (o ensaio), só as
# reservas vencidas (10 min), a regra do próprio Node. Na saída, só a contagem.
fila_fechar_interrompidas() {
    local cond n
    cond='reserved_at IS NOT NULL'
    [[ $TEM_SYSTEMD -eq 1 ]] || cond='reserved_at < NOW() - INTERVAL 10 MINUTE'
    n=$(mariadb -N -B --default-character-set=utf8mb4 "$DB_NOME" -e "UPDATE mail_queue
           SET status = 'failed', last_error = '$ERRO_INTERROMPIDO', error_code = 'INTERROMPIDO',
               reserved_by = NULL, reserved_at = NULL
         WHERE status = 'pending' AND attempts >= 3 AND $cond;
        SELECT ROW_COUNT();") || erro "não consegui fechar as mensagens interrompidas da fila em $DB_NOME"
    if [[ $n == 0 ]]; then
        ok "fila: nenhuma mensagem interrompida pelo Node na 3ª tentativa"
    else
        ok "fila: $n mensagem(ns) interrompida(s) pelo Node na 3ª tentativa fechada(s) como falha (INTERROMPIDO), como a próxima rodada do Node faria"
    fi
}

voltar_para_php() {
    msg "Executor → PHP (retorno R1, §8.12)"
    local timers=() t servicos=()
    mapfile -t timers < <(timers_do_node)
    if [[ $TEM_SYSTEMD -eq 1 && ${#timers[@]} -gt 0 ]]; then
        systemctl disable --now "${timers[@]}" >/dev/null 2>&1 || true
        for t in "${timers[@]}"; do servicos+=("${t%.timer}.service"); done
        esperar_inativa "${servicos[@]}"
        ok "timers das tarefas do Node desligados; nenhuma tarefa rodando"
    elif [[ $TEM_SYSTEMD -ne 1 ]]; then
        aviso "sem systemd nesta máquina: os timers do Node não foram tocados (ensaio)."
    fi
    fila_fechar_interrompidas
    gravar_executor php
    printf '    próximos passos: TAREFAS_NODE=0 no unificar.env; unificar-executor destravar-php --confirmar;\n'
    printf '    systemctl enable --now php%s-fpm unificar-cron.timer\n' "$PHP_VERSAO"
}

travar_php() {
    msg "ACCOUNT LOCK no usuário $DB_USUARIO do banco (§8.5 passo 3)"
    [[ $(usuario_php_travado) != ausente ]] || erro "o usuário $DB_USUARIO@localhost não existe no MariaDB"
    if [[ $TEM_SYSTEMD -eq 1 ]] && systemctl is-active --quiet "php$PHP_VERSAO-fpm.service"; then
        erro "o php$PHP_VERSAO-fpm está no ar: travar o usuário agora derrubaria o site inteiro. No runbook, primeiro 'systemctl disable --now php$PHP_VERSAO-fpm' (§8.11 passo 7)."
    fi
    if [[ $TEM_SYSTEMD -eq 1 ]] && systemctl is-active --quiet unificar-cron.service; then
        erro "o cron.php está rodando agora: 'unificar-executor node --confirmar' espera ele terminar e desliga o timer."
    fi
    mariadb -e "ALTER USER '$DB_USUARIO'@'localhost' ACCOUNT LOCK"
    [[ $(usuario_php_travado) == sim ]] || erro "o ACCOUNT LOCK não pegou"
    ok "usuário $DB_USUARIO@localhost travado: o PHP (cron.php e site) não conecta mais"
    local n
    n=$(conexoes_do_php)
    [[ $n == 0 ]] || aviso "$n conexão(ões) do $DB_USUARIO ainda aberta(s): o ACCOUNT LOCK só barra as novas (SHOW PROCESSLIST; KILL <id>)."
}

destravar_php() {
    msg "ACCOUNT UNLOCK no usuário $DB_USUARIO do banco (retorno)"
    [[ $(usuario_php_travado) != ausente ]] || erro "o usuário $DB_USUARIO@localhost não existe no MariaDB"
    mariadb -e "ALTER USER '$DB_USUARIO'@'localhost' ACCOUNT UNLOCK"
    [[ $(usuario_php_travado) == não ]] || erro "o ACCOUNT UNLOCK não pegou"
    ok "usuário $DB_USUARIO@localhost destravado"
    [[ $(executor_atual) == node ]] && aviso "cron.executor ainda é 'node': rode 'unificar-executor php --confirmar' antes de religar o unificar-cron.timer."
    return 0
}

[[ $TEM_SYSTEMD -eq 1 ]] || aviso "sem systemd nesta máquina (ensaio local?): só os passos do banco valem."
case $ACAO in
    estado) estado ;;
    node) virar_para_node ;;
    php) voltar_para_php ;;
    travar-php) travar_php ;;
    destravar-php) destravar_php ;;
esac
