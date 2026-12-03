#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — publica uma versão do código no VPS
#
#  Instalado pelo provisionar.sh como /usr/local/bin/unificar-publicar.
#  Roda como o usuário de DEPLOY (dono do código), nunca como root:
#
#      unificar-publicar                 # o que estiver em origin/<ramo>
#      unificar-publicar --ref v2.3.0    # uma etiqueta ou commit
#      unificar-publicar --ref <commit anterior>   # voltar atrás no código
#      unificar-publicar --simular       # só mostra o que mudaria
#
#  Opções: --ref REF  --simular  --sem-backup  --sem-migracao  --sem-smoke
#
#  O que acontece, na ordem, e por quê:
#   1. git fetch + checkout do commit pedido no clone (BASE/repo);
#   2. php -l em todos os .php do commit — um erro de sintaxe derruba a tela
#      inteira, e é barato pegar ANTES de copiar;
#   3. backup do BANCO com o próprio sistema (scripts/backup.php --no-files),
#      ainda com o código velho: se a migração der errado, é dele que se volta;
#   4. rsync do clone para a pasta servida (publicar.filtro diz o que não vai
#      e protege uploads/storage do --delete);
#   5. unificar-permissoes (dono e modo das pastas de dados);
#   6. migrações pendentes (scripts/migrate.php), como o usuário do site;
#   7. reload do PHP-FPM — limpa o OPcache e troca o código de uma vez;
#   8. smoke-test contra o domínio.
#
#  Voltar atrás no CÓDIGO é publicar o commit anterior (o último publicado
#  fica anotado). Migração de banco NÃO volta sozinha: as do sistema são
#  aditivas e idempotentes, mas se uma delas for o problema, o caminho é o
#  backup do passo 3 (ver README, "Restauração").
# ============================================================================
set -euo pipefail

CONF=${UNIFICAR_PUBLICAR_CONF:-/etc/unificar/publicar.conf}

