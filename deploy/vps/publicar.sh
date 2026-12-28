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
#          --sem-webapp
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
#  Com o app novo ligado (WEBAPP=1 no publicar.conf, README "App novo"), o
#  webapp/ do MESMO commit vai junto, em dois passos a mais:
#   2b. build do webapp/ numa versão nova (versoes/<commit>), ANTES de tocar
#       em qualquer coisa: build quebrado = nada publicado, nem o PHP;
#   7b. troca do link "atual" para a versão nova, restart do
#       unificar-webapp e espera do /healthz, do gerador de PDF e da pasta
#       dos Documentos — se não subir, o link volta para a versão anterior e
#       o serviço é reiniciado nela.
#  O Node não migra banco (nunca altera tabela legada): as migrações do
#  passo 6 continuam sendo só as do PHP.
#
#  Com WEBAPP=instalado (o Node instalado sem publicar, T-7 da virada), o
#  passo 2b constrói a versão e o 7b só troca o link "atual" (sem reiniciar
#  nada: a unit está parada e o /app/ dá 404). Trocar depois para WEBAPP=1
#  com o mesmo commit reaproveita a versão (não reconstrói).
#
#  MODO SEM PHP (PHP=0 no publicar.conf, depois da virada; webapp/docs/
#  virada.md V19): nenhum processo do PHP. Sem o passo 2 (php -l); o 3 é o
#  dump do banco pelo "unificar-backup --dump-publicar" (0600, do root); o 6
#  são as migrações pelo executor do Node com a conta de DDL ("unificar-migrar
#  --aplicar", as duas pastas, com a versão nova já no link "atual" e o Node
#  velho ainda no ar — se falhar, o link volta e nada reinicia); sem o 7
#  (reload do PHP-FPM); o 7b reinicia o Node e confere o /healthz; o smoke vai
#  com --sem-php. O modo de hoje (PHP=1) fica até a manhã de D+1 para o R2
#  ("unificar-publicar --ref <commit da virada> --sem-migracao --sem-webapp
#  --sem-backup --sem-smoke", com o publicar.conf do modo PHP).
#
#  Voltar atrás no CÓDIGO é publicar o commit anterior (o último publicado
#  fica anotado). Migração de banco NÃO volta sozinha: as do sistema são
#  aditivas e idempotentes, mas se uma delas for o problema, o caminho é o
#  backup do passo 3 (ver README, "Restauração").
# ============================================================================
set -euo pipefail

CONF=${UNIFICAR_PUBLICAR_CONF:-/etc/unificar/publicar.conf}

