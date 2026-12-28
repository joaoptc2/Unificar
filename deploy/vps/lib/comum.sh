# shellcheck shell=bash
# ============================================================================
#  PLATAFORMA UNIFICADA — funções comuns do provisionamento e do ensaio local
#
#  Carregado com `source` pelo provisionar.sh e pelo ensaio/ensaio-local.sh.
#  O ensaio usa EXATAMENTE a mesma função de preenchimento de modelos que a
#  produção: se o modelo do Nginx ou do pool tiver um marcador órfão ou uma
#  regra quebrada, é no ensaio que isso aparece, e não no dia da troca.
# ============================================================================

msg()   { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()    { printf '    \033[32mok\033[0m  %s\n' "$*"; }
aviso() { printf '    \033[33mAVISO\033[0m %s\n' "$*" >&2; }
erro()  { printf '\033[1;31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# conferir_leitura USUARIO ARQUIVO... — o USUARIO lê cada ARQUIVO?
#
# Para o passo que troca de usuário e lê direto do repositório (no ensaio, o
# build do app novo e o publicar.sh rodam como o deploy). Num clone em
# ~pessoa (HOME_MODE 0750 no Ubuntu 24.04) ou numa pasta 0700, o usuário não
# atravessa o caminho e o passo só falharia no meio, com "Permission denied",
# depois de ter criado usuário, instalado o Node e mexido no banco. Conferido
# no começo, a mensagem diz qual pasta ele não atravessa. Roda como root.
conferir_leitura() {
    local usuario=$1 arq atual parte barreira
    local -a partes
    shift
    id "$usuario" >/dev/null 2>&1 || erro "o usuário $usuario não existe"
    for arq in "$@"; do
        runuser -u "$usuario" -- test -r "$arq" && continue
        atual=
        barreira=
        IFS=/ read -ra partes <<<"${arq#/}"
        for parte in "${partes[@]:0:${#partes[@]}-1}"; do
            [[ -n $parte ]] || continue
            atual+=/$parte
            if ! runuser -u "$usuario" -- test -x "$atual"; then
                barreira=$atual
                break
            fi
        done
        [[ -z $barreira ]] || erro "o usuário $usuario precisa ler $arq, mas não atravessa $barreira ($(stat -c '%U:%G %a' "$barreira")): ponha o repositório numa pasta que ele alcance (ex.: /srv ou /opt) ou abra a pasta para ele (chmod o+x $barreira)"
        erro "o usuário $usuario não lê $arq ($(stat -c '%U:%G %a' "$arq" 2>/dev/null || echo 'não existe'))"
    done
}

# renderizar MODELO DESTINO CHAVE=valor [CHAVE=valor ...]
#
# Troca cada @@CHAVE@@ do modelo pelo valor. Recusa gravar se sobrar algum
# @@MARCADOR@@ sem valor: um "@@CERT@@" esquecido no Nginx não é erro de
# sintaxe — o nginx -t só reclamaria do arquivo inexistente, e um marcador num
# comentário passaria despercebido para sempre.
#
# Grava só se o conteúdo mudou e devolve 0 quando mudou, 1 quando ficou igual
# — é o que permite recarregar um serviço SÓ quando a configuração dele mudou,
# e rodar o provisionamento quantas vezes for preciso.
renderizar() {
    local modelo=$1 destino=$2
    shift 2
    [[ -f $modelo ]] || erro "modelo não encontrado: $modelo"

    local conteudo par chave valor
    conteudo=$(<"$modelo")
    for par in "$@"; do
        chave=${par%%=*}
        valor=${par#*=}
        # Aspas no padrão e no valor: troca literal, sem glob e sem o "&"
        # do patsub_replacement do bash 5.2.
        conteudo=${conteudo//"@@${chave}@@"/"$valor"}
    done

    local sobra
    sobra=$(grep -o '@@[A-Z0-9_]*@@' <<<"$conteudo" | sort -u | tr '\n' ' ' || true)
    [[ -z $sobra ]] || erro "marcadores sem valor em $modelo: $sobra"

    if [[ -f $destino ]] && [[ "$(cat "$destino")" == "$conteudo" ]]; then
        return 1
    fi
    mkdir -p "$(dirname "$destino")"
    printf '%s\n' "$conteudo" >"$destino.novo"
    mv -f "$destino.novo" "$destino"
    return 0
}

# carregar_env ARQUIVO — lê o .env com os segredos, conferindo dono e modo.
#
# O arquivo tem senha do banco e chaves do object storage: precisa ser do root
# e 600. Um .env legível por outros é recusado em vez de "corrigido" em
# silêncio, porque o vazamento pode já ter acontecido e alguém precisa saber.
carregar_env() {
    local arq=$1
    [[ -f $arq ]] || erro "arquivo de configuração não encontrado: $arq (copie de .env.example)"
    local modo dono
    modo=$(stat -c '%a' "$arq")
    dono=$(stat -c '%U' "$arq")
    if [[ $modo != 600 && $modo != 400 ]] || [[ $dono != root ]]; then
        erro "$arq precisa ser do root com modo 600 (está $dono, $modo). Corrija: chown root:root $arq && chmod 600 $arq"
    fi
    set -a
    # shellcheck disable=SC1090
    source "$arq"
    set +a
}

# sincronizar_codigo ORIGEM DESTINO [opções extras do rsync ...]
#
# Copia o código do clone do git para a pasta servida, com as regras de
# publicar.filtro (o que não vai e o que é dado de runtime protegido do
# --delete). É a MESMA função no publicar.sh e no ensaio local: o ensaio
# prova o filtro que a produção vai usar.
#
#  --delay-updates  os arquivos novos são gravados à parte e trocados todos
#                   no fim, de uma vez: a janela em que o PHP veria metade do
#                   código novo e metade do velho cai de minutos para o tempo
#                   de uma sequência de renomeações.
#  --chmod          código é 0755/0644, sempre, venha como vier do git.
#  --checksum, sem -t  compara pelo CONTEÚDO e não copia a data do git (que
#                   o clone põe como "agora" em todo arquivo). Arquivo igual
#                   não é tocado; arquivo que mudou ganha a data da
#                   publicação — que é justamente o ?v=<mtime> que o
#                   core_asset() põe no CSS/JS para o navegador buscar de novo.
sincronizar_codigo() {
    local origem=${1%/} destino=${2%/}
    shift 2
    local filtro=$origem/deploy/vps/publicar.filtro
    [[ -f $filtro ]] || erro "filtro de publicação não encontrado: $filtro"
    [[ -f $origem/index.php && -f $origem/core/bootstrap.php ]] || erro "$origem não parece o código do portal"
    rsync -rl --checksum --perms --chmod=D0755,F0644 --delete --delay-updates \
        --filter="merge $filtro" "$@" "$origem/" "$destino/"
}

# escapar_sql TEXTO — conteúdo seguro entre aspas simples no SQL da MariaDB.
escapar_sql() {
    local s=${1//\\/\\\\}
    printf '%s' "${s//\'/\'\'}"
}

# ---- Executor único (cron.executor; webapp/docs/migracao-total.md §8.5) ----

# executor_normalizado VALOR — a regra ÚNICA de leitura do cron.executor
# (achado seg1-08): minúsculas ASCII e sem nenhum espaço ASCII (espaço, tab,
# quebra de linha, CR, VT, FF), em qualquer posição. É a mesma do Node
# (Nucleo.executorNormalizado, packages/shared/src/nucleo/tarefas.ts) e a
# do smoke-test.sh. Antes, o Node aparava com o trim() do JS e rodava as
# tarefas com "node<tab>", enquanto o TRIM do MariaDB e o `mariadb -B` (que
# escapa o tab como os dois caracteres "\t") davam "node\t" ao provisionar e
# ao unificar-executor: os dois lados discordavam sobre quem roda.
executor_normalizado() {
    LC_ALL=C tr -d ' \t\n\r\v\f' <<<"$1" | LC_ALL=C tr '[:upper:]' '[:lower:]'
}

# ler_executor BANCO — imprime o cron.executor de settings, normalizado
# (vazio = ausente; o NULL do banco sai "null", que também não é "node").
# Sai com 1 se a consulta falhar (banco fora do ar, sem a tabela): quem
# chama NÃO pode tratar a falha como "não é node" e religar o cron.php
# (achados seg1-08 e carga1-07). --raw: o valor sai cru, sem o escape do -B.
ler_executor() {
    local v
    [[ $1 =~ ^[A-Za-z0-9_]{1,64}$ ]] || return 1
    v=$(mariadb -N -B --raw --default-character-set=utf8mb4 "$1" -e "SELECT setting_value FROM settings WHERE setting_key = 'cron.executor'" 2>/dev/null) || return 1
    executor_normalizado "$v"
}

# executor_ajustar_cron_do_php BANCO RAIZ CONFIG_DIR — o unificar-cron.timer
# do PHP conforme o cron.executor (etapa systemd do provisionar.sh): com
# "node", desligado (um provisionamento depois da virada não pode religá-lo);
# com outro valor (ou ausente) e o código e o config.php no lugar, ligado.
# Se a consulta FALHAR, o timer não é tocado (antes, a falha virava "não é
# node" e o timer era religado — carga1-07). Usa lembrar() de quem chama.
executor_ajustar_cron_do_php() {
    local banco=$1 raiz=$2 config=$3 executor
    if ! executor=$(ler_executor "$banco"); then
        lembrar "não consegui ler cron.executor no banco $banco (fora do ar?): o unificar-cron.timer NÃO foi tocado (está: $(systemctl is-enabled unificar-cron.timer 2>/dev/null || echo '?')). Rode a etapa de novo com o banco no ar."
        return 0
    fi
    if [[ $executor == node ]]; then
        if systemctl is-enabled --quiet unificar-cron.timer 2>/dev/null; then
            systemctl disable --now unificar-cron.timer >/dev/null 2>&1 || true
            lembrar "unificar-cron.timer DESLIGADO: cron.executor = node (as rotinas são do Node; a contingência R2, até D+1, é 'unificar-executor php')."
        else
            ok "unificar-cron.timer desligado (cron.executor = node)"
        fi
    elif [[ -f $raiz/cron.php && -f $config/config.php ]]; then
        systemctl enable --now unificar-cron.timer >/dev/null 2>&1
        ok "unificar-cron.timer ativo ($(systemctl show -P NextElapseUSecRealtime unificar-cron.timer 2>/dev/null || echo '?'))"
    else
        lembrar "unificar-cron.timer NÃO ativado: falta o código ou o config.php. Rode esta etapa de novo depois do primeiro deploy."
    fi
}

# executor_desligar_tarefas_do_node BANCO MOTIVO TIMER... — desliga os
# timers das tarefas do Node (TAREFAS_NODE=0 ou WEBAPP_PUBLICAR=0), MAS só
# se o cron.executor não for "node": depois da virada o cron.php está
# desligado, e desligar os timers deixaria as rotinas sem ninguém (achado
# carga1-05). Com "node", ou com a consulta falhando, nada é tocado e o
# aviso diz por quê. Usa lembrar() de quem chama.
executor_desligar_tarefas_do_node() {
    local banco=$1 motivo=$2 exe t
    shift 2
    if ! exe=$(ler_executor "$banco"); then
        lembrar "não consegui ler cron.executor no banco $banco (fora do ar?): os timers das tarefas do Node NÃO foram tocados ($motivo)."
        return 0
    fi
    if [[ $exe == node ]]; then
        lembrar "PERIGO: $motivo, mas cron.executor = node: desligar os timers das tarefas deixaria as rotinas sem NINGUÉM (o cron.php fica desligado depois da virada). Os timers NÃO foram tocados. Depois da virada, TAREFAS_NODE=1 no unificar.env; para voltar ao PHP, antes 'unificar-executor php --confirmar' (§8.12)."
        return 0
    fi
    for t in "$@"; do
        if systemctl is-enabled --quiet "$t" 2>/dev/null || systemctl is-active --quiet "$t" 2>/dev/null; then
            systemctl disable --now "$t" >/dev/null 2>&1 || true
            lembrar "timer $t DESLIGADO ($motivo; cron.executor = ${exe:-ausente}: quem roda as rotinas é o cron.php)."
        fi
    done
}

# ---- Modo "sem PHP" da virada (etapa 11, webapp/docs/virada.md V13–V16) ----

# modo_sem_php ARQUIVO_ENV — sai com 0 quando o unificar.env diz PHP_PUBLICAR=0
# (o modo "sem PHP" da virada: o Node é o portal inteiro, o PHP-FPM fica
# desligado). Ausente, vazio ou 1: o modo de hoje, com o PHP (o do R2 até a
# manhã de D+1). Qualquer outro valor é erro de quem editou o arquivo, e
# derruba quem chamou (nunca vira um modo por engano).
modo_sem_php() {
    local v
    v=$(valor_env_arquivo "$1" PHP_PUBLICAR)
    case ${v:-1} in
        0) return 0 ;;
        1) return 1 ;;
        *) erro "PHP_PUBLICAR precisa ser 0 ou 1 no $1 (está '$v')" ;;
    esac
}

# valor_env_arquivo ARQUIVO CHAVE — o valor de CHAVE= num arquivo .env (sem as
# aspas em volta; vazio se a linha não existe ou o arquivo não pode ser lido).
# Lê sem executar o arquivo (nada de "source" de um arquivo que outro editou).
valor_env_arquivo() {
    [[ -r $1 ]] || return 0
    sed -n "s/^$2=//p" "$1" | tail -1 | sed -E 's/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/'
}

# nginx_modo PHP_PUBLICAR — o que muda no site do Nginx entre os dois modos
# (V16), para o provisionar.sh e o ensaio preencherem os MESMOS modelos do
# mesmo jeito: em NGINX_MODO_ENTRADA, o modelo do trecho dos pontos de
# entrada ("/", "/index.php" e o desvio do canal); em NGINX_MODO_LOG, o
# formato do access log (sem o PHP, só o caminho: m/page/a/action eram as
# telas do PHP); em NGINX_MODO_UPLOADS_MANUTENCAO, a regra das pastas públicas
# antigas da Manutenção (servidas com o PHP; negadas sem ele).
nginx_modo() {
    # shellcheck disable=SC2034  # lidas por quem chama
    case $1 in
        1)
            NGINX_MODO_ENTRADA=unificar-entrada-php.conf
            NGINX_MODO_LOG=unificar_sem_args
            NGINX_MODO_UPLOADS_MANUTENCAO='# (modo PHP: as pastas antigas da Manutenção seguem servidas, como o PHP as usa)'
            ;;
        0)
            NGINX_MODO_ENTRADA=unificar-entrada-node.conf
            NGINX_MODO_LOG=unificar_uri
            NGINX_MODO_UPLOADS_MANUTENCAO='location ^~ /uploads/manutencao/ { deny all; }'
            ;;
        *) erro "PHP_PUBLICAR precisa ser 0 ou 1 (está '$1')" ;;
    esac
}

