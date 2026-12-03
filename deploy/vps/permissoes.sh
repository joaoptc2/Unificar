#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — dono e permissão das pastas de dados
#  Instalado como /usr/local/sbin/unificar-permissoes (root). O publicar.sh
#  chama depois de cada cópia; o provisionar.sh, na primeira vez. Idempotente.
#
#  A REGRA, numa frase: o usuário do site (unificar) só escreve onde o código
#  grava em tempo de execução; o resto é do usuário de deploy, e o Nginx
#  (www-data) só lê o que é público.
#
#    storage/                 unificar 0770  logs, cache, backups, anexos privados.
#                                            O www-data NÃO entra: mesmo que uma
#                                            regra do Nginx falhe, o disco recusa.
#                                            É a segunda tranca que o .htaccess
#                                            fazia na hospedagem.
#    uploads/                 unificar 0755  o Nginx lê o que é público
#      chat/attachments, documentos, rh/<privadas>
#                             unificar 0750  só saem pelo PHP; o www-data não
#                                            atravessa a pasta (segunda tranca)
#    modules/documentos/logs, cache
#                             unificar 0770  caminho fixo no código do módulo
#    <base>/portal-config     root:unificar 0750 / config.php 0640
#    sessões do PHP           unificar 0700
# ============================================================================
set -euo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}

if [[ $EUID -ne 0 ]]; then
    echo "unificar-permissoes: rode como root (sudo unificar-permissoes)." >&2
    exit 1
fi

if [[ -f $ENV_ARQ ]]; then
    if [[ $(stat -c '%U' "$ENV_ARQ") != root ]]; then
        echo "unificar-permissoes: $ENV_ARQ não é do root; recusando." >&2
        exit 1
    fi
    set -a
    # shellcheck disable=SC1090
    source "$ENV_ARQ"
    set +a
fi

BASE=${BASE:-/srv/unificar}
RAIZ=${RAIZ:-$BASE/portal}
CONFIG_DIR=${CONFIG_DIR:-$BASE/portal-config}
USUARIO_APP=${USUARIO_APP:-unificar}
USUARIO_DEPLOY=${USUARIO_DEPLOY:-deploy}
SESSOES_DIR=${SESSOES_DIR:-/var/lib/php/sessoes-unificar}

# Subpastas do RH que o código declara públicas (Upload::$publicSubdirs).
RH_PUBLICAS=(employees photos announcements rewards)

id "$USUARIO_APP" >/dev/null 2>&1 || { echo "usuário $USUARIO_APP não existe (rode o provisionar.sh)." >&2; exit 1; }
[[ -d $RAIZ ]] || { echo "pasta do portal não existe: $RAIZ" >&2; exit 1; }

# pasta CAMINHO DONO GRUPO MODO — cria se faltar e acerta dono/modo.
pasta() {
    install -d -o "$2" -g "$3" -m "$4" "$1"
    chown "$2:$3" "$1"
    chmod "$4" "$1"
}

# arvore CAMINHO MODO_PASTA MODO_ARQUIVO — dono do app em tudo dentro.
# Só toca no que está diferente: numa pasta de uploads com milhares de
# arquivos, reescrever tudo a cada deploy seria lento e sujaria o mtime.
arvore() {
    local dir=$1 mp=$2 ma=$3
    find "$dir" \( -not -user "$USUARIO_APP" -o -not -group "$USUARIO_APP" \) \
        -exec chown -h "$USUARIO_APP:$USUARIO_APP" {} +
    find "$dir" -type d -not -perm "$mp" -exec chmod "$mp" {} +
    find "$dir" -type f -not -perm "$ma" -exec chmod "$ma" {} +
}

# ---- storage/ ----------------------------------------------------------------
pasta "$RAIZ/storage" "$USUARIO_APP" "$USUARIO_APP" 0770
for sub in logs cache backups uploads; do
    pasta "$RAIZ/storage/$sub" "$USUARIO_APP" "$USUARIO_APP" 0770