msg()   { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()    { printf '    \033[32mok\033[0m  %s\n' "$*"; }
aviso() { printf '    \033[33mAVISO\033[0m %s\n' "$*" >&2; }
erro()  { printf '\033[1;31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# Tudo dentro de main(): o bash lê o script aos poucos enquanto executa, e o
# passo 1 troca os arquivos do clone — inclusive uma cópia deste script. Com
# o corpo inteiro numa função, ele é lido de uma vez antes de qualquer coisa.
main() {
    local ref="" simular=0 sem_backup=0 sem_migracao=0 sem_smoke=0 sem_webapp=0
    while [[ $# -gt 0 ]]; do
        case $1 in
            --ref) ref=${2:?--ref precisa de um commit, etiqueta ou ramo}; shift 2 ;;
            --simular) simular=1; shift ;;
            --sem-backup) sem_backup=1; shift ;;
            --sem-migracao) sem_migracao=1; shift ;;
            --sem-smoke) sem_smoke=1; shift ;;
            --sem-webapp) sem_webapp=1; shift ;;
            -h|--help) sed -n '4,16p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
            *) erro "opção desconhecida: $1" ;;
        esac
    done

    [[ $EUID -ne 0 ]] || erro "rode como o usuário de deploy, não como root (sudo -iu deploy)."
    [[ -r $CONF ]] || erro "não encontrei $CONF (o provisionar.sh grava este arquivo)."
    # shellcheck disable=SC1090
    source "$CONF"
    : "${BASE:?}" "${RAIZ:?}" "${REPO:?}" "${PHP_BIN:?}" "${PHP_VERSAO:?}" "${USUARIO_APP:?}" "${DOMINIO:?}"
    local ramo=${RAMO:-main}
    # Modo sem PHP (PHP=0 no publicar.conf; virada.md V19).
    local sem_php=0
    case ${PHP:-1} in
        0) sem_php=1 ;;
        1) ;;
        *) erro "PHP=${PHP} no $CONF: precisa ser 0 ou 1." ;;
    esac
    [[ $(id -un) == "${USUARIO_DEPLOY:-deploy}" ]] || aviso "rodando como $(id -un), e não como ${USUARIO_DEPLOY:-deploy}"

    # App novo: só com WEBAPP=1 no publicar.conf (o provisionar.sh grava) e
    # sem --sem-webapp. As funções vêm do lib/webapp.sh que o provisionar.sh
    # instala ao lado do publicar.filtro.
    local webapp=0 instalado=0
    [[ ${WEBAPP:-0} == instalado ]] && instalado=1
    if [[ $sem_php -eq 1 && ${WEBAPP:-0} != 1 ]]; then
        erro "PHP=0 (sem PHP) com WEBAPP=${WEBAPP:-0} no $CONF: sem o PHP, o app novo tem de estar publicado (WEBAPP=1)."
    fi
    if [[ ( ${WEBAPP:-0} == 1 || $instalado -eq 1 ) && $sem_webapp -eq 0 ]]; then
        webapp=1
        : "${WEBAPP_BASE:?}" "${WEBAPP_PORTA:?}" "${NODE_DIR:?}" "${PNPM_CJS:?}" "${PW_BROWSERS:?}"
        local lib=${UNIFICAR_WEBAPP_LIB:-${UNIFICAR_LIB_DIR:-/usr/local/lib/unificar}/webapp.sh}
        [[ -r $lib ]] || erro "não encontrei $lib (rode 'sudo provisionar.sh --somente scripts')."
        # shellcheck source=SCRIPTDIR/lib/webapp.sh
        source "$lib"
        export PNPM_STORE=$WEBAPP_BASE/pnpm-store
    fi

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
    if [[ $sem_php -eq 1 ]]; then
        msg "Modo SEM PHP: sem php -l; dump do banco (unificar-backup --dump-publicar); migrações pelo Node (unificar-migrar --aplicar); sem reload do PHP-FPM"
    elif [[ $instalado -eq 1 ]]; then
        msg "App novo INSTALADO SEM PUBLICAR: a versão é construída e ativada no link, sem reiniciar nada"
    fi
    git -c advice.detachedHead=false checkout --quiet --detach "$novo"

    if [[ -f $REPO/deploy/vps/publicar.sh ]] && ! cmp -s "$REPO/deploy/vps/publicar.sh" "$0"; then
        aviso "deploy/vps mudou nesta versão: depois, rode 'sudo $REPO/deploy/vps/provisionar.sh' para instalar a nova configuração do servidor."
    fi

    # ---- 2. sintaxe (só com o PHP) ------------------------------------------------
    if [[ $sem_php -eq 0 ]]; then
        msg "Conferindo a sintaxe dos .php (php -l)"
        local ruins
        ruins=$(git ls-files -z -- '*.php' ':!:webapp/*' ':!:tests/*' ':!:deploy/*' \
            | xargs -0 -n 50 -P 4 "$PHP_BIN" -l 2>&1 | grep -v '^No syntax errors' || true)
        [[ -z $ruins ]] || { printf '%s\n' "$ruins" >&2; erro "erro de sintaxe: nada foi publicado."; }
    fi

    # ---- 2b. app novo: build da versão (antes de mexer em qualquer coisa) -----
    local wversao=""
    if [[ $webapp -eq 1 ]]; then
        if ! git cat-file -e "$novo:webapp/package.json" 2>/dev/null; then
            aviso "este commit não tem webapp/: o app novo continua na versão publicada."
        else
            wversao=$WEBAPP_BASE/versoes/$novo
            if [[ -f $wversao/VERSAO ]]; then
                msg "App novo: versão $(git log -1 --format=%h "$novo") já construída (reaproveitada)"
            elif [[ $simular -eq 1 ]]; then
                msg "App novo: construiria a versão $(git log -1 --format=%h "$novo") em $wversao"
            else
                msg "App novo: build do webapp/ de $(git log -1 --format=%h "$novo") (pnpm install --frozen-lockfile, build, deploy --prod)"
                # Pasta de construção a partir do COMMIT (git archive), e não do
                # clone: node_modules e dist nunca sujam o clone de publicação.
                local fonte=$WEBAPP_BASE/construcao/$novo
                rm -rf -- "$fonte" "$wversao"
                install -d -m 0755 "$fonte"
                git archive --format=tar "$novo" webapp | tar -x -C "$fonte" --strip-components=1
                # As migrações do MESMO commit vão dentro da versão (MIGRACOES_DIR).
                rm -rf -- "$fonte.sql"
                install -d -m 0755 "$fonte.sql"
                git archive --format=tar "$novo" sql/migrations | tar -x -C "$fonte.sql"
                webapp_construir "$fonte" "$wversao" "$fonte.sql/sql/migrations"
                rm -rf -- "$fonte.sql"
                printf '%s\n%s\n' "$novo" "$(git log -1 --format='%h %s (%cI)' "$novo")" >"$wversao/VERSAO"
                rm -rf -- "$fonte"
                ok "versão pronta em $wversao"
            fi
            if [[ -f $wversao/VERSAO ]]; then
                webapp_conferir_chromium "$wversao" "$PW_BROWSERS"
            fi
        fi
    fi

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
        if [[ $webapp -eq 1 && -n $wversao ]]; then
            msg "App novo: publicado agora $(head -1 "$WEBAPP_BASE/atual/VERSAO" 2>/dev/null | cut -c1-12 || echo '(nenhuma)'); iria para ${novo:0:12}"
        fi
        msg "Passos que rodariam:"
        if [[ $sem_php -eq 1 ]]; then
            printf '      %s\n' "3. sudo unificar-backup --dump-publicar (dump 0600 do banco)" \
                "4. rsync do commit para $RAIZ" "5. sudo unificar-permissoes (modo sem PHP)" \
                "6. link atual → ${novo:0:12} e sudo unificar-migrar --aplicar (as duas pastas)" \
                "7b. restart do unificar-webapp e /healthz, PDF e pasta dos Documentos" \
                "8. unificar-smoke-test --sem-php --app"
        else
            printf '      %s\n' "3. scripts/backup.php --no-files (como $USUARIO_APP)" \
                "4. rsync do commit para $RAIZ" "5. sudo unificar-permissoes" \
                "6. scripts/migrate.php (como $USUARIO_APP)" "7. reload do php$PHP_VERSAO-fpm"
            [[ $webapp -eq 1 && $instalado -eq 1 ]] && printf '      %s\n' "7b. link atual → ${novo:0:12} (sem reiniciar: instalado sem publicar)"
            [[ $webapp -eq 1 && $instalado -eq 0 ]] && printf '      %s\n' "7b. link atual → ${novo:0:12}, restart do unificar-webapp e /healthz"
            printf '      %s\n' "8. unificar-smoke-test"
        fi
        git -c advice.detachedHead=false checkout --quiet --detach "${atual:-$novo}"
        msg "Nada foi alterado."
        return 0
    fi

    # ---- 3. backup do banco, com o código ainda velho ----------------------------
    if [[ $sem_backup -eq 0 && $sem_php -eq 1 ]]; then
        msg "Dump do banco antes de publicar (sem PHP)"
        sudo /usr/local/sbin/unificar-backup --dump-publicar \
            || erro "o dump do banco falhou: nada foi publicado. Use --sem-backup só se souber por quê."
    elif [[ $sem_backup -eq 0 && -f $RAIZ/scripts/backup.php ]]; then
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
    sudo /usr/local/sbin/unificar-permissoes \
        || erro "o acerto das pastas de dados (unificar-permissoes, passo 5) falhou. O código novo JÁ foi copiado para $RAIZ, mas as migrações e a recarga do PHP-FPM não rodaram: veja a mensagem acima, corrija e publique de novo."

    # ---- 6. migrações ------------------------------------------------------------
    # Sem o PHP, as migrações são do executor do Node (as duas pastas, V1), com
    # a versão nova no link "atual" (é de lá que o unificar-migrar lê) e o
    # Node velho ainda no ar; se uma falhar, o link volta e nada reinicia.
    local wanterior_migr=""
    if [[ $sem_php -eq 1 && $sem_migracao -eq 0 && $webapp -eq 1 && -n $wversao ]]; then
        msg "Migrações de banco pendentes (executor do Node, conta de DDL)"
        wanterior_migr=$(readlink "$WEBAPP_BASE/atual" 2>/dev/null || true)
        ln -sfn "versoes/$novo" "$WEBAPP_BASE/atual.novo"
        mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
        if ! sudo /usr/local/sbin/unificar-migrar --aplicar; then
            if [[ -n $wanterior_migr ]]; then
                ln -sfn "$wanterior_migr" "$WEBAPP_BASE/atual.novo"
                mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
            fi
            erro "uma migração falhou (unificar-migrar --aplicar, acima). O link do app novo voltou para ${wanterior_migr:-a anterior} e o Node NÃO foi reiniciado. Confira 'sudo unificar-migrar --status'; uma migração que parou no meio pede o backup do passo 3 (README, voltar atrás)."
        fi
    elif [[ $sem_php -eq 0 && $sem_migracao -eq 0 ]]; then
        msg "Migrações de banco pendentes"
        sudo -u "$USUARIO_APP" "$PHP_BIN" "$RAIZ/scripts/migrate.php" \
            || erro "uma migração falhou. O código novo JÁ está no ar: confira a tela Administração > Atualizações de banco e o README (voltar atrás)."
    fi

    # ---- 7. troca de uma vez (só com o PHP) ----------------------------------------
    if [[ $sem_php -eq 0 ]]; then
        msg "Recarregando o PHP-FPM (limpa o OPcache)"
        sudo /usr/bin/systemctl reload "php$PHP_VERSAO-fpm"
    fi

    # ---- 7b. app novo: troca de versão ------------------------------------------
    if [[ $webapp -eq 1 && -n $wversao && $instalado -eq 1 ]]; then
        # Instalado sem publicar (T-7): só o link; a unit está parada.
        ln -sfn "versoes/$novo" "$WEBAPP_BASE/atual.novo"
        mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
        ok "app novo: versão ${novo:0:12} ativada no link (instalado sem publicar: nada reiniciado)"
    elif [[ $webapp -eq 1 && -n $wversao ]]; then
        msg "App novo: ativando ${novo:0:12} e reiniciando o unificar-webapp"
        local wanterior
        wanterior=$(readlink "$WEBAPP_BASE/atual" 2>/dev/null || true)
        # Sem o PHP, o passo 6 já pôs a versão nova no link: o anterior é o de antes dele.
        [[ -n $wanterior_migr ]] && wanterior=$wanterior_migr
        # Link trocado de uma vez (rename): o systemd sempre vê uma versão
        # inteira, a velha ou a nova.
        ln -sfn "versoes/$novo" "$WEBAPP_BASE/atual.novo"
        mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
        sudo /usr/bin/systemctl restart unificar-webapp.service
        # /healthz (banco e Redis), o gerador de PDF (abre o Chromium com o
        # sandbox) E a pasta dos arquivos dos Documentos (grava e apaga um
        # temporário, como o Node na caixa da unit): uma versão com o
        # navegador quebrado (pdf-07) ou sem poder gravar os documentos não
        # fica no ar.
        if webapp_esperar_saude "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz" 40 \
            && webapp_conferir_pdf "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/pdf" \
            && webapp_conferir_documentos "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/documentos"; then
            ok "app novo no ar (/app/api/healthz ok, gerador de PDF ok, pasta dos Documentos ok)"
            webapp_limpar_versoes "$WEBAPP_BASE/versoes" "$WEBAPP_BASE/atual" 3
            # As tarefas agendadas da versão nova (o --listar do dist/tarefas.js)
            # têm o timer delas? Tarefa nova sem timer não roda: o timer é do
            # provisionar.sh (deploy/vps/systemd/unificar-tarefa@<nome>.timer).
            if [[ -f $wversao/api/dist/tarefas.js ]]; then
                local nome faltam=""
                while IFS= read -r nome; do
                    [[ -f /etc/systemd/system/unificar-tarefa@$nome.timer ]] || faltam+=" $nome"
                done < <("$NODE_DIR/bin/node" "$wversao/api/dist/tarefas.js" --listar 2>/dev/null \
                    | grep -o '"nome":"[a-z][a-z0-9-]*"' | cut -d'"' -f4 || true)
                [[ -z $faltam ]] || aviso "tarefa(s) desta versão sem timer instalado:$faltam — rode 'sudo $REPO/deploy/vps/provisionar.sh --somente webapp'."
            fi
        else
            if [[ -n $wanterior && $wanterior != "versoes/$novo" && -d $WEBAPP_BASE/$wanterior ]]; then
                ln -sfn "$wanterior" "$WEBAPP_BASE/atual.novo"
                mv -T "$WEBAPP_BASE/atual.novo" "$WEBAPP_BASE/atual"
                sudo /usr/bin/systemctl restart unificar-webapp.service || true
                aviso "o app novo NÃO subiu na versão nova: o link voltou para $wanterior e o serviço foi reiniciado nela."
            fi
            erro "o app novo não respondeu no /healthz, o gerador de PDF falhou ou a pasta dos Documentos não aceita gravação (journalctl -u unificar-webapp -n 80; sudo unificar-permissoes). O PHP desta versão JÁ está publicado; o app novo ficou na anterior."
        fi
    fi

    printf '%s\n' "$novo" >"$REPO/.git/unificar-publicado"
    printf '%s %s %s %s\n' "$(date '+%F %T')" "$(id -un)" "$novo" "$(git log -1 --format=%s "$novo")" \
        >>"$REPO/.git/unificar-publicacoes.log"

    # ---- 8. fumaça -----------------------------------------------------------------
    if [[ $sem_smoke -eq 0 ]]; then
        msg "Smoke test em https://$DOMINIO"
        local smoke_app=()
        [[ ${WEBAPP:-0} == 1 ]] && smoke_app=(--app --app-porta "$WEBAPP_PORTA")
        [[ $sem_php -eq 1 ]] && smoke_app+=(--sem-php)
        if ! /usr/local/bin/unificar-smoke-test "${smoke_app[@]}" "https://$DOMINIO"; then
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
