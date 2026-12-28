#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — entra no portal e abre as telas principais
#
#  Uso:
#    UNIFICAR_SENHA='...' conferir-telas.sh [opções] <url-base> [tela ...]
#    conferir-telas.sh --usuario admin https://portal.exemplo.com.br
#        (sem UNIFICAR_SENHA, a senha é pedida no terminal, sem eco)
#
#  Opções:
#    --usuario NOME     login (padrão: admin)
#    --ip IP            fala com este endereço em vez de resolver o nome
#    -k, --inseguro     aceita certificado não verificado
#    --log-php ARQ      storage/logs/php_errors.log: mostra o que o PHP
#                       registrou DURANTE a conferência e reprova se houver
#                       Fatal, Warning ou exceção não tratada
#    --sem-php          o modo "sem PHP" da virada (webapp/docs/virada.md
#                       V19): entra pelo app (POST /app/api/auth/login) e abre
#                       as telas do app — o shell em /app/<tela> e a chamada
#                       de API que cada tela faz ao abrir (200 em JSON, com a
#                       sessão). Sem a opção, as telas do PHP (o modo do R2).
#
#  Cada tela é um caminho relativo (ex.: "index.php?m=rh&page=employees").
#  Sem telas na linha de comando, abre a lista padrão abaixo: um pedaço de
#  cada módulo e da Administração. Sai com 1 se alguma tela não abrir com
#  HTTP 200, cair de volta no login ou mostrar erro do PHP.
#
#  A senha NUNCA vai na linha de comando (apareceria no `ps` de qualquer
#  usuário da máquina e no histórico do shell): vem da variável de ambiente
#  ou do terminal. Use um usuário de teste com acesso a tudo, ou o admin.
# ============================================================================
set -uo pipefail

USUARIO="admin"
IP=""
INSEGURO=0
LOG_PHP=""
BASE=""
TELAS=()
SEM_PHP=0

while [[ $# -gt 0 ]]; do
    case $1 in
        --usuario) USUARIO=${2:?}; shift 2 ;;
        --ip) IP=${2:?}; shift 2 ;;
        -k|--inseguro) INSEGURO=1; shift ;;
        --log-php) LOG_PHP=${2:?}; shift 2 ;;
        --sem-php) SEM_PHP=1; shift ;;
        -h|--help) sed -n '4,25p' "$0" | sed 's/^#  \{0,1\}//'; exit 2 ;;
        -*) echo "opção desconhecida: $1" >&2; exit 2 ;;
        *) if [[ -z $BASE ]]; then BASE=${1%/}; else TELAS+=("$1"); fi; shift ;;
    esac
done
[[ -n $BASE ]] || { echo "uso: conferir-telas.sh [opções] <url-base> [tela ...]" >&2; exit 2; }