# codigo_enderecos_antigos VALOR — o código HTTP dos redirecionamentos dos
# endereços antigos que o Nginx responde sozinho (o desvio do canal de
# denúncias no modo sem PHP), pelo ENDERECOS_ANTIGOS_PERMANENTE do webapp.env
# — o mesmo que o Node lê para a rota do tradutor (virada.md V27, V29):
# vazio ou 0 → 302, até a limpeza de D+1; 1 → 301. Outro valor é erro (o
# Node também o recusa e não sobe).
codigo_enderecos_antigos() {
    case ${1:-0} in
        0) printf '302' ;;
        1) printf '301' ;;
        *) erro "ENDERECOS_ANTIGOS_PERMANENTE precisa ser 0 ou 1 (está '$1')" ;;
    esac
}

# sudoers_do_modo PHP_PUBLICAR WEBAPP_PUBLICAR DEPLOY USUARIO_APP PHP_VERSAO
# PHP_BIN — as três partes variáveis do sudoers do deploy (sudoers/
# unificar-deploy), em SUDOERS_SERVICOS, SUDOERS_PHP_CLI e SUDOERS_WEBAPP,
# para o provisionar.sh e o ensaio (que valida o modelo com o visudo -c) as
# preencherem do mesmo jeito (V21).
sudoers_do_modo() {
    local php=$1 webapp=$2 deploy=$3 app=$4 versao=$5 bin=$6
    # shellcheck disable=SC2034  # lidas por quem chama
    if [[ $php == 1 ]]; then
        SUDOERS_SERVICOS="/usr/bin/systemctl reload php$versao-fpm, /usr/bin/systemctl reload nginx, /usr/bin/systemctl start unificar-cron.service"
        SUDOERS_PHP_CLI="$deploy ALL=($app) NOPASSWD: $bin"
    else
        SUDOERS_SERVICOS="/usr/bin/systemctl reload nginx"
        SUDOERS_PHP_CLI="# (sem o PHP: PHP_PUBLICAR=0 — nem o PHP como $app, nem o PHP-FPM, nem o cron.php)"
    fi
    # shellcheck disable=SC2034
    if [[ $webapp == 1 && $php == 1 ]]; then
        SUDOERS_WEBAPP="$deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart unificar-webapp.service"
    elif [[ $webapp == 1 ]]; then
        SUDOERS_WEBAPP="$deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart unificar-webapp.service, /usr/local/sbin/unificar-migrar --aplicar, /usr/local/sbin/unificar-backup --dump-publicar"
    else
        SUDOERS_WEBAPP="# (app novo não publicado: WEBAPP_PUBLICAR=$webapp — nada além do PHP)"
    fi
}