msg()   { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
aviso() { printf '    \033[33mAVISO\033[0m %s\n' "$*" >&2; }
erro()  { printf '\033[1;31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# Tudo dentro de main(): o bash lê o script aos poucos enquanto executa, e o
# passo 1 troca os arquivos do clone — inclusive uma cópia deste script. Com
# o corpo inteiro numa função, ele é lido de uma vez antes de qualquer coisa.
main() {
    local ref="" simular=0 sem_backup=0 sem_migracao=0 sem_smoke=0
    while [[ $# -gt 0 ]]; do
        case $1 in
            --ref) ref=${2:?--ref precisa de um commit, etiqueta ou ramo}; shift 2 ;;
            --simular) simular=1; shift ;;
            --sem-backup) sem_backup=1; shift ;;
            --sem-migracao) sem_migracao=1; shift ;;
            --sem-smoke) sem_smoke=1; shift ;;
            -h|--help) sed -n '4,15p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
            *) erro "opção desconhecida: $1" ;;
        esac
    done

    [[ $EUID -ne 0 ]] || erro "rode como o usuário de deploy, não como root (sudo -iu deploy)."
    [[ -r $CONF ]] || erro "não encontrei $CONF (o provisionar.sh grava este arquivo)."
    # shellcheck disable=SC1090
    source "$CONF"
    : "${BASE:?}" "${RAIZ:?}" "${REPO:?}" "${PHP_BIN:?}" "${PHP_VERSAO:?}" "${USUARIO_APP:?}" "${DOMINIO:?}"
    local ramo=${RAMO:-main}
    [[ $(id -un) == "${USUARIO_DEPLOY:-deploy}" ]] || aviso "rodando como $(id -un), e não como ${USUARIO_DEPLOY:-deploy}"

    exec 9>/run/lock/unificar-publicar.lock
    flock -n 9 || erro "já há uma publicação em andamento."

    [[ -d $REPO/.git ]] || erro "$REPO não é um clone do git (ver README, primeiro deploy)."
    cd "$REPO"

    # ---- 1. versão pedida ------------------------------------------------------
    msg "Buscando o repositório"
    git fetch --prune --tags --quiet origin
    [[ -n $ref ]] || ref="origin/$ramo"
    local novo atual
    novo=$(git rev-parse --verify --quiet "$ref^{commit}") || erro "não achei '$ref' no repositório."
    atual=$(cat "$REPO/.git/unificar-publicado" 2>/dev/null || true)
    if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
        erro "o clone em $REPO tem alterações locais. Ninguém edita código no servidor: descarte (git checkout -- .) ou leve para o git."
    fi
    # Arquivo FORA do git no clone (um dump.rdb de um Redis que rodou ali, um
    # backup.zip, um "x.php~" do editor) seria copiado para a pasta servida
    # pelo rsync, que copia o que há no disco, e não o que há no commit. O
    # Nginx já não entrega tipo desconhecido; esta é a primeira tranca.
    local sobras
    sobras=$(git status --porcelain --ignored --untracked-files=all | grep -E '^(\?\?|!!) ' | cut -c4- | head -20 || true)
    if [[ -n $sobras ]]; then
        printf '      %s\n' "$sobras" >&2
        erro "o clone em $REPO tem arquivos que não estão no git (acima, até 20). O clone é só de publicação: confira com 'git clean -ndx' e apague com 'git clean -fdx'."
    fi
    if [[ -n $atual ]]; then
        msg "Publicado agora: $(git log -1 --format='%h %s (%cr)' "$atual" 2>/dev/null || echo "$atual")"
        if git merge-base --is-ancestor "$atual" "$novo" 2>/dev/null; then
            git --no-pager log --oneline --no-decorate "$atual..$novo" | head -30 | sed 's/^/      /'
        else
            aviso "o commit pedido NÃO é posterior ao publicado (volta atrás no código?)"
        fi
    fi
    msg "Vai publicar: $(git log -1 --format='%h %s (%an, %cr)' "$novo")"
    git -c advice.detachedHead=false checkout --quiet --detach "$novo"

    if [[ -f $REPO/deploy/vps/publicar.sh ]] && ! cmp -s "$REPO/deploy/vps/publicar.sh" "$0"; then
        aviso "deploy/vps mudou nesta versão: depois, rode 'sudo $REPO/deploy/vps/provisionar.sh' para instalar a nova configuração do servidor."
    fi

    # ---- 2. sintaxe --------------------------------------------------------------
    msg "Conferindo a sintaxe dos .php (php -l)"
    local ruins
    ruins=$(git ls-files -z -- '*.php' ':!:webapp/*' ':!:tests/*' ':!:deploy/*' \
        | xargs -0 -n 50 -P 4 "$PHP_BIN" -l 2>&1 | grep -v '^No syntax errors' || true)
    [[ -z $ruins ]] || { printf '%s\n' "$ruins" >&2; erro "erro de sintaxe: nada foi publicado."; }

    if [[ $simular -eq 1 ]]; then
        msg "SIMULAÇÃO — o que mudaria em $RAIZ:"
        local mudancas
        mudancas=$(sincronizar "$REPO" "$RAIZ" --dry-run --itemize-changes | grep -v '^\.d' || true)
        if [[ -n $mudancas ]]; then
            printf '%s\n' "$mudancas" | head -200 | sed 's/^/      /'
            printf '      (%s itens)\n' "$(wc -l <<<"$mudancas")"
        else
            printf '      nada: a pasta servida já está igual a este commit\n'
        fi
        git -c advice.detachedHead=false checkout --quiet --detach "${atual:-$novo}"
        msg "Nada foi alterado."
        return 0
    fi

    # ---- 3. backup do banco, com o código ainda velho ----------------------------
    if [[ $sem_backup -eq 0 && -f $RAIZ/scripts/backup.php ]]; then
        msg "Backup do banco antes de publicar"
        sudo -u "$USUARIO_APP" "$PHP_BIN" "$RAIZ/scripts/backup.php" --no-files \
            --motivo="antes de publicar $(git log -1 --format=%h "$novo")" \
            || erro "o backup falhou: nada foi publicado. Use --sem-backup só se souber por quê."
    fi

    # ---- 4. cópia ------------------------------------------------------------------
    msg "Copiando o código para $RAIZ"
    sincronizar "$REPO" "$RAIZ"

    # ---- 5. permissões -----------------------------------------------------------
    msg "Acertando as pastas de dados"
    sudo /usr/local/sbin/unificar-permissoes

    # ---- 6. migrações ------------------------------------------------------------
    if [[ $sem_migracao -eq 0 ]]; then
        msg "Migrações de banco pendentes"
        sudo -u "$USUARIO_APP" "$PHP_BIN" "$RAIZ/scripts/migrate.php" \
            || erro "uma migração falhou. O código novo JÁ está no ar: confira a tela Administração > Atualizações de banco e o README (voltar atrás)."
    fi

    # ---- 7. troca de uma vez -----------------------------------------------------
    msg "Recarregando o PHP-FPM (limpa o OPcache)"
    sudo /usr/bin/systemctl reload "php$PHP_VERSAO-fpm"

    printf '%s\n' "$novo" >"$REPO/.git/unificar-publicado"
    printf '%s %s %s %s\n' "$(date '+%F %T')" "$(id -un)" "$novo" "$(git log -1 --format=%s "$novo")" \
        >>"$REPO/.git/unificar-publicacoes.log"

    # ---- 8. fumaça -----------------------------------------------------------------
    if [[ $sem_smoke -eq 0 ]]; then
        msg "Smoke test em https://$DOMINIO"
        if ! /usr/local/bin/unificar-smoke-test "https://$DOMINIO"; then
            aviso "o smoke test falhou. Para voltar o código: unificar-publicar --ref ${atual:-<commit anterior>}"
            exit 1
        fi
    fi
    msg "Publicado: $(git log -1 --format='%h %s' "$novo")"
}

# A mesma função do lib/comum.sh (sincronizar_codigo), repetida aqui porque
# este script é instalado sozinho em /usr/local/bin. O filtro vem do commit
# que está sendo publicado — ele é versionado junto com o código.
sincronizar() {
    local origem=${1%/} destino=${2%/}
    shift 2
    local filtro=$origem/deploy/vps/publicar.filtro
    if [[ ! -f $filtro ]]; then
        # Commit anterior à existência de deploy/vps (o primeiro deploy leva
        # a MESMA versão da hospedagem, que pode ser antiga): usa a cópia que
        # o provisionar.sh instalou.
        filtro=${UNIFICAR_LIB_DIR:-/usr/local/lib/unificar}/publicar.filtro
        [[ -f $filtro ]] || erro "filtro de publicação não encontrado (nem no commit, nem em $filtro)"
        aviso "este commit não tem deploy/vps/publicar.filtro; usando $filtro"
    fi
    rsync -rl --checksum --perms --chmod=D0755,F0644 --delete --delay-updates \
        --filter="merge $filtro" "$@" "$origem/" "$destino/"
}

main "$@"
exit
