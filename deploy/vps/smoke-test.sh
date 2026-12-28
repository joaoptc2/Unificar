#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — conferência de fumaça do servidor (smoke test)
#
#  Uso:
#    smoke-test.sh [opções] <url-base>
#    smoke-test.sh https://portal.exemplo.com.br
#    sudo smoke-test.sh --raiz /srv/unificar/portal https://portal.exemplo.com.br
#    smoke-test.sh --ip 203.0.113.10 -k https://portal.exemplo.com.br   (antes do DNS)
#
#  Opções:
#    --ip IP            Fala com ESTE endereço em vez de resolver o nome (curl
#                       --resolve). É o que permite testar o VPS antes da troca
#                       de DNS, com o nome verdadeiro (SNI e server_name certos).
#    -k, --inseguro     Aceita certificado não verificado (autoassinado do ensaio
#                       ou da primeira subida, antes do certbot). Os cabeçalhos
#                       continuam sendo conferidos.
#    --http-base URL    Endereço http para conferir o redirecionamento para https
#                       (padrão: o mesmo nome, porta 80). "nao" pula a conferência.
#    --raiz DIR         Pasta servida NESTA máquina (precisa de root). Planta
#                       iscas com segredo aleatório nas pastas internas, como o
#                       Core\Exposicao faz, e PHP de verdade em uploads/ — e
#                       confere que nada disso sai nem executa. Tudo é apagado
#                       no fim, mesmo se o script for interrompido.
#    --log-acesso ARQ   Access log do Nginx. Confere que as rotas do canal de
#                       denúncias NÃO são registradas (e que as outras são).
#    --app              O app novo está publicado em /app/ (WEBAPP_PUBLICAR=1):
#                       confere o proxy para o Node — cabeçalhos sem duplicata
#                       (a CSP é a do Node, o HSTS é o do Nginx), cache, saúde
#                       da API, a negação de caminhos que escapam de /app/,
#                       os Documentos, partes 1 e 2 (telas, Dashboard,
#                       indicadores e planos, API só com sessão, limites de
#                       corpo do Nginx iguais aos da API — a gravação de
#                       documento e a importação CSV — e, com --raiz, a
#                       pasta uploads/documentos dividida com o PHP), a
#                       Manutenção (telas, API só com sessão, limites de
#                       corpo das rotas com arquivo e, com --raiz, a raiz
#                       privada storage/uploads/manutencao só do Node), o
#                       chat (API e anexos só com sessão, 11 MB na mensagem
#                       com anexo e 1 MB no resto), o RH (partes a, b e d:
#                       telas, API e downloads só com sessão e os limites
#                       de corpo dele; na parte d, a busca global só por
#                       POST, sem ecoar o termo), o Meu espaço e o
#                       Assistente (telas, API só com sessão, 1 MB de
#                       corpo), o service worker (a API fora do cache) e,
#                       com --log-acesso, o canal sem rastro e o termo da
#                       busca do RH fora do log.
#    --app-porta N      Porta do Node NESTA máquina (127.0.0.1:N, a
#                       WEBAPP_PORTA): confere o gerador de PDF de verdade
#                       (/app/api/healthz/pdf, que pelo domínio dá 404).
#    --tarefas          As rotinas NESTA máquina (precisa de root): o
#                       executor único (unificar-executor estado: nunca as
#                       rotinas nos dois lados, nem em nenhum), a unit modelo
#                       e um timer por tarefa do Node instalados e válidos (a
#                       retenção do chat gravando só na pasta dos anexos), e
#                       — com cron.executor = node — o registro da última
#                       execução de cada tarefa sem falha E recente (fila-email
#                       e meu-lembretes há até 15 min, manutencao-rotina,
#                       documentos-vencimentos e rh-rotina há até 3 h,
#                       limpeza e chat-retencao há até 26 h) e o comprovante
#                       do backup do dia. Só nomes, estados e contagens na
#                       saída.
#                       Sem url-base ("smoke-test.sh --tarefas"), só isso.
#                       No modo sem PHP, também: unificar-cron.timer
#                       desligado e TODOS os timers do Node ligados.
#    --sem-php          O modo "sem PHP" da virada (webapp/docs/virada.md V19):
#                       as conferências do app (--app) passam a ser as
#                       principais e as do PHP saem; entram: "/" → 302 para
#                       /app/, "/index.php?..." → 302 (nunca 301 enquanto vale
#                       a contingência) para dentro de /app/, o canal antigo
#                       redirecionado sem a query e sem log, o PHP-FPM fora
#                       (com root) e o access log sem m=/page=. Como root, o
#                       modo é lido do unificar.env (PHP_PUBLICAR=0) quando a
#                       opção não vem. Sem ela (o modo PHP), igual a antes: é o
#                       do R2 até a manhã de D+1.
#    --r2               O modo PHP da contingência R2, com os acréscimos do
#                       Nginx (R2_ACRESCIMOS=1; webapp/docs/virada.md V38):
#                       /app/ e qualquer /app/... → 302 para "/" com
#                       Clear-Site-Data e sem cache, /app/sw.js → 200 com o
#                       service worker que se desregistra, as rotas novas do
#                       canal → 302 para o canal do PHP sem protocolo nem
#                       chave e (com --log-acesso) sem linha no access log nem
#                       no error log. Não combina com --app nem --sem-php.
#    --enderecos-permanentes
#                       Depois da limpeza de D+1 (ENDERECOS_ANTIGOS_PERMANENTE=1
#                       no webapp.env; virada.md V27): no modo sem PHP, os
#                       endereços antigos com destino exato e o canal antigo
#                       passam a responder 301 (e um 302 vira falha). Como
#                       root, lido do webapp.env (o WEBAPP_ENV do unificar.env,
#                       senão /etc/unificar/webapp.env) quando a opção não vem.
#    --log-erro ARQ     Error log do Nginx (padrão: o unificar.error.log ao lado
#                       do --log-acesso): com --app e --log-acesso, a tela do
#                       canal completa (tela, arquivos e API sem rastro) não
#                       deixa linha nem nele.
#
#  Com --raiz (root), o resultado da rodada vai para SMOKE_ESTADO (variável
#  de ambiente, senão a linha SMOKE_ESTADO= do unificar.env, senão
#  /var/lib/unificar/smoke/ultimo.json): {"fim","ok","falhas","conferencias"},
#  0644, gravado por troca de nome. É o que o checkup do app mostra em
#  "Exposição das pastas" (porte-administracao.md AD103) — o Node só lê.
#
#  Sai com 0 se tudo passou e 1 se qualquer conferência falhou.
#
#  POR QUE EXISTE
#  --------------
#  O Core\Exposicao (checkup do sistema) faz este teste por dentro, mas no VPS
#  ele esbarra em duas coisas de propósito: o código é somente leitura para o
#  usuário do site (a isca não pode ser gravada em core/, sql/, scripts/...) e
#  a isca de controle dele tem nome começado por ponto, que o Nginx recusa
#  antes de olhar a pasta. Este script faz o mesmo teste por FORA, com iscas
#  de nome comum — o que prova a regra da PASTA, e não só a de arquivo oculto.
#
#  O critério é o mesmo do Core\Exposicao: o que prova exposição é o SEGREDO
#  voltar, não o código 200; e uma recusa só vale como prova se a isca de
#  controle (gravada numa pasta que TEM de ser servida) voltou pelo mesmo
#  endereço — senão o 404 pode ter vindo de outro servidor.
# ============================================================================
set -uo pipefail

IP=""
INSEGURO=0
HTTP_BASE=""
RAIZ=""
LOG_ACESSO=""
R2=0
APP=0
APP_PORTA=""
TAREFAS=0
BASE=""
SEM_PHP=""
LOG_ERRO=""
PERMANENTES=""

uso() {
    sed -n '4,116p' "$0" | sed 's/^#  \{0,1\}//'
    exit 2
}

while [[ $# -gt 0 ]]; do
    case $1 in
        --ip) IP=${2:?--ip precisa de um endereço}; shift 2 ;;
        -k|--inseguro) INSEGURO=1; shift ;;
        --http-base) HTTP_BASE=${2:?--http-base precisa de um endereço}; shift 2 ;;
        --raiz) RAIZ=${2:?--raiz precisa de uma pasta}; shift 2 ;;
        --log-acesso) LOG_ACESSO=${2:?--log-acesso precisa de um arquivo}; shift 2 ;;
        --app) APP=1; shift ;;
        --app-porta) APP_PORTA=${2:?--app-porta precisa de uma porta}; shift 2 ;;
        --tarefas) TAREFAS=1; shift ;;
        --sem-php) SEM_PHP=1; shift ;;
        --r2) R2=1; shift ;;
        --enderecos-permanentes) PERMANENTES=1; shift ;;
        --log-erro) LOG_ERRO=${2:?--log-erro precisa de um arquivo}; shift 2 ;;
        -h|--help) uso ;;
        -*) echo "opção desconhecida: $1" >&2; uso ;;
        *) BASE=$1; shift ;;
    esac
done
# Só --tarefas, sem url-base: só a seção 8 (as rotinas desta máquina), sem
# falar com o site — para o monitoramento conferir o frescor das tarefas.
SO_TAREFAS=0
if [[ -z $BASE ]]; then
    [[ $TAREFAS -eq 1 && -z $RAIZ && -z $LOG_ACESSO && $APP -eq 0 && -z $APP_PORTA ]] || uso
    SO_TAREFAS=1