# escrever_estado_backup ARQUIVO PARTE JSON — o estado.json que a tela de
# status do backup lê (webapp/docs/porte-administracao.md AD106, decisão
# DA1): PARTE é "backup", "conferencia" ou "ensaio" e JSON o objeto dela;
# as outras partes do arquivo ficam como estavam. Só números, datas e o id
# curto do snapshot — nada de nome de arquivo, caminho ou trecho de log.
# Grava por troca de nome (a API nunca lê um arquivo pela metade), 0644, na
# pasta do comprovante (só o root grava; o Node só lê). Nunca derruba quem
# chamou: o backup já está no repositório; sem o estado, a tela mostra o
# último que conseguiu registrar (e o checkup acusa a idade).
escrever_estado_backup() {
    local arq=$1 parte=$2 json=$3 dir tmp atual='{}'
    case $parte in
        backup | conferencia | ensaio) ;;
        *) aviso "parte desconhecida do estado do backup: $parte"; return 0 ;;
    esac
    dir=$(dirname -- "$arq")
    if [[ ! -d $dir ]] || ! tmp=$(mktemp "$dir/.estado.XXXXXX" 2>/dev/null); then
        aviso "não consegui gravar em $dir: o estado do backup ($parte) NÃO foi registrado para a tela de status."
        return 0
    fi
    if [[ -s $arq ]] && jq -e 'type == "object"' "$arq" >/dev/null 2>&1; then
        atual=$(jq -c . "$arq")
    fi
    if ! jq -c --argjson v "$json" --arg p "$parte" \
        '{backup, conferencia, ensaio} + {($p): $v} | with_entries(select(.value != null))' <<<"$atual" >"$tmp" 2>/dev/null; then
        rm -f -- "$tmp"
        aviso "estado do backup ($parte) ilegível: NÃO registrado."
        return 0
    fi
    chmod 0644 "$tmp"
    mv -f -- "$tmp" "$arq"
}