# Sem o PHP: cada tela do app é "caminho da tela|API que ela chama ao abrir".
if [[ $SEM_PHP -eq 1 && ${#TELAS[@]} -eq 0 ]]; then
    TELAS=(
        "inicio|api/auth/me"
        "admin|api/admin/visao-geral"
        "admin/usuarios|api/admin/usuarios"
        "admin/checkup|api/admin/checkup"
        "admin/backup|api/admin/backup"
        "admin/migracoes|api/admin/migracoes"
        "notificacoes|api/notificacoes/contagem"
        "rh|api/rh/painel"
        "rh/funcionarios|api/rh/funcionarios"
        "manutencao|api/manutencao/painel"
        "manutencao/preventivas|api/manutencao/preventivas"
        "enfermagem|api/enfermagem/painel"
        "documentos|api/documentos/painel"
        "chat|api/chat/canais"
        "intranet|api/intranet/documentos"
        "planejamento|api/planejamento/painel"
        "meu|api/meu/hoje"
    )
fi
if [[ ${#TELAS[@]} -eq 0 ]]; then
    TELAS=(
        "index.php"
        "index.php?m=admin"
        "index.php?m=admin&a=users"
        "index.php?m=admin&a=health"
        "index.php?m=admin&a=backup"
        "index.php?m=admin&a=migrations"
        "index.php?m=rh"
        "index.php?m=rh&page=employees"
        "index.php?m=rh&page=announcements"
        "index.php?m=rh&page=vaccines"
        "index.php?m=rh&page=complaints"
        "index.php?m=manutencao"
        "index.php?m=manutencao&page=service-orders"
        "index.php?m=manutencao&page=equipment"
        "index.php?m=enfermagem"
        "index.php?m=enfermagem&page=pacientes"
        "index.php?m=documentos"
        "index.php?m=chat"
        "index.php?m=intranet"
        "index.php?m=planejamento"
        "index.php?m=meu"
    )
fi

SENHA=${UNIFICAR_SENHA:-}
if [[ -z $SENHA ]]; then
    read -r -s -p "Senha de $USUARIO: " SENHA
    echo
fi

TMP=$(mktemp -d)
trap 'rm -rf -- "$TMP"' EXIT

CURL=(curl -s --max-time 30 -b "$TMP/cookies" -c "$TMP/cookies" -o "$TMP/corpo" -D "$TMP/cab" -w '%{http_code}')
[[ $INSEGURO -eq 1 ]] && CURL+=(-k)
if [[ -n $IP ]]; then
    hp=${BASE#*://}; hp=${hp%%/*}
    h=${hp%%:*}
    if [[ $hp == *:* ]]; then p=${hp##*:}; elif [[ $BASE == https://* ]]; then p=443; else p=80; fi
    CURL+=(--resolve "$h:$p:$IP" --noproxy '*')
fi

FALHAS=0
ok()    { printf '  \033[32mok\033[0m    %s\n' "$*"; }
falha() { FALHAS=$((FALHAS + 1)); printf '  \033[31mFALHA\033[0m %s\n' "$*"; }

linhas_antes=0
if [[ -n $LOG_PHP && -f $LOG_PHP ]]; then
    linhas_antes=$(wc -l <"$LOG_PHP")
fi

# ---- Sem o PHP: o app (V19) ----------------------------------------------------
if [[ $SEM_PHP -eq 1 ]]; then
    ORIGEM=${BASE%%/app*}
    cod=$("${CURL[@]}" "$ORIGEM/app/")
    if [[ $cod == 200 ]]; then ok "/app/ → 200 (o shell)"; else falha "/app/ → HTTP $cod"; exit 1; fi
    # A senha pela entrada padrão do jq (nunca na linha de comando).
    corpo=$(printf '%s' "$SENHA" | jq -Rs --arg l "$USUARIO" '{login: $l, senha: .}')
    unset SENHA
    cod=$(printf '%s' "$corpo" | "${CURL[@]}" -X POST -H 'Content-Type: application/json' \
        -H "Origin: $ORIGEM" --data-binary @- "$ORIGEM/app/api/auth/login")
    unset corpo
    etapa=$(jq -r '.etapa // empty' "$TMP/corpo" 2>/dev/null || true)
    csrf=$(jq -r '.csrf // empty' "$TMP/corpo" 2>/dev/null || true)
    if [[ $cod != 200 || $etapa != ok ]]; then
        if [[ $etapa == 2fa ]]; then
            falha "o usuário $USUARIO tem 2FA: use um usuário de teste sem segundo fator"
        else
            falha "login de $USUARIO no app → HTTP $cod"
        fi
        exit 1
    fi
    ok "login de $USUARIO no app → 200"
    for tela in "${TELAS[@]}"; do
        caminho=${tela%%|*}
        api=${tela#*|}
        cod=$("${CURL[@]}" "$ORIGEM/app/$caminho")
        if [[ $cod != 200 ]]; then falha "/app/$caminho → HTTP $cod"; continue; fi
        cod=$("${CURL[@]}" -H "Origin: $ORIGEM" -H "X-CSRF-Token: $csrf" "$ORIGEM/app/$api")
        if [[ $cod == 200 ]] && jq -e . "$TMP/corpo" >/dev/null 2>&1; then
            ok "/app/$caminho → 200 e /app/$api → 200 ($(wc -c <"$TMP/corpo") bytes de JSON)"
        else
            falha "/app/$caminho: /app/$api → HTTP $cod"
        fi
    done
    "${CURL[@]}" -X POST -H "Origin: $ORIGEM" -H "X-CSRF-Token: $csrf" "$ORIGEM/app/api/auth/logout" >/dev/null
    echo
    if [[ $FALHAS -eq 0 ]]; then
        printf '\033[32mTUDO CERTO\033[0m: login e %d telas do app em %s\n' "${#TELAS[@]}" "$ORIGEM/app/"
        exit 0
    fi
    printf '\033[31m%d FALHA(S)\033[0m em %s\n' "$FALHAS" "$ORIGEM/app/"
    exit 1
fi

# ---- Login --------------------------------------------------------------------
cod=$("${CURL[@]}" "$BASE/index.php?m=auth&a=login")
token=$(grep -o 'name="_csrf_token" value="[^"]*"' "$TMP/corpo" | head -1 | sed 's/.*value="//; s/"$//')
if [[ $cod != 200 || -z $token ]]; then
    falha "tela de login: HTTP $cod, token CSRF ${token:+encontrado}${token:-ausente}"
    exit 1
fi
ok "tela de login (HTTP 200, token CSRF presente)"

# A senha vai pela entrada padrão do curl ("password@-"), não pela linha de
# comando. printf, e não <<<: o here-string acrescentaria uma quebra de linha
# que viraria parte da senha.
cod=$(printf '%s' "$SENHA" | "${CURL[@]}" --data-urlencode "_csrf_token=$token" \
      --data-urlencode "login=$USUARIO" --data-urlencode "password@-" \
      "$BASE/index.php?m=auth&a=do_login")
loc=$(grep -i '^Location:' "$TMP/cab" | head -1 | cut -d' ' -f2- | tr -d '\r')
unset SENHA
case $cod in
    302)
        if [[ $loc == *"a=two_factor"* ]]; then
            falha "o usuário $USUARIO tem 2FA: use um usuário de teste sem segundo fator"; exit 1
        elif [[ $loc == *"force=1"* ]]; then
            falha "o usuário $USUARIO precisa trocar a senha antes (redirecionou para $loc)"; exit 1
        fi
        ok "login de $USUARIO → 302 ${loc}" ;;
    *)
        msg=$(grep -o 'alert-danger[^>]*>[^<]*' "$TMP/corpo" | head -1 | sed 's/.*>//')
        falha "login de $USUARIO → HTTP $cod ${msg:+($msg)}"
        exit 1 ;;
esac

# ---- Telas --------------------------------------------------------------------
for tela in "${TELAS[@]}"; do
    cod=$("${CURL[@]}" "$BASE/$tela")
    if [[ $cod != 200 ]]; then
        loc=$(grep -i '^Location:' "$TMP/cab" | head -1 | cut -d' ' -f2- | tr -d '\r')
        falha "$tela → HTTP $cod ${loc:+→ $loc}"
        continue
    fi
    if grep -qE '(Fatal error|Parse error|Uncaught |Stack trace:|<b>Warning</b>|<b>Notice</b>|Warning: [a-z_]+\()' "$TMP/corpo"; then
        falha "$tela → 200, mas a página mostra erro do PHP: $(grep -oE '(Fatal error|Parse error|Uncaught|Warning)[^<]{0,120}' "$TMP/corpo" | head -1)"
        continue
    fi
    if grep -q 'name="password"' "$TMP/corpo" && grep -q 'a=do_login' "$TMP/corpo"; then
        falha "$tela → voltou para a tela de login (sessão perdida?)"
        continue
    fi
    titulo=$(grep -o '<title>[^<]*' "$TMP/corpo" | head -1 | sed 's/<title>//')
    tam=$(wc -c <"$TMP/corpo")
    ok "$tela → 200 (${tam} bytes) ${titulo:+— $titulo}"
done

"${CURL[@]}" "$BASE/index.php?m=auth&a=logout" >/dev/null

# ---- O que o PHP registrou enquanto isso -------------------------------------
if [[ -n $LOG_PHP ]]; then
    if [[ -f $LOG_PHP ]]; then
        novas=$(tail -n +"$((linhas_antes + 1))" "$LOG_PHP")
        if [[ -z $novas ]]; then
            ok "nenhuma linha nova em $(basename "$LOG_PHP")"
        else
            printf '%s\n' "$novas" | sed 's/^/        /' | head -40
            if grep -qE 'PHP (Fatal|Parse|Warning)|Uncaught|não tratada' <<<"$novas"; then
                falha "o PHP registrou erro durante a conferência (acima)"
            else
                ok "o log do PHP só tem avisos menores (acima)"
            fi
        fi
    else
        ok "$LOG_PHP não existe (nenhum erro registrado)"
    fi
fi

echo
if [[ $FALHAS -eq 0 ]]; then
    printf '\033[32mTUDO CERTO\033[0m: login e %d telas em %s\n' "${#TELAS[@]}" "$BASE"
    exit 0
fi
printf '\033[31m%d FALHA(S)\033[0m em %s\n' "$FALHAS" "$BASE"
exit 1