else
    BASE=${BASE%/}
    [[ $BASE =~ ^https?://[^/]+ ]] || { echo "url-base inválida: $BASE" >&2; exit 2; }
fi

ESQUEMA=${BASE%%://*}
HOSTPORTA=${BASE#*://}; HOSTPORTA=${HOSTPORTA%%/*}
HOST=${HOSTPORTA%%:*}
if [[ -z $HTTP_BASE ]]; then
    HTTP_BASE="http://$HOST"
fi

if [[ $TAREFAS -eq 1 && $EUID -ne 0 ]]; then
    echo "--tarefas precisa de root (lê o unificar.env e o banco pelo socket)." >&2
    exit 2
fi
# O modo: a opção, senão (como root) o PHP_PUBLICAR do unificar.env.
ENV_SMOKE=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
if [[ -z $SEM_PHP ]]; then
    SEM_PHP=0
    if [[ $EUID -eq 0 && -r $ENV_SMOKE ]] && [[ $(sed -n 's/^PHP_PUBLICAR=//p' "$ENV_SMOKE" | tail -1 | tr -d "\"'") == 0 ]]; then
        SEM_PHP=1
    fi
fi
# O código dos endereços antigos com destino exato e do canal antigo (V27):
# a opção, senão (como root) o ENDERECOS_ANTIGOS_PERMANENTE do webapp.env.
if [[ -z $PERMANENTES ]]; then
    PERMANENTES=0
    if [[ $EUID -eq 0 ]]; then
        ENV_WEBAPP_SMOKE=/etc/unificar/webapp.env
        if [[ -r $ENV_SMOKE ]]; then
            v=$(sed -n 's/^WEBAPP_ENV=//p' "$ENV_SMOKE" | tail -1 | tr -d "\"'")
            [[ -n $v ]] && ENV_WEBAPP_SMOKE=$v
        fi
        if [[ -r $ENV_WEBAPP_SMOKE ]] \
            && [[ $(sed -n 's/^ENDERECOS_ANTIGOS_PERMANENTE=//p' "$ENV_WEBAPP_SMOKE" | tail -1 | tr -d "\"'") == 1 ]]; then
            PERMANENTES=1
        fi
    fi
fi
CODIGO_ANTIGO=302; OUTRO_CODIGO=301
[[ $PERMANENTES -eq 1 ]] && { CODIGO_ANTIGO=301; OUTRO_CODIGO=302; }
if [[ $R2 -eq 1 && ( $SEM_PHP -eq 1 || $APP -eq 1 ) ]]; then
    echo "--r2 é o modo PHP da contingência: não combina com --sem-php nem com --app." >&2
    exit 2
fi
# Sem o PHP, o app é o portal: as conferências dele são as principais.
if [[ $SEM_PHP -eq 1 && $SO_TAREFAS -eq 0 ]]; then
    APP=1
fi
if [[ -n $LOG_ACESSO && -z $LOG_ERRO ]]; then
    LOG_ERRO=$(dirname -- "$LOG_ACESSO")/unificar.error.log
fi
if [[ -n $RAIZ ]]; then
    [[ $EUID -eq 0 ]] || { echo "--raiz precisa de root (as iscas são gravadas em pastas do site)." >&2; exit 2; }
    # Sem o PHP, depois da limpeza de D+1, o código PHP saiu e ficam uploads/ e storage/ (V40).
    [[ -f $RAIZ/index.php || ( $SEM_PHP -eq 1 && -d $RAIZ/uploads ) ]] \
        || { echo "--raiz $RAIZ não tem index.php (nem, sem o PHP, uploads/): não é a pasta servida." >&2; exit 2; }
fi

TMP=$(mktemp -d)
ISCAS=()          # arquivos plantados (apagados no fim)
PASTAS_CRIADAS=() # pastas que não existiam (removidas no fim, se vazias)
# shellcheck disable=SC2317  # chamada pelo trap
limpar() {
    local f i
    for f in "${ISCAS[@]}"; do
        rm -f -- "$f"
    done
    # Ordem inversa: a mais funda primeiro. rmdir, e não rm -rf: se o sistema
    # gravou algo de verdade numa pasta nova nesse meio-tempo, ela fica.
    for ((i = ${#PASTAS_CRIADAS[@]} - 1; i >= 0; i--)); do
        rmdir -- "${PASTAS_CRIADAS[i]}" 2>/dev/null || true
    done
    rm -rf -- "$TMP"
}
trap limpar EXIT
trap 'exit 130' INT TERM

FALHAS=0
TOTAL=0
ok()    { TOTAL=$((TOTAL + 1)); printf '  \033[32mok\033[0m    %s\n' "$*"; }
falha() { TOTAL=$((TOTAL + 1)); FALHAS=$((FALHAS + 1)); printf '  \033[31mFALHA\033[0m %s\n' "$*"; }
titulo() { printf '\n\033[1m%s\033[0m\n' "$*"; }

# buscar URL [args extras do curl...] — grava corpo e cabeçalhos em $TMP e
# devolve o código HTTP em $COD (000 quando não houve resposta).
buscar() {
    local url=$1
    shift
    local opcoes=(-s --path-as-is --max-time 15 -o "$TMP/corpo" -D "$TMP/cab" -w '%{http_code}')
    [[ $INSEGURO -eq 1 ]] && opcoes+=(-k)
    if [[ -n $IP ]]; then
        local h p hp
        hp=${url#*://}; hp=${hp%%/*}
        h=${hp%%:*}
        if [[ $hp == *:* ]]; then p=${hp##*:}; elif [[ $url == https://* ]]; then p=443; else p=80; fi
        # Com --ip a ideia é falar com AQUELE endereço: um proxy no caminho
        # resolveria o nome por conta própria (o DNS antigo, antes da troca).
        opcoes+=(--resolve "$h:$p:$IP" --noproxy '*')
    fi
    : >"$TMP/corpo"; : >"$TMP/cab"
    COD=$(curl "${opcoes[@]}" "$@" "$url" 2>/dev/null) || true
    [[ -n $COD ]] || COD=000
}

# cabecalho NOME — valor (sem CR) do cabeçalho na última resposta; vazio se não veio.
cabecalho() {
    grep -i "^$1:" "$TMP/cab" | head -1 | cut -d: -f2- | sed 's/^ *//; s/\r$//'
}
quantos() {
    grep -ci "^$1:" "$TMP/cab" || true
}

# negado CAMINHO [SEGREDO] — tem de responder 403/404, e o segredo (se houver)
# não pode estar no corpo.
negado() {
    local caminho=$1 segredo=${2:-}
    buscar "$BASE$caminho"
    if [[ -n $segredo ]] && grep -qF -- "$segredo" "$TMP/corpo"; then
        falha "$caminho → EXPOSTO: o segredo da isca voltou (HTTP $COD)"
        return
    fi
    case $COD in
        403|404) ok "$caminho → $COD" ;;
        000) falha "$caminho → sem resposta" ;;
        *) falha "$caminho → HTTP $COD (esperado 403 ou 404)" ;;
    esac
}

# ---------------------------------------------------------------------------
# prazo_da_tarefa NOME — minutos sem uma execução "ok" que ainda contam como
# em dia (carga1-05): mais ou menos o dobro do intervalo da agenda, com a
# folga do RandomizedDelaySec e de uma rodada longa. fila-email (a cada 5
# min): 15; manutencao-rotina, documentos-vencimentos e rh-rotina (de hora
# em hora, aos :05): 3 h; limpeza (diária, 04:20) e chat-retencao (diária,
# 03:40): 26 h. Tarefa nova sem prazo aqui: a diária — a de hora em hora
# entra na lista ao lado.
prazo_da_tarefa() {
    case $1 in
        fila-email | meu-lembretes) printf '15' ;; # meu-lembretes: a cada 5 min (etapa 8)
        manutencao-rotina | documentos-vencimentos | rh-rotina) printf '180' ;;
        limpeza | chat-retencao) printf '1560' ;;
        *) printf '1560' ;;
    esac
}

# conferir_tarefas — a seção 8 (--tarefas): executor único, units das
# tarefas e, com cron.executor = node, o registro (situação e frescor) de
# cada uma e o comprovante do backup do dia. Sem url-base, só ela roda.
conferir_tarefas() {
    titulo "8. Rotinas: executor único e tarefas agendadas do Node"
    ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
    EXECUTOR=${UNIFICAR_EXECUTOR:-/usr/local/sbin/unificar-executor}
    UNITS=${UNIFICAR_SYSTEMD_DIR:-/etc/systemd/system}
    # Só as chaves que interessam, sem executar o arquivo (é do root, 600).
    valor_do_env() { sed -n "s/^$1=//p" "$ENV_ARQ" 2>/dev/null | tail -1 | tr -d "\"'"; }
    DB_T=$(valor_do_env DB_NOME); DB_T=${DB_T:-portal_unificado}
    COMPROVANTE_T=$(valor_do_env BACKUP_COMPROVANTE)
    COMPROVANTE_T=${COMPROVANTE_T:-/var/lib/unificar/backup-comprovante/ultimo.json}
    if [[ -x $EXECUTOR ]] && "$EXECUTOR" estado >"$TMP/executor" 2>&1; then
        ok "executor único: $(grep -o 'executor único: o [A-Za-z]*' "$TMP/executor" | head -1 | cut -d: -f2 | sed 's/^ //')"
    else
        falha "executor: $(grep -E 'PERIGO|ERRO' "$TMP/executor" 2>/dev/null | head -1 || echo "não consegui rodar $EXECUTOR estado")"
    fi
    if [[ ! $DB_T =~ ^[A-Za-z0-9_]{1,64}$ ]]; then
        falha "DB_NOME inválido em $ENV_ARQ"
    fi
    # A regra de leitura do cron.executor é a do Node e do unificar-executor
    # (seg1-08; executor_normalizado em lib/comum.sh): sem espaço ASCII
    # nenhum, minúsculas. --raw: o valor cru, sem o escape do -B.
    if exe_t=$(mariadb -N -B --raw --default-character-set=utf8mb4 "$DB_T" -e "SELECT setting_value FROM settings WHERE setting_key = 'cron.executor'" 2>/dev/null); then
        exe_t=$(LC_ALL=C tr -d ' \t\n\r\v\f' <<<"$exe_t" | LC_ALL=C tr '[:upper:]' '[:lower:]')
    else
        falha "não consegui ler cron.executor em $DB_T (banco fora do ar?)"
        exe_t='?'
    fi
    tarefas_t=()
    for f in "$UNITS"/unificar-tarefa@*.timer; do
        [[ -e $f ]] || continue
        t=${f##*/unificar-tarefa@}
        tarefas_t+=("${t%.timer}")
    done
    # As tarefas que TÊM de ter timer: as que o dist/tarefas.js publicado
    # declara (--listar, como o usuário do Node, pelo ExecStart da unit
    # modelo) e, no mínimo, as desta versão — um timer que faltou na
    # instalação (a rotina da Manutenção parada, sem aviso) reprova aqui.
    USUARIO_WEBAPP_T=${USUARIO_WEBAPP:-unificar-webapp}
    esperadas_t=(fila-email limpeza manutencao-rotina documentos-vencimentos chat-retencao rh-rotina meu-lembretes)
    exec_t=$(sed -n 's/^ExecStart=//p' "$UNITS/unificar-tarefa@.service" 2>/dev/null | head -1)
    node_t=${exec_t%% *}
    js_t=$(grep -o '[^ ]*/dist/tarefas\.js' <<<"$exec_t" | head -1)
    if [[ -x $node_t && -f $js_t ]] && id "$USUARIO_WEBAPP_T" >/dev/null 2>&1 &&
        listadas_t=$(cd / && setpriv --reuid="$USUARIO_WEBAPP_T" --regid="$USUARIO_WEBAPP_T" --init-groups --no-new-privs -- \
            env -i PATH=/usr/bin:/bin HOME=/nonexistent "$node_t" "$js_t" --listar 2>/dev/null) &&
        [[ $listadas_t == *'"nome"'* ]]; then
        mapfile -t do_codigo_t < <(grep -o '"nome":"[a-z][a-z0-9-]*"' <<<"$listadas_t" | cut -d'"' -f4)
        ok "tarefas declaradas pelo dist/tarefas.js publicado: ${do_codigo_t[*]}"
        esperadas_t+=("${do_codigo_t[@]}")
    else
        falha "não consegui listar as tarefas do dist/tarefas.js publicado (ExecStart da unit modelo: '${exec_t:-ausente}'); confiro só as desta versão"
    fi
    mapfile -t esperadas_t < <(printf '%s\n' "${esperadas_t[@]}" | sort -u)
    for t in "${esperadas_t[@]}"; do
        if [[ -f $UNITS/unificar-tarefa@$t.timer ]]; then
            ok "tarefa $t tem timer instalado ($(sed -n 's/^OnCalendar=//p' "$UNITS/unificar-tarefa@$t.timer" | head -1))"
        else
            falha "tarefa $t SEM timer em $UNITS (sudo provisionar.sh --somente webapp)"
        fi
    done
    if [[ -f $UNITS/unificar-tarefa@.service && ${#tarefas_t[@]} -gt 0 ]]; then
        ok "unit modelo e ${#tarefas_t[@]} timer(s) das tarefas instalados: ${tarefas_t[*]}"
        if command -v systemd-analyze >/dev/null && SYSTEMD_UNIT_PATH="$UNITS:" systemd-analyze verify "$UNITS"/unificar-tarefa@*.timer >"$TMP/verify" 2>&1 && [[ ! -s $TMP/verify ]]; then
            ok "systemd-analyze verify das tarefas sem aviso"
        else
            falha "systemd-analyze verify das tarefas: $(head -c 200 "$TMP/verify" 2>/dev/null | tr '\n' ' ')"
        fi
    else
        falha "unit modelo ou timers das tarefas ausentes em $UNITS (sudo provisionar.sh --somente webapp)"
    fi
    # A retenção do chat grava SÓ na pasta dos anexos (o complemento dela).
    conf_chat=$UNITS/unificar-tarefa@chat-retencao.service.d/anexos.conf
    if [[ -f $UNITS/unificar-tarefa@chat-retencao.timer ]]; then
        rw_chat=$(grep '^ReadWritePaths=' "$conf_chat" 2>/dev/null || true)
        if [[ $rw_chat =~ ^ReadWritePaths=-?/[^[:space:]]+/uploads/chat/attachments$ ]] \
            && ! grep -q '^ReadWritePaths=' "$UNITS/unificar-tarefa@.service" 2>/dev/null; then
            ok "chat-retencao grava só em ${rw_chat#ReadWritePaths=}"
        else
            falha "chat-retencao: complemento anexos.conf ausente ou com outra gravação ('${rw_chat:-nenhuma}'): sudo provisionar.sh --somente webapp"
        fi
    fi
    # Sem o PHP (V22): o cron.php nunca volta (timer desligado) e as rotinas
    # são todas do Node (executor node e cada timer ligado). Sem o systemd no
    # ar (o ensaio local), "ligado" é o link em timers.target.wants.
    if [[ $SEM_PHP -eq 1 ]]; then
        unit_ligada() {
            if [[ -d /run/systemd/system ]]; then
                systemctl is-enabled --quiet "$1" 2>/dev/null
            else
                [[ -L $UNITS/timers.target.wants/$1 ]]
            fi
        }
        if unit_ligada unificar-cron.timer; then
            falha "unificar-cron.timer LIGADO no modo sem PHP (o cron.php rodaria com o Node)"
        else
            ok "unificar-cron.timer desligado (o cron.php não volta)"
        fi
        if [[ $exe_t == node ]]; then ok "cron.executor = node"; else falha "cron.executor = '${exe_t:-ausente}' no modo sem PHP (unificar-executor node --confirmar)"; fi
        n_lig=0
        for t in "${tarefas_t[@]}"; do
            if unit_ligada "unificar-tarefa@$t.timer"; then
                n_lig=$((n_lig + 1))
            else
                falha "timer da tarefa $t DESLIGADO no modo sem PHP (TAREFAS_NODE=1 e provisionar --somente webapp)"
            fi
        done
        [[ $n_lig -eq ${#tarefas_t[@]} && $n_lig -gt 0 ]] && ok "os $n_lig timers das tarefas do Node ligados"
    fi
    if [[ $exe_t == node ]]; then
        for t in "${tarefas_t[@]}"; do
            reg=$(mariadb -N -B "$DB_T" -e "SELECT CONCAT_WS('|', JSON_VALUE(setting_value, '$.situacao'), JSON_VALUE(setting_value, '$.fim')) FROM settings WHERE setting_key = 'tarefas.$t.ultima_execucao'" 2>/dev/null || true)
            sit=${reg%%|*}
            fim_reg=""; [[ $reg == *'|'* ]] && fim_reg=${reg#*|}
            case $sit in
                ok)
                    # Frescor (carga1-05): um registro "ok" de dias atrás não
                    # prova que a tarefa roda. O "fim" é a hora de São Paulo.
                    prazo_t=$(prazo_da_tarefa "$t")
                    if ! fim_s=$(TZ=America/Sao_Paulo date -d "$fim_reg" +%s 2>/dev/null); then
                        falha "tarefa $t: registro sem a hora do fim"
                    elif idade_t=$((($(date +%s) - fim_s) / 60)); [[ $idade_t -gt $prazo_t ]]; then
                        falha "tarefa $t: última execução ok, mas há $idade_t min (prazo $prazo_t min): o timer parou? (systemctl list-timers 'unificar-tarefa@*')"
                    else
                        ok "tarefa $t: última execução ok, há $idade_t min (prazo $prazo_t)"
                    fi
                    ;;
                recusada) falha "tarefa $t: última execução RECUSADA (limpeza sem o comprovante do backup do dia?)" ;;
                # carga2-02: a fila parou numa falha de configuração (senha,
                # servidor, DNS...) e as mensagens esperam o conserto.
                retida) falha "tarefa $t: última execução RETIDA: a fila espera o conserto da configuração do e-mail (Administração > E-mail)" ;;
                falha) falha "tarefa $t: última execução FALHOU (journalctl -u unificar-tarefa@$t)" ;;
                *) falha "tarefa $t: nenhuma execução registrada (rode à mão: systemctl start unificar-tarefa@$t)" ;;
            esac
        done
        fim_t=$(sed -n 's/.*"fim":"\([0-9-]\{10\}\) .*/\1/p' "$COMPROVANTE_T" 2>/dev/null || true)
        if [[ -n $fim_t && $fim_t == "$(TZ=America/Sao_Paulo date +%F)" ]]; then
            ok "comprovante do backup do dia: $fim_t"
        else
            falha "comprovante do backup do dia ausente ou antigo (${fim_t:-nenhum}) em $COMPROVANTE_T: a limpeza de hoje é recusada"
        fi
    else
        ok "cron.executor = ${exe_t:-ausente (php)}: as rotinas são do cron.php; o registro das tarefas do Node não se aplica"
    fi
}

# Resultado da rodada com --raiz para o checkup do app ("Exposição das
# pastas", AD103). Só a data, o veredito e as contagens — nada de caminho,
# segredo de isca ou trecho de resposta. Nunca muda o código de saída.
gravar_estado_smoke() {
    local ok_json=$1 env_arq=${UNIFICAR_ENV:-/etc/unificar/unificar.env} destino tmp
    [[ -n $RAIZ && $(id -u) -eq 0 ]] || return 0
    destino=${SMOKE_ESTADO:-$(sed -n 's/^SMOKE_ESTADO=//p' "$env_arq" 2>/dev/null | tail -1 | tr -d "\"'")}
    destino=${destino:-/var/lib/unificar/smoke/ultimo.json}
    if [[ ! $destino =~ ^/[A-Za-z0-9._/-]+\.json$ ]]; then
        printf 'SMOKE_ESTADO inválido (%s): o resultado NÃO foi gravado para o checkup.\n' "$destino" >&2
        return 0
    fi
    install -d -m 0755 "$(dirname -- "$destino")" 2>/dev/null || true
    if ! tmp=$(mktemp "$(dirname -- "$destino")/.smoke.XXXXXX" 2>/dev/null); then
        printf 'não consegui gravar em %s: o resultado NÃO foi registrado para o checkup.\n' "$(dirname -- "$destino")" >&2
        return 0
    fi
    if printf '{"fim":"%s","ok":%s,"falhas":%d,"conferencias":%d}\n' \
        "$(TZ=America/Sao_Paulo date '+%F %T')" "$ok_json" "$FALHAS" "$TOTAL" >"$tmp" \
        && chmod 0644 "$tmp" && mv -f -- "$tmp" "$destino"; then
        printf 'Resultado gravado em %s (o checkup do app lê).\n' "$destino"
    else
        rm -f -- "$tmp"
        printf 'não consegui gravar %s: o resultado NÃO foi registrado para o checkup.\n' "$destino" >&2
    fi
}

# resumo — o veredito da rodada e o código de saída. A rodada só de
# --tarefas não grava o estado do checkup (não conferiu as pastas).
resumo() {
    local onde=${BASE:-esta máquina (só --tarefas)}
    printf '\n'
    if [[ $FALHAS -eq 0 ]]; then
        printf '\033[32mTUDO CERTO\033[0m: %d conferências passaram em %s\n' "$TOTAL" "$onde"
        [[ $SO_TAREFAS -eq 1 ]] || gravar_estado_smoke true
        exit 0
    fi
    [[ $SO_TAREFAS -eq 1 ]] || gravar_estado_smoke false
    printf '\033[31m%d de %d conferências FALHARAM\033[0m em %s\n' "$FALHAS" "$TOTAL" "$onde"
    exit 1
}

if [[ $SO_TAREFAS -eq 1 ]]; then
    conferir_tarefas
    resumo
fi

# ---------------------------------------------------------------------------
# Modo sem PHP (V19): a entrada do portal é o app; os endereços antigos vão
# ao tradutor com 302 (nunca 301 enquanto a contingência vale, §8.7) e, depois
# da limpeza de D+1 (--enderecos-permanentes, V27), com 301 quando o destino é
# exato; sem destino exato, sem destino e o POST antigo, sempre 302/303.
conferir_entrada_sem_php() {
    titulo "1. O portal responde sem o PHP ($BASE)"
    buscar "$BASE/"
    loc=$(cabecalho Location)
    if [[ $COD == 302 && $loc == */app/ ]]; then ok "/ → 302 para /app/"; else falha "/ → HTTP $COD, Location '${loc}' (esperado 302 para /app/)"; fi
    if grep -qE '(Fatal error|Parse error|Warning:|Notice:|Deprecated:|Uncaught )' "$TMP/corpo"; then
        falha "/ mostra erro do PHP"
    fi
    local antigo
    for antigo in "/index.php?m=documentos" "/index.php?m=intranet&page=documents" "/index.php" "/?m=chat"; do
        buscar "$BASE$antigo"
        loc=$(cabecalho Location)
        if [[ $COD == "$OUTRO_CODIGO" ]]; then
            if [[ $COD == 301 ]]; then
                falha "$antigo → 301 (o navegador guardaria para sempre: só 302 até o fim da contingência)"
            else
                falha "$antigo → 302 (depois da limpeza de D+1, ENDERECOS_ANTIGOS_PERMANENTE=1, o destino exato é 301)"
            fi
        elif [[ $COD == "$CODIGO_ANTIGO" && ( $loc == /app/* || $loc == "$ESQUEMA://$HOSTPORTA/app/"* ) ]]; then
            ok "$antigo → $CODIGO_ANTIGO para dentro de /app/ (tradutor)"
        else
            falha "$antigo → HTTP $COD, Location '${loc}' (esperado $CODIGO_ANTIGO para /app/...: a rota pública do tradutor no Node)"
        fi
    done
    # Sem destino no app: "este endereço mudou", sempre 302 (V26).
    buscar "$BASE/index.php?m=auth&a=do_login"
    loc=$(cabecalho Location)
    if [[ $COD == 302 && $loc == */app/endereco-mudou ]]; then
        ok "endereço antigo sem tela → 302 para /app/endereco-mudou"
    else
        falha "endereço antigo sem tela → HTTP $COD, Location '${loc}' (esperado 302 para /app/endereco-mudou)"
    fi
    # POST antigo: "o portal foi atualizado", 303, sem reenviar nada (V26).
    buscar "$BASE/index.php?m=rh&page=employees&action=store" -X POST --data 'nome=smoke'
    loc=$(cabecalho Location)
    if [[ $COD == 303 && $loc == */app/portal-atualizado ]]; then
        ok "POST antigo → 303 para /app/portal-atualizado"
    else
        falha "POST antigo → HTTP $COD, Location '${loc}' (esperado 303 para /app/portal-atualizado)"
    fi
    # O canal antigo: o redirecionamento para a tela nova, SEM protocolo nem chave.
    buscar "$BASE/index.php?m=rh&page=complaint_track&protocol=DEN-2026-SMOKE&key=SMOKEKEY"
    loc=$(cabecalho Location)
    if [[ $COD == "$CODIGO_ANTIGO" && $loc == */app/canal/acompanhar && $loc != *SMOKE* && $loc != *'?'* ]]; then
        ok "canal antigo (acompanhar) → $CODIGO_ANTIGO para /app/canal/acompanhar, sem a query"
    else
        falha "canal antigo (acompanhar) → HTTP $COD, Location '${loc}' (esperado $CODIGO_ANTIGO para /app/canal/acompanhar, sem query)"
    fi
    buscar "$BASE/index.php?m=rh&page=complaints&action=receipt"
    loc=$(cabecalho Location)
    if [[ $COD == "$CODIGO_ANTIGO" && $loc == */app/canal/denuncia && $loc != *'?'* ]]; then
        ok "canal antigo (denúncia) → $CODIGO_ANTIGO para /app/canal/denuncia, sem a query"
    else
        falha "canal antigo (denúncia) → HTTP $COD, Location '${loc}' (esperado $CODIGO_ANTIGO para /app/canal/denuncia)"
    fi
    # .php nunca executa (nem o index.php vai ao PHP: vai ao Node).
    buscar "$BASE/cron.php"
    case $COD in 403|404) ok "/cron.php → $COD (nada executa)" ;; *) falha "/cron.php → HTTP $COD" ;; esac
    if [[ $EUID -eq 0 ]]; then
        local v
        v=$(sed -n 's/^PHP_VERSAO=//p' "$ENV_SMOKE" 2>/dev/null | tail -1 | tr -d "\"'")
        v=${v:-8.4}
        if command -v systemctl >/dev/null && systemctl is-active --quiet "php$v-fpm" 2>/dev/null; then
            falha "php$v-fpm ATIVO no modo sem PHP (systemctl disable --now php$v-fpm)"
        else
            ok "php$v-fpm fora do ar"
        fi
    fi
    if [[ $ESQUEMA == https ]]; then
        titulo "2. Cabeçalhos de segurança em HTTPS (sem o PHP)"
        buscar "$BASE/"
        for nome in Strict-Transport-Security X-Content-Type-Options X-Frame-Options Referrer-Policy; do
            n=$(quantos "$nome")
            if [[ $n -eq 1 ]]; then ok "$nome uma vez no redirecionamento da raiz"; else falha "$nome aparece $n vez(es) no redirecionamento da raiz"; fi
        done
        srv=$(cabecalho Server)
        if [[ $srv =~ [0-9] ]]; then falha "Server anuncia versão: $srv"; else ok "Server sem versão (${srv:-ausente})"; fi
        buscar "$BASE/core/bootstrap.php"
        if [[ -n $(cabecalho Strict-Transport-Security) ]]; then ok "recusa ($COD) também leva HSTS"; else falha "recusa sem HSTS"; fi
        if [[ $HTTP_BASE != nao ]]; then
            titulo "3. http → https"
            buscar "$HTTP_BASE/app/"
            loc=$(cabecalho Location)
            if [[ $COD == 301 && $loc == https://"$HOST"* ]]; then ok "http redireciona: $COD → $loc"; else falha "http → HTTP $COD, Location '${loc}'"; fi
            buscar "$HTTP_BASE/" -H 'Host: nome-qualquer.invalid'
            if [[ $COD == 000 ]]; then ok "nome desconhecido em http → conexão fechada (444)"; else falha "nome desconhecido em http → HTTP $COD (esperado 444)"; fi
        fi
        buscar "$BASE/" -H 'Host: nome-qualquer.invalid'
        if [[ $COD == 000 ]]; then ok "https com Host desconhecido → conexão fechada (444)"; else falha "https com Host desconhecido → HTTP $COD (esperado 444)"; fi
    fi
}

if [[ $SEM_PHP -eq 1 ]]; then
    conferir_entrada_sem_php
else
# (o modo PHP: as seções 1 a 3 de antes, sem mudança — o do R2)
titulo "1. O portal responde ($BASE)"
buscar "$BASE/index.php"
case $COD in
    200|302) ok "/index.php → $COD" ;;
    *) falha "/index.php → HTTP $COD (esperado 200 ou 302 para o login)" ;;
esac
if grep -qE '(Fatal error|Parse error|Warning:|Notice:|Deprecated:|Uncaught )' "$TMP/corpo"; then
    falha "/index.php mostra erro do PHP na página"
else
    ok "/index.php sem mensagem de erro do PHP no corpo"
fi
if [[ $COD == 302 ]]; then
    loc=$(cabecalho Location)
    buscar "$BASE/index.php?m=auth&a=login"
    if [[ $COD == 200 ]] && grep -q 'name="_csrf_token' "$TMP/corpo"; then
        ok "tela de login → 200 com formulário (redirecionava para: ${loc:-?})"
    else
        falha "tela de login (index.php?m=auth&a=login) → HTTP $COD sem formulário"
    fi
fi
buscar "$BASE/"
case $COD in
    200|302) ok "/ → $COD" ;;
    *) falha "/ → HTTP $COD" ;;
esac

# ---------------------------------------------------------------------------
if [[ $ESQUEMA == https ]]; then
    titulo "2. Cabeçalhos de segurança em HTTPS"
    buscar "$BASE/index.php?m=auth&a=login"
    hsts=$(cabecalho Strict-Transport-Security)
    if [[ $hsts =~ max-age=([0-9]+) ]] && [[ ${BASH_REMATCH[1]} -gt 0 ]]; then
        ok "HSTS: $hsts"
    else
        falha "HSTS ausente ou max-age=0 na resposta do PHP"
    fi
    for nome_valor in "X-Content-Type-Options:nosniff" "X-Frame-Options:SAMEORIGIN" \
                      "Referrer-Policy:strict-origin-when-cross-origin"; do
        nome=${nome_valor%%:*}; esperado=${nome_valor#*:}
        valor=$(cabecalho "$nome")
        if [[ ${valor,,} == "${esperado,,}" ]]; then ok "$nome: $valor"; else falha "$nome: '${valor}' (esperado $esperado)"; fi
    done
    # Duplicado é conflito: o navegador pode recusar ou escolher o pior.
    for nome in Strict-Transport-Security X-Content-Type-Options X-Frame-Options Referrer-Policy; do
        n=$(quantos "$nome")
        if [[ $n -le 1 ]]; then ok "$nome aparece $n vez"; else falha "$nome aparece $n vezes (duplicado entre Nginx e PHP)"; fi
    done
    if [[ -n $(cabecalho X-Powered-By) ]]; then falha "X-Powered-By exposto: $(cabecalho X-Powered-By)"; else ok "sem X-Powered-By"; fi
    srv=$(cabecalho Server)
    if [[ $srv =~ [0-9] ]]; then falha "Server anuncia versão: $srv"; else ok "Server sem versão (${srv:-ausente})"; fi
    # O cookie de sessão só ganha Secure se o PHP souber que a visita é HTTPS
    # (unificar-php.conf manda HTTPS=on). Sem isso, o Core\Session o emite aberto.
    ck=$(grep -i '^Set-Cookie:' "$TMP/cab" | head -1 | tr -d '\r')
    if [[ -z $ck ]]; then
        falha "a tela de login não abriu sessão (sem Set-Cookie)"
    elif [[ ${ck,,} == *"; secure"* && ${ck,,} == *"; httponly"* ]]; then
        ok "cookie de sessão com Secure e HttpOnly"
    else
        falha "cookie de sessão sem Secure/HttpOnly: $ck"
    fi

    # Estático: os cabeçalhos vêm do Nginx (o PHP não toca em CSS).
    buscar "$BASE/assets/core/app.css" -H 'Accept-Encoding: gzip'
    if [[ $COD == 200 ]]; then
        ok "/assets/core/app.css → 200"
        if [[ -n $(cabecalho Strict-Transport-Security) ]]; then ok "estático com HSTS"; else falha "estático sem HSTS"; fi
        if [[ $(cabecalho X-Content-Type-Options) == nosniff ]]; then ok "estático com nosniff"; else falha "estático sem X-Content-Type-Options"; fi
        if [[ -n $(cabecalho X-Frame-Options) ]]; then ok "estático com X-Frame-Options"; else falha "estático sem X-Frame-Options"; fi
        cc=$(cabecalho Cache-Control)
        if [[ $cc =~ max-age=([0-9]+) ]] && [[ ${BASH_REMATCH[1]} -ge 604800 ]]; then ok "cache de CSS: $cc"; else falha "cache de CSS: '${cc}' (esperado 7 dias)"; fi
        if [[ $(cabecalho Content-Encoding) == gzip ]]; then ok "CSS comprimido (gzip)"; else falha "CSS sem gzip"; fi
    else
        falha "/assets/core/app.css → HTTP $COD"
    fi
    # Recusa do próprio Nginx também leva os cabeçalhos (add_header ... always).
    buscar "$BASE/core/bootstrap.php"
    if [[ -n $(cabecalho Strict-Transport-Security) ]]; then ok "recusa ($COD) também leva HSTS"; else falha "recusa sem HSTS"; fi

    if [[ $HTTP_BASE != nao ]]; then
        titulo "3. http → https"
        buscar "$HTTP_BASE/index.php?m=auth&a=login"
        loc=$(cabecalho Location)
        if [[ $COD == 301 && $loc == https://"$HOST"* ]]; then ok "http redireciona: $COD → $loc"; else falha "http → HTTP $COD, Location '${loc}'"; fi
        # Nome que não é o do portal: o servidor padrão fecha a conexão (444)
        # em vez de entregar o portal a quem varre IPs.
        buscar "$HTTP_BASE/" -H 'Host: nome-qualquer.invalid'
        if [[ $COD == 000 ]]; then ok "nome desconhecido em http → conexão fechada (444)"; else falha "nome desconhecido em http → HTTP $COD (esperado 444)"; fi
    fi
    # TLS com o nome certo (SNI) e Host de OUTRO nome: cai no servidor padrão
    # já com o aperto de mão aceito. Tem de fechar a conexão (444), e não
    # entregar a página padrão do Nginx — que foi o que a revisão achou.
    buscar "$BASE/" -H 'Host: nome-qualquer.invalid'
    if [[ $COD == 000 ]]; then ok "https com Host desconhecido → conexão fechada (444)"; else falha "https com Host desconhecido → HTTP $COD (esperado 444)"; fi
fi
fi  # (fim do modo PHP das seções 1 a 3)

# ---------------------------------------------------------------------------
titulo "4. Pastas e arquivos internos não saem (403/404)"
for caminho in \
    /config/config.php /config/config.example.php /config/ \
    /core/bootstrap.php /core/src/Exposicao.php /core/ \
    /sql/schema.sql /sql/ \
    /storage/ /storage/logs/php_errors.log /storage/backups/ /storage/backups/.htaccess /storage/cron.lock \
    /docs/ /docs/PORTING.md \
    /scripts/migrate.php /scripts/backup.php /scripts/_cli.php \
    /modules/ /modules/rh/module.php /modules/meu/lib.php /modules/enfermagem/lib.php \
    /modules/chat/module.php /modules/rh/cron/cleanup.php /modules/manutencao/cron/run.php \
    /modules/documentos/logs/ /modules/rh/storage/ \
    /.env /.git/config /.git/HEAD /.htaccess /.gitignore /.user.ini \
    /README.md /CHANGELOG.md /modules/chat/README.md \
    /cron.php "/cron.php?token=x" /install.php "/install.php?force=1" /localizar.php \
    /index.php/x.php /assets/core/app.css/x.php \
    /uploads/.htaccess /uploads/chat/ /uploads/chat/attachments/ /uploads/chat/attachments/x.pdf \
    /uploads/documentos/ /uploads/rh/announcement_files/x.pdf /uploads/rh/documents/x.pdf \
    /uploads/rh/certificates/x.pdf /uploads/rh/resumes/x.pdf /uploads/rh/complaints/x.pdf \
    /storage/uploads/rh/ /storage/uploads/rh/documents/x.pdf /storage/uploads/rh/certificates/x.pdf \
    /deploy/vps/README.md /webapp/ /tests/ \
    "/uploads/../config/config.php" "/assets/..%2fconfig/config.example.php" "/%63ore/bootstrap.php"; do
    negado "$caminho"
done
# Sem o PHP (V16): as pastas públicas ANTIGAS da Manutenção (fotos de OS,
# certificados) e a foto do brinde fora das imagens.
if [[ $SEM_PHP -eq 1 ]]; then
    for caminho in /uploads/manutencao/os_photos/x.jpg /uploads/manutencao/calibrations/x.pdf \
        /uploads/manutencao/cleaning/x.jpg /uploads/manutencao/inspections/x.jpg /uploads/rh/rewards/x.pdf; do
        negado "$caminho"
    done
fi

# ---------------------------------------------------------------------------
if [[ -n $RAIZ ]]; then
    titulo "5. Iscas plantadas em $RAIZ (como o Core\\Exposicao)"
    rnd() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
    # garantir_pasta DIR — cria o que faltar e anota, para remover no fim. Uma
    # pasta pública criada por root e esquecida aqui faria o PHP (outro
    # usuário) falhar no próximo upload para ela.
    garantir_pasta() {
        local alvo=$1 falta=()
        while [[ ! -d $alvo ]]; do
            falta=("$alvo" "${falta[@]}")
            alvo=$(dirname "$alvo")
        done
        local d
        for d in "${falta[@]}"; do
            mkdir "$d" && PASTAS_CRIADAS+=("$d")
        done
    }
    # plantar CAMINHO CONTEÚDO — grava a isca (0644) e anota para apagar.
    plantar() {
        garantir_pasta "$(dirname "$1")"
        printf '%s' "$2" >"$1"
        chmod 0644 "$1"
        ISCAS+=("$1")
    }

    # Controle: precisa VOLTAR. Se não voltar, nenhuma recusa abaixo prova nada.
    # As iscas são .css — um tipo que o site SERVE. Com .txt (que o Nginx não
    # entrega em lugar nenhum fora de uploads/), um 404 não provaria a regra
    # da pasta: viria de "tipo desconhecido", e a pasta podia estar aberta.
    CONTROLE_OK=1
    seg=$(rnd); nome="isca-controle-${seg:0:12}.css"
    plantar "$RAIZ/assets/$nome" "$seg"
    buscar "$BASE/assets/$nome"
    if [[ $COD == 200 ]] && grep -qF "$seg" "$TMP/corpo"; then
        ok "isca de controle em assets/ voltou: o endereço alcança ESTA instalação"
    else
        falha "isca de controle em assets/ NÃO voltou (HTTP $COD): o endereço não chega a esta pasta — as recusas abaixo não valem como prova"
        CONTROLE_OK=0
    fi

    # Pastas internas: o segredo NÃO pode voltar. Nome comum (sem ponto), para
    # testar a regra da PASTA e não a de arquivo oculto.
    for rel in storage storage/backups storage/logs storage/uploads config core sql scripts docs \
               modules modules/rh modules/documentos/logs \
               uploads/chat uploads/chat/attachments uploads/documentos uploads/rh \
               uploads/rh/announcement_files uploads/rh/documents uploads/rh/certificates uploads/rh/resumes \
               storage/uploads/rh storage/uploads/rh/documents storage/uploads/rh/certificates; do
        seg=$(rnd); nome="isca-${seg:0:12}.css"
        plantar "$RAIZ/$rel/$nome" "$seg"
        if [[ $CONTROLE_OK -eq 1 ]]; then
            negado "/$rel/$nome" "$seg"
        else
            buscar "$BASE/$rel/$nome"
            if grep -qF "$seg" "$TMP/corpo"; then falha "/$rel/$nome → EXPOSTO"; else falha "/$rel/$nome → indeterminado (sem controle)"; fi
        fi
    done

    # Arquivos de tipo desconhecido esquecidos na pasta do CÓDIGO: dump do
    # Redis, cópia do editor, pacote, saída do nohup, composer.json. O Apache
    # entregava tudo isso; aqui, fora de uploads/, só sai tipo conhecido.
    for rel in "isca-SEG.rdb" "index-SEG.php~" "isca-SEG.out" "composer-SEG.json" \
               "assets/isca-SEG.zip" "assets/isca-SEG.sql.gz" "assets/app-SEG.css.orig" "assets/isca-SEG.txt"; do
        seg=$(rnd); rel=${rel//SEG/${seg:0:12}}
        plantar "$RAIZ/$rel" "$seg"
        if [[ $CONTROLE_OK -eq 1 ]]; then negado "/$rel" "$seg"; else falha "/$rel → indeterminado (sem controle)"; fi
    done

    # Link simbólico em uploads/ apontando para um arquivo que o Nginx
    # CONSEGUE ler e entregaria direto (o alvo é um .css em assets/, servido
    # normalmente). Pelo link, não pode sair: disable_symlinks.
    seg=$(rnd); alvo="$RAIZ/assets/isca-alvo-${seg:0:12}.css"
    plantar "$alvo" "$seg"
    garantir_pasta "$RAIZ/uploads/branding"
    ln -s "$alvo" "$RAIZ/uploads/branding/isca-link-${seg:0:12}.png"
    ISCAS+=("$RAIZ/uploads/branding/isca-link-${seg:0:12}.png")
    buscar "$BASE/assets/isca-alvo-${seg:0:12}.css"
    if [[ $COD == 200 ]] && grep -qF "$seg" "$TMP/corpo"; then
        negado "/uploads/branding/isca-link-${seg:0:12}.png" "$seg"
    else
        falha "o alvo do teste de link não voltou direto (HTTP $COD): o teste de link não prova nada"
    fi

    # PHP plantado em uploads/: não pode executar nem sair como texto. O
    # marcador só existe no corpo se o PHP rodar (concatenação); o fonte tem
    # as partes separadas.
    seg=$(rnd); s8=${seg:0:8}
    fonte="<?php echo 'exec' . 'utou-$s8'; ?>"
    alvos=("uploads/teste-$s8.php" "uploads/branding/teste-$s8.php"
           "uploads/rh/announcements/teste-$s8.php" "uploads/chat/emojis/teste-$s8.php"
           "uploads/rh/photos/teste-$s8.php" "uploads/manutencao/teste-$s8.php"
           "uploads/rh/rewards/teste-$s8.php"
           "uploads/teste-$s8.phtml" "uploads/teste-$s8.phar" "uploads/teste-$s8.php5"
           "uploads/teste-$s8.PHP" "uploads/teste-$s8.phps")
    if [[ -e $RAIZ/uploads/.user.ini ]]; then
        falha "existe um uploads/.user.ini — suspeito, confira quem o gravou (não foi mexido)"
    else
        alvos+=("uploads/.user.ini")
    fi
    for alvo in "${alvos[@]}"; do
        plantar "$RAIZ/$alvo" "$fonte"
        buscar "$BASE/$alvo"
        if grep -qF "executou-$s8" "$TMP/corpo"; then
            falha "/$alvo → EXECUTOU PHP dentro de uploads/"
        elif grep -qF "<?php" "$TMP/corpo"; then
            falha "/$alvo → entregou o fonte PHP como texto (HTTP $COD)"
        elif [[ $COD == 403 || $COD == 404 ]]; then
            ok "/$alvo → $COD, não executou"
        else
            falha "/$alvo → HTTP $COD"
        fi
    done
    # "imagem.jpg/x.php": a imagem existe e tem PHP dentro.
    plantar "$RAIZ/uploads/teste-$s8.jpg" "$fonte"
    buscar "$BASE/uploads/teste-$s8.jpg/x.php"
    if grep -qF "executou-$s8" "$TMP/corpo"; then
        falha "/uploads/teste.jpg/x.php → EXECUTOU (path info)"
    elif [[ $COD == 403 || $COD == 404 ]]; then
        ok "/uploads/teste.jpg/x.php → $COD, não executou"
    else
        falha "/uploads/teste.jpg/x.php → HTTP $COD"
    fi

    # O outro lado da lista de permissão: o que é público TEM de sair, senão o
    # chat fica sem emoji e o RH sem foto.
    png_b64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
    plantar_png() {
        garantir_pasta "$(dirname "$1")"
        base64 -d <<<"$png_b64" >"$1"
        chmod 0644 "$1"
        ISCAS+=("$1")
    }
    for rel in uploads/chat/emojis uploads/chat/avatars uploads/rh/photos uploads/rh/employees \
               uploads/rh/announcements uploads/rh/rewards uploads/branding uploads/layouts; do
        plantar_png "$RAIZ/$rel/smoke-$s8.png"
        buscar "$BASE/$rel/smoke-$s8.png"
        if [[ $COD == 200 ]]; then ok "/$rel/<imagem> → 200 (público continua público)"; else falha "/$rel/<imagem> → HTTP $COD (deveria sair)"; fi
    done
    # As imagens dos brindes (RH parte d, rewards/: a subpasta pública que o
    # Upload.php do PHP e o serviço de arquivos do app gravam) saem; qualquer
    # outra coisa na mesma pasta, não — só imagem, como as outras públicas do
    # RH (o SVG pode levar script; HTML e PDF não são o que vai num <img>).
    for ext in svg html pdf txt; do
        seg=$(rnd)
        plantar "$RAIZ/uploads/rh/rewards/smoke-${seg:0:12}.$ext" "$seg"
        negado "/uploads/rh/rewards/smoke-${seg:0:12}.$ext" "$seg"
    done
    # SVG da identidade visual: sai (é o logotipo), mas com a CSP sem script
    # (U8): um SVG com script gravado antes da limpeza nova não roda aberto
    # direto. Uma CSP só: duas se somam e a mais fraca não afrouxa nada, mas
    # duplicado aqui quer dizer bloco errado no Nginx.
    plantar "$RAIZ/uploads/branding/smoke-$s8.svg" \
        "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>document.title='smoke-$s8'</script></svg>"
    buscar "$BASE/uploads/branding/smoke-$s8.svg"
    csp=$(cabecalho Content-Security-Policy)
    if [[ $COD == 200 && $(quantos Content-Security-Policy) -eq 1 && $csp == *"default-src 'none'"* && $csp == *sandbox* \
          && $csp != *script-src* && $(cabecalho X-Content-Type-Options) == nosniff ]]; then
        ok "/uploads/branding/<svg> → 200 com CSP sem script e nosniff"
    else
        falha "/uploads/branding/<svg> → HTTP $COD, CSP '${csp:0:100}' ($(quantos Content-Security-Policy)), nosniff '$(cabecalho X-Content-Type-Options)'"
    fi
    for rel in uploads/chat/attachments uploads/rh/documents uploads/rh/announcement_files uploads/rh/certificates \
               uploads/rh/resumes uploads/documentos storage/uploads/rh/documents; do
        plantar_png "$RAIZ/$rel/smoke-$s8.png"
        negado "/$rel/smoke-$s8.png"
    done

    # SVG da marca aberto direto: sai (o logo é público), mas com a CSP que
    # não roda script nem busca nada (sandbox) e com os cabeçalhos do servidor
    # (o add_header do bloco não pode ter apagado o nosniff nem o HSTS).
    plantar "$RAIZ/uploads/branding/smoke-$s8.svg" '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
    buscar "$BASE/uploads/branding/smoke-$s8.svg"
    csp=$(cabecalho Content-Security-Policy)
    if [[ $COD == 200 && $(quantos Content-Security-Policy) -eq 1 && $csp == *"default-src 'none'"* && $csp == *sandbox* ]]; then
        ok "/uploads/branding/<svg> → 200 com CSP sandbox"
    else
        falha "/uploads/branding/<svg> → HTTP $COD, CSP: '${csp:0:120}'"
    fi
    if [[ $(cabecalho X-Content-Type-Options) == nosniff && ( $ESQUEMA != https || -n $(cabecalho Strict-Transport-Security) ) ]]; then
        ok "/uploads/branding/<svg> mantém os cabeçalhos do servidor"
    else
        falha "/uploads/branding/<svg> perdeu os cabeçalhos do servidor (nosniff/HSTS)"
    fi
fi

# ---------------------------------------------------------------------------
if [[ -n $LOG_ACESSO ]]; then
    titulo "6. Canal de denúncias fora do access log"
    if [[ ! -r $LOG_ACESSO ]]; then
        falha "não consigo ler $LOG_ACESSO"
    else
        m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
        buscar "$BASE/index.php?m=rh&page=complaint_track&protocol=X&key=Y" -A "smoke-denuncia-$m"
        buscar "$BASE/index.php?m=rh&page=complaints&action=receipt" -A "smoke-denuncia-$m"
        buscar "$BASE/index.php?m=rh&page=my&tab=denuncias" -A "smoke-denuncia-$m"
        buscar "$BASE/index.php?m=rh&p%61ge=complaint%5Ftrack" -A "smoke-denuncia-$m"
        buscar "$BASE/index.php?m=rh&page=dashboard" -A "smoke-controle-$m"
        sleep 1
        if grep -qF "smoke-controle-$m" "$LOG_ACESSO"; then
            ok "requisição comum foi registrada (o log certo está sendo lido)"
        else
            falha "requisição comum NÃO apareceu em $LOG_ACESSO (log errado?)"
        fi
        if grep -qF "smoke-denuncia-$m" "$LOG_ACESSO"; then
            falha "rota do canal de denúncias apareceu no access log"
        else
            ok "nenhuma das 4 rotas do canal de denúncias foi registrada"
        fi
        if grep "smoke-controle-$m" "$LOG_ACESSO" | grep -qE 'page=dashboard&|\?m='; then
            falha "o log guardou a query string crua"
        else
            ok "o log não guarda a query string crua"
        fi
        if [[ $SEM_PHP -eq 1 ]]; then
            if grep "smoke-controle-$m" "$LOG_ACESSO" | grep -qE ' (m|page|a|action)='; then
                falha "sem o PHP, o log ainda tem os campos m=/page=/a=/action= (o formato unificar_uri não foi aplicado)"
            else
                ok "sem o PHP, a linha do log tem só o caminho (sem m=/page=)"
            fi
        fi
    fi
fi

# ---------------------------------------------------------------------------
# --r2: os acréscimos do Nginx do modo PHP na contingência R2 (V38).
if [[ $R2 -eq 1 ]]; then
    titulo "6b. Contingência R2: /app/ volta ao PHP, o service worker se desregistra, o canal novo sem log"
    m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
    for caminho in "/app/" "/app/rh/ferias" "/app/assets/index-x.js" "/app/api/healthz"; do
        buscar "$BASE$caminho" -A "smoke-r2-$m"
        loc=$(cabecalho Location)
        if [[ $COD == 302 && ( $loc == / || $loc == "$ESQUEMA://$HOSTPORTA/" ) ]] \
            && [[ $(cabecalho Clear-Site-Data) == *cache* && $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho → 302 para / (sem cache, com Clear-Site-Data)"
        else
            falha "$caminho → HTTP $COD, Location '${loc}' (esperado 302 para /, no-store e Clear-Site-Data)"
        fi
    done
    buscar "$BASE/app/sw.js" -A "smoke-r2-$m"
    if [[ $COD == 200 ]] && grep -q 'r2-desregistrar' "$TMP/corpo" && grep -q 'unregister' "$TMP/corpo" \
        && [[ $(cabecalho Cache-Control) == *no-store* && $(cabecalho Content-Type) == *javascript* ]]; then
        ok "/app/sw.js → 200, o service worker que se desregistra (no-store, javascript)"
    else
        falha "/app/sw.js → HTTP $COD (esperado 200 com o service worker de desregistro)"
    fi
    for caminho in "/app/canal/acompanhar?protocolo=DEN-$m&chave=chave-$m" "/app/canal/denuncia" \
                   "/app/api/sem-rastro/rh/denuncias/consulta" "/app/rh/denuncias/1"; do
        buscar "$BASE$caminho" -A "smoke-denuncia-r2-$m"
        loc=$(cabecalho Location)
        if [[ $COD == 302 && $loc == *'index.php?m=rh&page=complaint_track' && $loc != *"$m"* ]]; then
            ok "${caminho%%\?*} → 302 para o canal do PHP, sem protocolo nem chave"
        else
            falha "${caminho%%\?*} → HTTP $COD, Location '${loc}' (esperado 302 para o canal do PHP)"
        fi
    done
    if [[ -n $LOG_ACESSO && -r $LOG_ACESSO ]]; then
        sleep 1
        if grep -qF "smoke-denuncia-r2-$m" "$LOG_ACESSO" || { [[ -r $LOG_ERRO ]] && grep -qF "DEN-$m" "$LOG_ERRO"; }; then
            falha "uma rota nova do canal apareceu no access log ou no error log (modo PHP do R2)"
        else
            ok "as rotas novas do canal não foram registradas (nem no access log nem no error log)"
        fi
    fi
fi

# ---------------------------------------------------------------------------
if [[ $APP -eq 1 ]]; then
    titulo "7. App novo em /app/ (Node atrás do Nginx)"
    buscar "$BASE/app"
    loc=$(cabecalho Location)
    if [[ $COD == 301 && $loc == */app/ ]]; then ok "/app → 301 para /app/"; else falha "/app → HTTP $COD, Location '${loc}' (esperado 301 para /app/)"; fi

    buscar "$BASE/app/"
    if [[ $COD == 200 ]] && grep -qi '<div id="raiz"\|<html' "$TMP/corpo"; then
        ok "/app/ → 200 (o shell do PWA, servido pelo Node)"
    else
        falha "/app/ → HTTP $COD (o Node está no ar? journalctl -u unificar-webapp)"
    fi
    # Cada cabeçalho de segurança UMA vez: a CSP e os demais vêm do Node, o
    # HSTS vem do Nginx (o do Node é escondido). Dois valores diferentes do
    # mesmo cabeçalho = o navegador escolhe, e pode escolher o pior.
    csp=$(cabecalho Content-Security-Policy)
    if [[ $(quantos Content-Security-Policy) -eq 1 && $csp == *"default-src 'self'"* && $csp == *"script-src 'self'"* ]]; then
        ok "CSP do Node, uma vez só (${csp:0:60}...)"
    else
        falha "CSP em /app/: $(quantos Content-Security-Policy) cabeçalho(s): '${csp:0:120}'"
    fi
    for nome in Strict-Transport-Security X-Content-Type-Options X-Frame-Options Referrer-Policy; do
        n=$(quantos "$nome")
        if [[ $n -eq 1 ]]; then ok "/app/: $nome uma vez ($(cabecalho "$nome"))"; else falha "/app/: $nome aparece $n vezes (esperado 1)"; fi
    done
    if [[ $ESQUEMA == https ]]; then
        hsts_app=$(cabecalho Strict-Transport-Security)
        buscar "$BASE/index.php?m=auth&a=login"
        hsts_php=$(cabecalho Strict-Transport-Security)
        if [[ -n $hsts_app && $hsts_app == "$hsts_php" ]]; then
            ok "HSTS de /app/ igual ao do PHP ($hsts_app): um dono só, o Nginx"
        else
            falha "HSTS diferente entre /app/ ('$hsts_app') e o PHP ('$hsts_php')"
        fi
    fi
    buscar "$BASE/app/"
    if [[ -n $(cabecalho X-Powered-By) ]]; then falha "/app/ expõe X-Powered-By"; else ok "/app/ sem X-Powered-By"; fi
    if grep -qi '^Set-Cookie:' "$TMP/cab"; then falha "/app/ (estático) abriu cookie"; else ok "/app/ não grava cookie"; fi

    # Um arquivo do build (nome com hash): cache longo e gzip pelo Nginx.
    ativo=$(grep -o '/app/assets/[A-Za-z0-9._-]*\.js' "$TMP/corpo" | head -1)
    if [[ -n $ativo ]]; then
        buscar "$BASE$ativo" -H 'Accept-Encoding: gzip'
        cc=$(cabecalho Cache-Control)
        if [[ $COD == 200 && $cc == *immutable* ]]; then ok "$ativo → 200, $cc"; else falha "$ativo → HTTP $COD, Cache-Control '$cc'"; fi
        if [[ $(cabecalho Content-Encoding) == gzip ]]; then ok "JS do app comprimido (gzip)"; else falha "JS do app sem gzip"; fi
    else
        falha "não achei nenhum /app/assets/*.js no index.html do app"
    fi

    buscar "$BASE/app/api/healthz"
    if [[ $COD == 200 ]] && grep -q '"ok":true' "$TMP/corpo"; then
        ok "/app/api/healthz → 200 ($(tr -d '\n' <"$TMP/corpo" | head -c 80))"
    else
        falha "/app/api/healthz → HTTP $COD: $(tr -d '\n' <"$TMP/corpo" | head -c 120)"
    fi
    if [[ $(cabecalho Cache-Control) == *no-store* ]]; then ok "API com Cache-Control no-store"; else falha "API sem no-store: '$(cabecalho Cache-Control)'"; fi

    # O gerador de PDF (pdf-07): pelo domínio, a conferência não existe (o
    # Nginx nega); direto no Node, abre o Chromium e gera uma página.
    buscar "$BASE/app/api/healthz/pdf"
    if [[ $COD == 404 ]]; then ok "/app/api/healthz/pdf pelo domínio → 404 (só no loopback)"; else falha "/app/api/healthz/pdf pelo domínio → HTTP $COD (esperado 404)"; fi
    if [[ -n $APP_PORTA ]]; then
        # pdf_ocupado (outra conferência ao mesmo tempo) é tentar de novo,
        # não gerador quebrado (pdf2-05; a conferência tem vaga própria)
        for tentativa in 1 2 3 4 5 6; do
            pdf=$(curl -sS --noproxy '*' --max-time 40 "http://127.0.0.1:$APP_PORTA/app/api/healthz/pdf" 2>&1 || true)
            [[ $pdf == *'"pdf_ocupado"'* && $tentativa -lt 6 ]] || break
            sleep 5
        done
        if [[ $pdf == *'"ok":true'* ]]; then ok "gerador de PDF do Node responde ($pdf)"; else falha "gerador de PDF do Node: ${pdf:0:160} (journalctl -u unificar-webapp)"; fi
        # A pasta dos arquivos dos Documentos aceita gravação do Node (cria e
        # apaga um temporário em uploads/documentos e em cada hospital_<id>).
        docs=$(curl -sS --noproxy '*' --max-time 15 "http://127.0.0.1:$APP_PORTA/app/api/healthz/documentos" 2>&1 || true)
        if [[ $docs == *'"ok":true'* ]]; then ok "o Node grava na pasta dos Documentos ($docs)"; else falha "pasta dos Documentos: ${docs:0:160} (sudo unificar-permissoes)"; fi
    fi
    buscar "$BASE/app/api/healthz/documentos"
    if [[ $COD == 404 ]]; then ok "/app/api/healthz/documentos pelo domínio → 404 (só no loopback)"; else falha "/app/api/healthz/documentos pelo domínio → HTTP $COD (esperado 404)"; fi
    # Mapas de código (.map) não saem (pdf-08)
    if [[ -n $ativo ]]; then
        buscar "$BASE$ativo.map"
        if [[ $COD == 404 ]]; then ok "$ativo.map → 404"; else falha "$ativo.map → HTTP $COD (o código-fonte sairia sem login)"; fi
    fi

    buscar "$BASE/app/api/rota-que-nao-existe-$RANDOM"
    if [[ $COD == 404 ]] && grep -q '"erro"' "$TMP/corpo"; then ok "API desconhecida → 404 em JSON"; else falha "API desconhecida → HTTP $COD"; fi

    # POST com a origem de outro site: recusado pelo próprio Node (CSRF por
    # origem) — a proteção chega inteira através do proxy.
    buscar "$BASE/app/api/auth/login" -X POST -H 'Content-Type: application/json' \
        -H 'Origin: https://outro-site.invalid' --data '{"login":"x","senha":"y"}'
    if [[ $COD == 403 ]] && grep -q '"origem"' "$TMP/corpo"; then ok "POST de outra origem → 403 (conferência de origem do Node)"; else falha "POST de outra origem em /app/api/auth/login → HTTP $COD"; fi

    buscar "$BASE/app/api/sem-rastro/smoke-$RANDOM"
    if [[ $COD == 404 ]] && ! grep -qi '^Set-Cookie:' "$TMP/cab"; then ok "/app/api/sem-rastro/... → 404, sem cookie"; else falha "/app/api/sem-rastro/... → HTTP $COD (ou com Set-Cookie)"; fi

    # Caminhos que, normalizados, SAEM de /app/: caem nas regras do PHP.
    for caminho in "/app/../core/bootstrap.php" "/app/%2e%2e/config/config.php" "/app/..%2fsql/schema.sql" \
                   "/app/api/../../storage/cron.lock" "/app/.git/config" "/app/.env"; do
        negado "$caminho"
    done

    # ---- Documentos (porte da parte 1) ------------------------------------
    # As telas são do shell do PWA; a API exige sessão (nada sai sem login,
    # nem o arquivo); os limites de corpo do Nginx são os da API: 55 MB para
    # gravar documento (com a mesma resposta em JSON que o Node daria) e 1 MB
    # para o resto (unificar-app.conf).
    buscar "$BASE/app/documentos/controlados"
    if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "/app/documentos/controlados → 200 (shell do app)"; else falha "/app/documentos/controlados → HTTP $COD"; fi
    # (e as rotas dos serviços do núcleo: o sino, a tela geral de
    # notificações e a auditoria do administrador global)
    for caminho in /app/api/documentos/situacao /app/api/documentos/controlados \
                   /app/api/documentos/documentos/1/arquivo /app/api/documentos/documentos/1/versoes/1/arquivo \
                   /app/api/documentos/notificacoes/contagem \
                   /app/api/notificacoes/contagem '/app/api/notificacoes/feed?desde=0' /app/api/notificacoes \
                   /app/api/admin/auditoria /app/api/admin/auditoria/recentes; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # Acima de 55 MB: o Nginx recusa pelo Content-Length, antes de ler o corpo.
    buscar "$BASE/app/api/documentos/documentos" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 57671681' -H 'Expect:' --data-binary ''
    if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q 'limite de 55 MB' "$TMP/corpo"; then
        ok "gravar documento com mais de 55 MB → 413 em JSON, com a mensagem da API"
    else
        falha "gravar documento com mais de 55 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
    fi
    # 2 MB: passa no Nginx da gravação (chega ao Node, que pede a sessão) e é
    # recusado no resto da API dos Documentos (1 MB).
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    buscar "$BASE/app/api/documentos/documentos" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "gravar documento com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "gravar documento com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    buscar "$BASE/app/api/documentos/configuracao/categorias" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 413 ]]; then ok "o resto da API dos Documentos com 2 MB → 413 (1 MB, o limite da API)"; else falha "configuração dos Documentos com 2 MB → HTTP $COD (esperado 413)"; fi

    # ---- Documentos, parte 2: indicadores, planos de ação e Dashboard -------
    # A entrada dos Documentos é o Dashboard; a API exige sessão (o CSV da
    # exportação também); a importação CSV aceita o arquivo de 2 MB da API
    # (+ o envelope do multipart) e, acima, o mesmo 413 em JSON da API.
    for caminho in /app/documentos /app/documentos/indicadores /app/documentos/planos-de-acao; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/documentos/painel /app/api/documentos/indicadores /app/api/documentos/indicadores/modelos \
                   /app/api/documentos/indicadores/1 /app/api/documentos/indicadores/1/serie \
                   '/app/api/documentos/indicadores/1/exportar?formato=csv' /app/api/documentos/indicadores/1/importacao \
                   /app/api/documentos/planos-de-acao; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # 2 MB + o envelope (2112 KB): passa no Nginx da importação e chega ao
    # Node, que pede a sessão — com o 1 MB do resto, um CSV que a API
    # aceita morreria no Nginx.
    { printf -- '--smoke\r\nContent-Disposition: form-data; name="arquivo"; filename="smoke.csv"\r\nContent-Type: text/csv\r\n\r\n'
      cat "$TMP/2mb.bin"; printf -- '\r\n--smoke--\r\n'; } >"$TMP/importacao.bin"
    buscar "$BASE/app/api/documentos/indicadores/1/importacao" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/importacao.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "importação CSV com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "importação CSV com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    buscar "$BASE/app/api/documentos/indicadores/1/importacao" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 2162689' -H 'Expect:' --data-binary ''
    if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q 'limite de 2 MB' "$TMP/corpo"; then
        ok "importação CSV acima de 2 MB (+ o envelope) → 413 em JSON, com a mensagem da API"
    else
        falha "importação CSV acima do teto → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
    fi
    buscar "$BASE/app/api/documentos/indicadores" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 413 ]]; then ok "o resto da API dos indicadores com 2 MB → 413 (1 MB)"; else falha "cadastro de indicador com 2 MB → HTTP $COD (esperado 413)"; fi
    rm -f "$TMP/2mb.bin" "$TMP/importacao.bin"
    negado "/uploads/documentos/"
    negado "/uploads/documentos/hospital_1/"

    # ---- Comunicação (chat, etapa 10 da migração total) --------------------
    # A tela é do shell do PWA; a API exige sessão (nem o anexo sai sem ela,
    # nem o polling); os limites de corpo do Nginx são os da API: 11 MB para a
    # mensagem com anexo (com a mesma resposta em JSON que o Node daria) e
    # 1 MB para o resto (unificar-app.conf). A pasta dos anexos continua
    # negada pelo domínio (seção 4 e logo abaixo).
    buscar "$BASE/app/chat"
    if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "/app/chat → 200 (shell do app)"; else falha "/app/chat → HTTP $COD"; fi
    for caminho in /app/api/chat/canais /app/api/chat/pulso '/app/api/chat/canais/1/mensagens?depois=0' \
                   /app/api/chat/anexos/1 /app/api/chat/busca?q=x /app/api/chat/configuracao/categorias; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    buscar "$BASE/app/api/chat/canais/1/mensagens/anexo" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 11534337' -H 'Expect:' --data-binary ''
    if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q 'Reduza o arquivo' "$TMP/corpo"; then
        ok "mensagem com anexo de mais de 11 MB → 413 em JSON, com a mensagem da API"
    else
        falha "mensagem com anexo de mais de 11 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
    fi
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    buscar "$BASE/app/api/chat/canais/1/mensagens/anexo" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "mensagem com anexo de 2 MB → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "mensagem com anexo de 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    buscar "$BASE/app/api/chat/canais" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 413 ]]; then ok "o resto da API do chat com 2 MB → 413 (1 MB, o limite da API)"; else falha "criar canal com 2 MB → HTTP $COD (esperado 413)"; fi
    rm -f "$TMP/2mb.bin"
    # Enfermagem (etapa 11, V18): a importação com 6 MiB na rota (o
    # TETO_PEDIDO_IMPORTACAO do Node) e o resto da API dela com 1 MB.
    head -c 6291455 /dev/zero >"$TMP/6mb.bin"
    buscar "$BASE/app/api/enfermagem/importacao" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/6mb.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "importação da Enfermagem com 6 MiB - 1 → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "importação da Enfermagem com 6 MiB - 1 → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    rm -f "$TMP/6mb.bin"
    buscar "$BASE/app/api/enfermagem/importacao" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 6291457' -H 'Expect:' --data-binary ''
    if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo"; then
        ok "importação da Enfermagem com 6 MiB + 1 → 413 do Nginx, em JSON"
    else
        falha "importação da Enfermagem com 6 MiB + 1 → HTTP $COD (esperado 413 do Nginx; $(head -c 100 "$TMP/corpo" | tr -d '\n'))"
    fi
    buscar "$BASE/app/api/enfermagem/busca" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: application/json' -H 'Content-Length: 1048577' -H 'Expect:' --data-binary ''
    if [[ $COD == 413 ]]; then ok "o resto da API da Enfermagem com 1 MB + 1 → 413 (1 MB)"; else falha "Enfermagem (rota comum) com 1 MB + 1 → HTTP $COD (esperado 413)"; fi
    negado "/uploads/chat/attachments/"

    # Com --raiz (root, nesta máquina): a pasta dividida com o PHP.
    if [[ -n $RAIZ && -d $RAIZ/uploads/documentos ]]; then
        GRUPO_DOCUMENTOS=${GRUPO_DOCUMENTOS:-unificar-documentos}
        USUARIO_WEBAPP=${USUARIO_WEBAPP:-unificar-webapp}
        d=$RAIZ/uploads/documentos
        if [[ $SEM_PHP -eq 1 ]]; then
            # Sem o PHP (V14): a pasta inteira é do Node, 0750/0640, sem o
            # grupo dividido, o setgid nem o sticky; nada para os outros.
            info=$(stat -c '%U:%G %a' "$d")
            if [[ $info == "$USUARIO_WEBAPP:$USUARIO_WEBAPP 750" ]]; then ok "uploads/documentos: do $USUARIO_WEBAPP, 0750 (sem o PHP)"; else falha "uploads/documentos: '$info' (esperado '$USUARIO_WEBAPP:$USUARIO_WEBAPP 750' no modo sem PHP: sudo unificar-permissoes)"; fi
            ruins=$(find "$d" \( -not -user "$USUARIO_WEBAPP" -o -perm /o=rwx -o \( -type d -perm /7000 \) \) -print 2>/dev/null |
                grep -vxF -f <(printf '%s\n' "${ISCAS[@]}" "$TMP/nenhuma") | head -5 || true)
            if [[ -z $ruins ]]; then ok "uploads/documentos: tudo do Node, nada aberto a outros, sem setgid/sticky"; else falha "em uploads/documentos, item de outro dono, aberto a outros ou com setgid/sticky: $(tr '\n' ' ' <<<"$ruins") (sudo unificar-permissoes)"; fi
        else
        info=$(stat -c '%G %a' "$d")
        if [[ $info == "$GRUPO_DOCUMENTOS 3770" ]]; then ok "uploads/documentos: grupo $GRUPO_DOCUMENTOS, 3770"; else falha "uploads/documentos: '$info' (esperado '$GRUPO_DOCUMENTOS 3770': sudo unificar-permissoes)"; fi
        # Pastas: do grupo, com setgid e gravação para ele, nada para os
        # outros (uma criada pelo mkdir 0755 do PHP reprova aqui). Arquivos:
        # o Node e o PHP têm de ler — pelo grupo, ou pelo "outros" de um 0644.
        # Entre duas publicações, o arquivo que o PHP recebe é assim: o
        # move_uploaded_file renomeia o temporário (fica com o grupo do PHP)
        # ou o copia (pega o grupo da pasta), e dá 0644 (umask 022 do FPM);
        # ninguém de fora chega a ele (as pastas não dão nada aos outros) e o
        # unificar-permissoes o deixa 0640 do grupo. As iscas deste script
        # (seção 5), gravadas pelo root, ficam de fora.
        ruins=$(find "$d" \( \( -type d \( -perm /o=rwx -o -not -group "$GRUPO_DOCUMENTOS" -o -not -perm -2070 \) \) \
            -o \( -type f -not \( -group "$GRUPO_DOCUMENTOS" -perm -g=r \) -not -perm -o=r \) \) -print 2>/dev/null |
            grep -vxF -f <(printf '%s\n' "${ISCAS[@]}" "$TMP/nenhuma") | head -5 || true)
        if [[ -z $ruins ]]; then ok "pastas de uploads/documentos fechadas a outros e graváveis pelo grupo; arquivos legíveis pelos dois"; else falha "em uploads/documentos, pasta sem o grupo, o setgid ou a gravação do grupo, ou aberta a outros; ou arquivo que o Node não lê: $(tr '\n' ' ' <<<"$ruins") (sudo unificar-permissoes)"; fi
        fi
        if id "$USUARIO_WEBAPP" >/dev/null 2>&1; then
            for h in "$d" "$d"/hospital_*; do
                [[ -d $h ]] || continue
                t=$h/.smoke-$RANDOM
                if setpriv --reuid="$USUARIO_WEBAPP" --regid="$USUARIO_WEBAPP" --init-groups -- touch "$t" 2>/dev/null; then
                    rm -f -- "$t"
                    ok "o usuário do Node grava em ${h#"$RAIZ"/}"
                else
                    falha "o usuário do Node NÃO grava em ${h#"$RAIZ"/} (sudo unificar-permissoes)"
                fi
            done
        fi
        if id www-data >/dev/null 2>&1 && setpriv --reuid=www-data --regid=www-data --init-groups -- ls "$d" >/dev/null 2>&1; then
            falha "o www-data lista uploads/documentos"
        else
            ok "o www-data não atravessa uploads/documentos"
        fi
    fi

    # ---- Manutenção (porte da parte a) ------------------------------------
    # As telas são do shell; a API exige sessão (401 em JSON, no-store; o
    # link de etiqueta, CSV ou impressão aberto pelo navegador vai à entrada
    # com a volta certa); a parte pública só com o token do QR (404 em JSON
    # sem ele); e os limites de corpo do Nginx são os do Node
    # (unificar-app.conf): 6 MB para a OS com foto e o chamado pelo QR (sem
    # login), com o mesmo 413 em JSON da API, e 1 MB para o resto.
    for caminho in /app/manutencao/os /app/manutencao/equipamentos /app/publico/manutencao/local; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/manutencao/os /app/api/manutencao/os/1 /app/api/manutencao/os/1/foto \
                   /app/api/manutencao/os/csv /app/api/manutencao/os/impressao \
                   /app/api/manutencao/equipamentos /app/api/manutencao/equipamentos/1/historico \
                   '/app/api/manutencao/equipamentos/etiquetas?ids=1' /app/api/manutencao/notificacoes \
                   /app/api/manutencao/locais-qr /app/api/manutencao/configuracao/setores; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    buscar "$BASE/app/api/manutencao/equipamentos/etiquetas?ids=1&tamanho=a4" -H 'Sec-Fetch-Mode: navigate' -H 'Sec-Fetch-Dest: document'
    volta_m=$(cabecalho Location)
    if [[ $COD == 303 && $volta_m == */app/entrar\?volta=%2Fmanutencao%2Fequipamentos%2Fetiquetas%3Fids%3D1%26tamanho%3Da4 ]]; then
        ok "etiqueta aberta pelo navegador sem sessão → 303 para a entrada, com a volta e a query"
    else
        falha "etiqueta aberta pelo navegador sem sessão → HTTP $COD, Location '${volta_m:-}'"
    fi
    buscar "$BASE/app/api/publico/manutencao/locais"
    if [[ $COD == 404 ]] && grep -q '"erro"' "$TMP/corpo"; then ok "/app/api/publico/manutencao/locais sem token → 404 em JSON"; else falha "/app/api/publico/manutencao/locais sem token → HTTP $COD"; fi
    # Acima de 6 MB: o Nginx recusa pelo Content-Length, antes de ler o corpo
    # (6m = 6291456 bytes) — nem o chamado público chega ao disco do Nginx.
    for alvo in "POST /app/api/manutencao/os" "PUT /app/api/manutencao/os/1" "POST /app/api/publico/manutencao/locais/chamado"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 6291457' -H 'Expect:' --data-binary ''
        if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q '(6 MB)' "$TMP/corpo"; then
            ok "$alvo com mais de 6 MB → 413 em JSON, com a mensagem da API"
        else
            falha "$alvo com mais de 6 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # 2 MB: passa no Nginx da OS (chega ao Node, que pede a sessão) e é
    # recusado no resto da API da Manutenção (1 MB) e na pública fora do chamado.
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    buscar "$BASE/app/api/manutencao/os" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "OS com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "OS com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    for caminho in /app/api/manutencao/configuracao/setores /app/api/manutencao/os/1/assinatura /app/api/publico/manutencao/locais/limpeza; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$caminho com 2 MB → 413 (1 MB, o limite da API)"; else falha "$caminho com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    rm -f "$TMP/2mb.bin"
    negado "/uploads/manutencao/"

    # ---- Manutenção (porte da parte b) ------------------------------------
    # As telas da parte b são do shell; a API e os arquivos (certificado de
    # calibração, fotos de limpeza e de inspeção, a assinatura) só com sessão
    # (401 em JSON, no-store); as rotas que recebem arquivo (a calibração com
    # o certificado, a execução de limpeza com foto e assinatura e a inspeção
    # com foto) têm o mesmo teto de 6 MB da OS no Nginx — antes da implantação
    # da 7b caíam no 1 MB do resto da API, e um certificado de 2 MB voltava o
    # 413 em HTML do Nginx —, e o resto da parte b continua com 1 MB.
    for caminho in /app/manutencao/painel /app/manutencao/preventivas /app/manutencao/calibracao \
                   /app/manutencao/calendario /app/manutencao/estoque /app/manutencao/tecnicos \
                   /app/manutencao/limpeza /app/manutencao/inspecoes /app/manutencao/indicadores \
                   /app/manutencao/mapa-de-calor /app/manutencao/anvisa; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/manutencao/painel /app/api/manutencao/indicadores /app/api/manutencao/mapa-de-calor \
                   /app/api/manutencao/anvisa '/app/api/manutencao/calendario?mes=2027-01' /app/api/manutencao/preventivas \
                   /app/api/manutencao/calibracoes /app/api/manutencao/calibracoes/1/certificado /app/api/manutencao/calibracoes/csv \
                   /app/api/manutencao/estoque /app/api/manutencao/tecnicos /app/api/manutencao/limpeza/checklists \
                   /app/api/manutencao/limpeza/execucoes /app/api/manutencao/limpeza/execucoes/1/foto \
                   /app/api/manutencao/limpeza/execucoes/1/assinatura /app/api/manutencao/limpeza/csv \
                   /app/api/manutencao/inspecoes/rotas /app/api/manutencao/inspecoes /app/api/manutencao/inspecoes/1/foto; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    for alvo in "POST /app/api/manutencao/calibracoes" "POST /app/api/manutencao/calibracoes/1" \
                "POST /app/api/manutencao/limpeza/execucoes" "POST /app/api/manutencao/inspecoes"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 6291457' -H 'Expect:' --data-binary ''
        if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q '(6 MB)' "$TMP/corpo"; then
            ok "$alvo com mais de 6 MB → 413 em JSON, com a mensagem da API"
        else
            falha "$alvo com mais de 6 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    for caminho in /app/api/manutencao/calibracoes /app/api/manutencao/limpeza/execucoes /app/api/manutencao/inspecoes; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
            ok "$caminho com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
        else
            falha "$caminho com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
        fi
    done
    for caminho in /app/api/manutencao/estoque /app/api/manutencao/limpeza/checklists /app/api/manutencao/inspecoes/rotas; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$caminho com 2 MB → 413 (1 MB, o limite da API)"; else falha "$caminho com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    rm -f "$TMP/2mb.bin"

    # Com --raiz (root, nesta máquina): a raiz privada da Manutenção, só do
    # Node (permissoes.sh com o app ligado; DM4/DM105): storage/ e
    # storage/uploads/ o Node só atravessa (0710, o grupo dele); a pasta e as
    # subpastas são dele, sem nada para os outros; o Node grava em cada uma; o
    # www-data não entra em storage/. Só com STORAGE_DIR no webapp.env (sem
    # ele, a pasta nem existe e o Node recusa esses arquivos).
    if [[ -n $RAIZ && -d $RAIZ/storage/uploads/manutencao ]]; then
        USUARIO_WEBAPP=${USUARIO_WEBAPP:-unificar-webapp}
        m=$RAIZ/storage/uploads/manutencao
        # Sem o PHP (V14), storage/uploads inteira é do Node (0750); storage/
        # continua do site com a travessia do Node nos dois modos.
        travessias=("$RAIZ/storage" "$RAIZ/storage/uploads")
        [[ $SEM_PHP -eq 1 ]] && travessias=("$RAIZ/storage")
        for d in "${travessias[@]}"; do
            info=$(stat -c '%G %a' "$d")
            if [[ $info == "$USUARIO_WEBAPP 710" ]]; then ok "${d#"$RAIZ"/}: grupo $USUARIO_WEBAPP, 0710 (o Node só atravessa)"; else falha "${d#"$RAIZ"/}: '$info' (esperado '$USUARIO_WEBAPP 710': sudo unificar-permissoes)"; fi
        done
        if [[ $SEM_PHP -eq 1 ]]; then
            info=$(stat -c '%U:%G %a' "$RAIZ/storage/uploads")
            if [[ $info == "$USUARIO_WEBAPP:$USUARIO_WEBAPP 750" ]]; then ok "storage/uploads: do $USUARIO_WEBAPP, 0750 (sem o PHP, inteira do Node)"; else falha "storage/uploads: '$info' (esperado '$USUARIO_WEBAPP:$USUARIO_WEBAPP 750' no modo sem PHP: sudo unificar-permissoes)"; fi
        fi
        info=$(stat -c '%U %a' "$m")
        if [[ $info == "$USUARIO_WEBAPP 750" ]]; then ok "storage/uploads/manutencao: do $USUARIO_WEBAPP, 0750"; else falha "storage/uploads/manutencao: '$info' (esperado '$USUARIO_WEBAPP 750': sudo unificar-permissoes)"; fi
        ruins=$(find "$m" \( -not -user "$USUARIO_WEBAPP" -o -perm /o=rwx \) -print 2>/dev/null | head -5 || true)
        if [[ -z $ruins ]]; then ok "raiz privada da Manutenção: tudo do Node, nada aberto a outros"; else falha "na raiz privada da Manutenção, item de outro dono ou aberto a outros: $(tr '\n' ' ' <<<"$ruins") (sudo unificar-permissoes)"; fi
        if id "$USUARIO_WEBAPP" >/dev/null 2>&1; then
            for sub in os_photos calibrations cleaning inspections; do
                t=$m/$sub/.smoke-$RANDOM
                if setpriv --reuid="$USUARIO_WEBAPP" --regid="$USUARIO_WEBAPP" --init-groups -- touch "$t" 2>/dev/null; then
                    rm -f -- "$t"
                    ok "o usuário do Node grava em storage/uploads/manutencao/$sub"
                else
                    falha "o usuário do Node NÃO grava em storage/uploads/manutencao/$sub (sudo unificar-permissoes)"
                fi
            done
            if setpriv --reuid="$USUARIO_WEBAPP" --regid="$USUARIO_WEBAPP" --init-groups -- ls "$RAIZ/storage" >/dev/null 2>&1; then
                falha "o usuário do Node lista storage/ (devia só atravessar)"
            else
                ok "o usuário do Node não lista storage/ (só atravessa)"
            fi
        fi
        if id www-data >/dev/null 2>&1 && setpriv --reuid=www-data --regid=www-data --init-groups -- ls "$m" >/dev/null 2>&1; then
            falha "o www-data alcança storage/uploads/manutencao"
        else
            ok "o www-data não alcança storage/uploads/manutencao"
        fi
    fi

    # ---- RH (porte da parte a) --------------------------------------------
    # As telas são do shell; a API exige sessão (401 em JSON, no-store),
    # inclusive o download dos arquivos privados e a exportação; e os limites
    # de corpo do Nginx são os do Node (unificar-app.conf): 10 MB só no
    # cadastro/edição do funcionário e nos envios da ficha (documentos,
    # atestados, treinamentos, advertências), com o mesmo 413 em JSON da API,
    # e 1 MB para o resto. A pasta privada do RH (storage/uploads/rh) não sai
    # pelo Nginx — está na lista de negação da seção 4.
    for caminho in /app/rh/funcionarios /app/rh/treinamentos /app/admin/rh/departamentos; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/rh/funcionarios /app/api/rh/funcionarios/1 /app/api/rh/funcionarios/1/resumo \
                   /app/api/rh/funcionarios/exportar.csv /app/api/rh/funcionarios/1/impressao \
                   /app/api/rh/arquivos/documento/1 /app/api/rh/funcionarios/1/foto /app/api/rh/treinamentos \
                   /app/api/rh/config/departamentos /app/api/rh/config/acessos /app/api/rh/config/acessos/reenvio; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # Acima de 10 MB (10m = 10485760 bytes): o Nginx recusa pelo
    # Content-Length, antes de ler o corpo.
    for alvo in "POST /app/api/rh/funcionarios" "PUT /app/api/rh/funcionarios/1" "POST /app/api/rh/funcionarios/1/documentos"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 10485761' -H 'Expect:' --data-binary ''
        if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q '(10 MB)' "$TMP/corpo"; then
            ok "$alvo com mais de 10 MB → 413 em JSON, com a mensagem da API"
        else
            falha "$alvo com mais de 10 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # 2 MB: passa no Nginx do envio da ficha (chega ao Node, que pede a
    # sessão) e é recusado no resto da API do RH (1 MB).
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    buscar "$BASE/app/api/rh/funcionarios/1/atestados" -X POST -H "Origin: $BASE" \
        -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
    if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
        ok "atestado com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
    else
        falha "atestado com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
    fi
    for caminho in /app/api/rh/config/departamentos /app/api/rh/funcionarios/1/dependentes /app/api/rh/config/acessos/reenvio; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$caminho com 2 MB → 413 (1 MB, o limite da API)"; else falha "$caminho com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    # ---- RH (parte b: vencimentos, agenda, férias, escalas, vacinação) ----
    # As telas do shell (a agenda usa a grade de mês do próprio app, sem
    # biblioteca de calendário de fora: nada de CDN nem host novo na CSP); a
    # API, os downloads do anexo do vencimento e do comprovante de vacina e a
    # exportação só com sessão; 10 MB só no cadastro/edição do vencimento (com
    # anexo) e no registro de vacina (com comprovante); 1 MB no resto.
    for caminho in /app/rh/vencimentos /app/rh/agenda /app/rh/ferias /app/rh/escalas /app/rh/escalas/mensal \
                   /app/rh/vacinas /app/rh/vacinas/solicitacoes /app/admin/rh/vacinas; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/rh/vencimentos /app/api/rh/vencimentos/exportar /app/api/rh/vencimentos/1 \
                   /app/api/rh/agenda/eventos /app/api/rh/ferias /app/api/rh/escalas /app/api/rh/escalas/mensal \
                   /app/api/rh/vacinas /app/api/rh/vacinas/solicitacoes /app/api/rh/funcionarios/1/vacinas \
                   /app/api/rh/config/vacinas /app/api/rh/arquivos/expiration/1 /app/api/rh/arquivos/vaccine/1; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    for alvo in "POST /app/api/rh/vencimentos" "PUT /app/api/rh/vencimentos/1" "POST /app/api/rh/vacinas/registros"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 10485761' -H 'Expect:' --data-binary ''
        if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q '(10 MB)' "$TMP/corpo"; then
            ok "$alvo com mais de 10 MB → 413 em JSON, com a mensagem da API"
        else
            falha "$alvo com mais de 10 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    for alvo in "POST /app/api/rh/vacinas/registros" "PUT /app/api/rh/vencimentos/1"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
            ok "$alvo com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
        else
            falha "$alvo com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
        fi
    done
    for caminho in /app/api/rh/ferias /app/api/rh/escalas /app/api/rh/agenda /app/api/rh/config/vacinas; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$caminho com 2 MB → 413 (1 MB, o limite da API)"; else falha "$caminho com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    # parte (c) do RH: os tetos do comunicado (14 MB), da candidatura (10 MB) e
    # da abertura de denúncia (6 MB), com o 413 em JSON do Node
    truncate -s 15M "$TMP/2mb.bin"
    for par in "/app/api/rh/comunicados|validacao" "/app/api/publico/rh/candidaturas|validacao" \
               "/app/api/sem-rastro/rh/denuncias|grande"; do
        caminho=${par%%|*}
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: multipart/form-data; boundary=x' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]] && grep -q "\"erro\":\"${par##*|}\"" "$TMP/corpo"; then ok "$caminho com 15 MB → 413 em JSON"; else falha "$caminho com 15 MB → HTTP $COD (esperado 413 em JSON)"; fi
    done
    rm -f "$TMP/2mb.bin"

    # ---- RH (parte d: Minha Área, solicitações, brindes, painel, busca) ----
    # webapp/docs/porte-rh-parte-d.md §3. Nenhuma página nova responde sem
    # login (a Minha Área é do funcionário com conta). As telas do shell; a
    # API, a foto da Minha Área e a imagem do brinde (as duas saem como data:
    # pela rota autenticada, DR311/DR312) só com sessão e no-store; 10 MB só
    # no cadastro/edição do brinde (com a imagem) e no comprovante de vacina
    # enviado pelo próprio funcionário; 1 MB no resto (resgate, solicitação,
    # resposta, pedido de férias e a busca, que vai no corpo de um POST).
    for caminho in /app/rh /app/rh/minha-area /app/rh/solicitacoes /app/rh/brindes /app/rh/brindes/novo \
                   /app/rh/brindes/1/editar /app/rh/painel; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/rh/minha-area /app/api/rh/minha-area/foto /app/api/rh/solicitacoes /app/api/rh/brindes \
                   /app/api/rh/brindes/1 /app/api/rh/brindes/1/imagem /app/api/rh/painel; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    # A busca global (RHD44, DR309) é um POST com o termo no corpo: sem
    # sessão, 401 sem ecoar o termo; GET nem existe (o termo nunca vai na URL).
    termo_rhd="smoke-termo-$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"
    buscar "$BASE/app/api/rh/busca" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' \
        --data-binary "{\"termo\":\"$termo_rhd\"}"
    if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && ! grep -qF "$termo_rhd" "$TMP/corpo" \
        && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
        ok "POST /app/api/rh/busca sem sessão → 401 em JSON, no-store, sem ecoar o termo"
    else
        falha "POST /app/api/rh/busca sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
    fi
    buscar "$BASE/app/api/rh/busca?termo=$termo_rhd"
    if [[ $COD == 401 || $COD == 404 ]] && ! grep -qF "$termo_rhd" "$TMP/corpo"; then
        ok "GET /app/api/rh/busca → $COD (a busca não aceita termo na URL)"
    else
        falha "GET /app/api/rh/busca → HTTP $COD (esperado 401/404, sem ecoar o termo)"
    fi
    for alvo in "POST /app/api/rh/brindes" "PUT /app/api/rh/brindes/1" "POST /app/api/rh/minha-area/vacinas/comprovante"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' -H 'Content-Length: 10485761' -H 'Expect:' --data-binary ''
        if [[ $COD == 413 ]] && grep -q '"erro":"grande"' "$TMP/corpo" && grep -q '(10 MB)' "$TMP/corpo"; then
            ok "$alvo com mais de 10 MB → 413 em JSON, com a mensagem da API"
        else
            falha "$alvo com mais de 10 MB → HTTP $COD ($(head -c 120 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    for alvo in "POST /app/api/rh/brindes" "POST /app/api/rh/minha-area/vacinas/comprovante"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" \
            -H 'Content-Type: multipart/form-data; boundary=smoke' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 401 || $COD == 403 ]] && grep -q '"erro"' "$TMP/corpo"; then
            ok "$alvo com 2 MB → chega ao Node (HTTP $COD, sem sessão)"
        else
            falha "$alvo com 2 MB → HTTP $COD (esperado 401/403 do Node, não 413 do Nginx)"
        fi
    done
    for caminho in /app/api/rh/solicitacoes /app/api/rh/solicitacoes/1/resposta /app/api/rh/brindes/1/resgate \
                   /app/api/rh/brindes/resgates/1/resposta /app/api/rh/minha-area/ferias /app/api/rh/busca; do
        buscar "$BASE$caminho" -X POST -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$caminho com 2 MB → 413 (1 MB, o limite da API)"; else falha "$caminho com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    rm -f "$TMP/2mb.bin"

    # ---- Meu espaço e Assistente (etapa 8): início ------------------------
    # As telas são do shell; a API (agenda, notas, tarefas, solicitações,
    # formulários, a caixa de e-mail pessoal, o Assistente e a configuração
    # dele na Administração) só com sessão — 401 em JSON, no-store, inclusive
    # a leitura de mensagem da caixa pessoal; 1 MB de corpo em tudo (só JSON;
    # nenhum arquivo entra nem sai por aqui) e o Assistente com 75 s de
    # resposta no Nginx (a chamada à IA espera até 60 s).
    for caminho in /app/meu/hoje /app/meu/agenda /app/meu/notas /app/meu/tarefas /app/meu/solicitacoes \
                   /app/meu/formularios /app/meu/email /app/meu/assistente /app/admin/assistente; do
        buscar "$BASE$caminho"
        if [[ $COD == 200 ]] && grep -qi '<html' "$TMP/corpo"; then ok "$caminho → 200 (shell do app)"; else falha "$caminho → HTTP $COD"; fi
    done
    for caminho in /app/api/meu/hoje /app/api/meu/agenda /app/api/meu/notas /app/api/meu/tarefas \
                   /app/api/meu/solicitacoes /app/api/meu/formularios /app/api/meu/pessoas /app/api/meu/email \
                   /app/api/meu/email/mensagens /app/api/meu/email/mensagens/1 /app/api/meu/assistente \
                   /app/api/admin/assistente; do
        buscar "$BASE$caminho"
        if [[ $COD == 401 ]] && grep -q '"erro"' "$TMP/corpo" && [[ $(cabecalho Cache-Control) == *no-store* ]]; then
            ok "$caminho sem sessão → 401 em JSON, no-store"
        else
            falha "$caminho sem sessão → HTTP $COD ($(head -c 80 "$TMP/corpo" | tr -d '\n'))"
        fi
    done
    head -c 2097152 /dev/zero >"$TMP/2mb.bin"
    for alvo in "POST /app/api/meu/notas" "PUT /app/api/meu/email/conta" "POST /app/api/meu/email/mensagens/1/resposta" \
                "POST /app/api/meu/assistente/envio" "PUT /app/api/admin/assistente"; do
        buscar "$BASE${alvo#* }" -X "${alvo%% *}" -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary "@$TMP/2mb.bin"
        if [[ $COD == 413 ]]; then ok "$alvo com 2 MB → 413 (1 MB, o limite da API)"; else falha "$alvo com 2 MB → HTTP $COD (esperado 413)"; fi
    done
    rm -f "$TMP/2mb.bin"
    # Meu espaço e Assistente: fim

    # O service worker (vite-plugin-pwa) guarda só o shell e os estáticos: a
    # API passa direto à rede (NetworkOnly) e nenhum endereço da API está no
    # precache — a Minha Área (pontos, férias, solicitações, vacinas) e o Meu
    # espaço (agenda, notas, tarefas, e-mail pessoal, Assistente) nunca ficam
    # no Cache Storage do navegador.
    buscar "$BASE/app/sw.js"
    if [[ $COD == 200 ]] && grep -Eq 'registerRoute\(/\^https\?:\\/\\/\[\^/\]\+\\/app\\/api\\//,new [A-Za-z_$]+\.NetworkOnly' "$TMP/corpo" \
        && ! grep -Eo 'url:"[^"]*"' "$TMP/corpo" | grep -q 'api/'; then
        ok "/app/sw.js: a API é NetworkOnly e nada de /app/api/ no precache"
    else
        falha "/app/sw.js → HTTP $COD, sem a regra NetworkOnly da API ou com /app/api/ no precache"
    fi

    if [[ -n $LOG_ACESSO && -r $LOG_ACESSO ]]; then
        m=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')
        buscar "$BASE/app/api/sem-rastro/x" -A "smoke-semrastro-$m"
        buscar "$BASE/app/api/sem-rastro" -A "smoke-semrastro-$m"
        buscar "$BASE/app/api/sem-rastro?canal=1" -A "smoke-semrastro-$m"
        # parte (c) do RH: o bilhete e as telas do canal também ficam fora do log
        buscar "$BASE/app/api/rh/denuncias/bilhete" -X POST -H "Origin: $BASE" -A "smoke-semrastro-$m"
        buscar "$BASE/app/canal/denuncia" -A "smoke-semrastro-$m"
        buscar "$BASE/app/api/sem-rastro/rh/denuncias/consulta" -X POST -H "Origin: $BASE" -A "smoke-semrastro-$m"
        buscar "$BASE/app/api/healthz" -A "smoke-app-$m"
        sleep 1
        if grep -qF "smoke-app-$m" "$LOG_ACESSO"; then ok "pedido comum a /app/ registrado (o log certo está sendo lido)"; else falha "pedido a /app/api/healthz NÃO apareceu em $LOG_ACESSO"; fi
        if grep -qF "smoke-semrastro-$m" "$LOG_ACESSO"; then falha "o canal (sem rastro, bilhete ou telas /app/canal/) apareceu no access log"; else ok "nenhum pedido do canal foi registrado (sem rastro com e sem a barra, bilhete, telas)"; fi
        # Etapa 11 (V17, DR221): a tela do canal COMPLETA — o que ela carrega
        # junto (os arquivos do build citados no shell, o service worker e o
        # workbox, as folhas da marca, o tema inicial, o manifesto e os ícones)
        # e as telas da comissão — não deixa linha no access log nem no error
        # log; os outros pedidos continuam no log (o controle acima).
        tam_erro=0
        [[ -n $LOG_ERRO && -r $LOG_ERRO ]] && tam_erro=$(stat -c %s "$LOG_ERRO")
        buscar "$BASE/app/canal/acompanhar" -A "smoke-canal-tela-$m"
        mapfile -t arquivos_canal < <(grep -oE '(src|href)="/app/[^"?#]+' "$TMP/corpo" | sed -E 's/^(src|href)="//' | sort -u | head -40)
        arquivos_canal+=(/app/sw.js /app/manifest.webmanifest /app/marca.css /app/marca-sessao.css /app/css-livre.css \
            /app/tema-inicial.js /app/icones/icon-192.png /app/rh/denuncias /app/rh/denuncias/1)
        n_canal=0
        for a in "${arquivos_canal[@]}"; do
            buscar "$BASE$a" -A "smoke-canal-tela-$m"
            n_canal=$((n_canal + 1))
        done
        sleep 1
        if grep -qF "smoke-canal-tela-$m" "$LOG_ACESSO"; then
            falha "a tela do canal completa deixou linha no access log: $(grep -F "smoke-canal-tela-$m" "$LOG_ACESSO" | grep -oE '"[A-Z]+ [^"]*"' | head -3 | tr '\n' ' ')"
        else
            ok "a tela do canal e os $n_canal arquivos e telas que vêm com ela não deixaram linha no access log"
        fi
        if [[ -n $LOG_ERRO && -r $LOG_ERRO ]]; then
            if tail -c +$((tam_erro + 1)) "$LOG_ERRO" | grep -qE '/app/(canal|assets|fontes|icones|sw\.js|workbox|marca|css-livre|tema-inicial|manifest|rh/denuncias)'; then
                falha "a tela do canal completa deixou linha no error log ($LOG_ERRO)"
            else
                ok "nada da tela do canal no error log"
            fi
        fi
        # RH parte (d): o termo da busca global nunca chega ao access log —
        # nem no corpo do POST da busca, nem na query string da Minha Área ou
        # do endereço antigo do PHP (index.php?m=rh&page=search&q=...): o
        # formato unificar_sem_args grava só o caminho e m/page/a/action. Os
        # três pedidos aparecem (o controle pelo User-Agent); o termo, não.
        termo_log="smoke-termo-$m"
        buscar "$BASE/app/api/rh/busca" -X POST -A "smoke-rhd-$m" -H "Origin: $BASE" -H 'Content-Type: application/json' \
            --data-binary "{\"termo\":\"$termo_log\"}"
        buscar "$BASE/app/rh/minha-area?aba=inicio&q=$termo_log" -A "smoke-rhd-$m"
        buscar "$BASE/index.php?m=rh&page=search&action=q&q=$termo_log" -A "smoke-rhd-$m"
        sleep 1
        if [[ $(grep -cF "smoke-rhd-$m" "$LOG_ACESSO") -ge 3 ]]; then ok "busca, Minha Área e a busca antiga do PHP registradas (só o caminho)"; else falha "os pedidos da busca do RH não apareceram em $LOG_ACESSO"; fi
        if grep -qF "$termo_log" "$LOG_ACESSO"; then falha "o termo da busca do RH apareceu no access log"; else ok "o termo da busca do RH não aparece no access log (corpo nem query string)"; fi
    fi
fi

if [[ $TAREFAS -eq 1 ]]; then
    conferir_tarefas
fi

# ---------------------------------------------------------------------------
resumo