# comparar_migracoes BANCO PASTA [SEM_NODE] — as migrações aplicadas no BANCO
# (schema_migrations) × os .sql da PASTA (a sql/migrations da versão
# publicada, MIGRACOES_DIR do webapp.env). É o Core\BackupRestore::
# comparaMigracoes do PHP, depois de uma restauração (carga1-03 da revisão da
# etapa 3): avisa quantas faltam (snapshot anterior a uma migração já
# publicada: rode o unificar-migrar antes de liberar o uso) e quantas sobram
# (snapshot de uma versão mais nova). Só avisa — nunca aplica nem bloqueia; a
# saída leva só contagens. Os nomes que começam com ponto ficam de fora, como
# no glob('*.sql') do PHP e no unificar-migrar. As migrações do D (subpasta
# node/, etapa 11; gravadas como "node/<arquivo>") contam também, como no
# unificar-migrar — menos com SEM_NODE = "sem-node" (o restaurar.sh
# --contingencia, o R2: o banco do retrato é o de antes do D).
comparar_migracoes() {
    local banco=$1 pasta=$2 sem_node=${3:-} aplicadas arquivos faltam sobram total
    if [[ -z $pasta || ! -d $pasta ]]; then
        aviso "a pasta das migrações da versão publicada não foi achada (MIGRACOES_DIR): confira com 'sudo unificar-migrar --status' antes de liberar o uso"
        return 0
    fi
    if ! aplicadas=$(mariadb -N -B "$banco" -e "SELECT filename FROM schema_migrations$([[ $sem_node == sem-node ]] && echo " WHERE filename NOT LIKE 'node/%'")" 2>/dev/null); then
        aviso "o banco restaurado não tem schema_migrations: rode 'sudo unificar-migrar --status' antes de liberar o uso"
        return 0
    fi
    arquivos=$({
        find "$pasta" -maxdepth 1 -type f -name '*.sql' ! -name '.*' -printf '%f\n'
        if [[ -d $pasta/node && $sem_node != sem-node ]]; then
            find "$pasta/node" -maxdepth 1 -type f -name '*.sql' ! -name '.*' -printf 'node/%f\n'
        fi
    } | LC_ALL=C sort)
    aplicadas=$(LC_ALL=C sort <<<"$aplicadas")
    total=$(grep -c . <<<"$arquivos" || true)
    faltam=$(LC_ALL=C comm -23 <(grep . <<<"$arquivos" || true) <(grep . <<<"$aplicadas" || true) | wc -l)
    sobram=$(LC_ALL=C comm -13 <(grep . <<<"$arquivos" || true) <(grep . <<<"$aplicadas" || true) | wc -l)
    if [[ $faltam -eq 0 && $sobram -eq 0 ]]; then
        ok "migrações: o banco restaurado tem as $total da versão publicada"
        return 0
    fi
    if [[ $faltam -gt 0 ]]; then
        aviso "faltam $faltam migração(ões) da versão publicada neste banco: rode 'sudo unificar-migrar --aplicar' antes de liberar o uso"
    fi
    if [[ $sobram -gt 0 ]]; then
        aviso "o banco restaurado traz $sobram migração(ões) que não existem nesta versão (snapshot de uma versão mais nova?): confira antes de liberar o uso"
    fi
    return 0
}