done
arvore "$RAIZ/storage" 0770 0660

# ---- uploads/ ----------------------------------------------------------------
pasta "$RAIZ/uploads" "$USUARIO_APP" "$USUARIO_APP" 0755
for sub in branding chat chat/emojis chat/avatars rh; do
    pasta "$RAIZ/uploads/$sub" "$USUARIO_APP" "$USUARIO_APP" 0755
done
arvore "$RAIZ/uploads" 0755 0644

# Privadas: dono só o app, sem travessia para o www-data.
privadas=("$RAIZ/uploads/chat/attachments" "$RAIZ/uploads/documentos" "$RAIZ/uploads/rh/announcement_files")
pasta "$RAIZ/uploads/chat/attachments" "$USUARIO_APP" "$USUARIO_APP" 0750
pasta "$RAIZ/uploads/documentos" "$USUARIO_APP" "$USUARIO_APP" 0750
pasta "$RAIZ/uploads/rh/announcement_files" "$USUARIO_APP" "$USUARIO_APP" 0750
for d in "$RAIZ"/uploads/rh/*/; do
    [[ -d $d ]] || continue
    nome=$(basename "$d")
    publica=0
    for p in "${RH_PUBLICAS[@]}"; do [[ $nome == "$p" ]] && publica=1; done
    if [[ $publica -eq 0 ]]; then
        privadas+=("${d%/}")
    fi
done
for d in "${privadas[@]}"; do
    arvore "$d" 0750 0640
done

# ---- modules/documentos (caminhos fixos no código do módulo) -----------------
if [[ -d $RAIZ/modules/documentos ]]; then
    for sub in logs cache; do
        pasta "$RAIZ/modules/documentos/$sub" "$USUARIO_APP" "$USUARIO_APP" 0770
        arvore "$RAIZ/modules/documentos/$sub" 0770 0660
    done
fi

# ---- configuração fora da raiz servida ---------------------------------------
pasta "$CONFIG_DIR" root "$USUARIO_APP" 0750
if [[ -f $CONFIG_DIR/config.php ]]; then
    chown root:"$USUARIO_APP" "$CONFIG_DIR/config.php"
    chmod 0640 "$CONFIG_DIR/config.php"
fi
if [[ -f $RAIZ/config/config.php ]]; then
    echo "AVISO: existe $RAIZ/config/config.php DENTRO da raiz servida." >&2
    echo "       O bootstrap usa $CONFIG_DIR/config.php primeiro; apague a cópia de dentro." >&2
fi

# ---- sessões do PHP ----------------------------------------------------------
pasta "$SESSOES_DIR" "$USUARIO_APP" "$USUARIO_APP" 0700

# ---- o código não pode ser gravável pelo site --------------------------------
# Procura fora das pastas de dados qualquer coisa do usuário do site ou
# gravável por outros. Não "conserta" dono de código: isso esconderia um
# deploy feito do jeito errado. Só avisa — e tira a escrita de "outros".
gravaveis=$(find "$RAIZ" \
    \( -path "$RAIZ/storage" -o -path "$RAIZ/uploads" \
       -o -path "$RAIZ/modules/documentos/logs" -o -path "$RAIZ/modules/documentos/cache" \) -prune \
    -o \( -user "$USUARIO_APP" -o -perm -o+w \) -print 2>/dev/null | head -20)
if [[ -n $gravaveis ]]; then
    echo "AVISO: arquivos de CÓDIGO graváveis pelo site ou por qualquer um (primeiros 20):" >&2
    printf '  %s\n' "$gravaveis" >&2
    find "$RAIZ" \
        \( -path "$RAIZ/storage" -o -path "$RAIZ/uploads" \) -prune \
        -o -perm -o+w -not -type l -exec chmod o-w {} + 2>/dev/null || true
fi

echo "permissões conferidas em $RAIZ"
