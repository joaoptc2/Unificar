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

# comparar_migracoes BANCO PASTA — as migrações aplicadas no BANCO
# (schema_migrations) × os .sql da PASTA (a sql/migrations da versão
# publicada, MIGRACOES_DIR do webapp.env). É o Core\BackupRestore::
# comparaMigracoes do PHP, depois de uma restauração (carga1-03 da revisão da
# etapa 3): avisa quantas faltam (snapshot anterior a uma migração já
# publicada: rode o unificar-migrar antes de liberar o uso) e quantas sobram
# (snapshot de uma versão mais nova). Só avisa — nunca aplica nem bloqueia; a
# saída leva só contagens. Os nomes que começam com ponto ficam de fora, como
# no glob('*.sql') do PHP e no unificar-migrar.
comparar_migracoes() {
    local banco=$1 pasta=$2 aplicadas arquivos faltam sobram total
    if [[ -z $pasta || ! -d $pasta ]]; then
        aviso "a pasta das migrações da versão publicada não foi achada (MIGRACOES_DIR): confira com 'sudo unificar-migrar --status' antes de liberar o uso"
        return 0
    fi
    if ! aplicadas=$(mariadb -N -B "$banco" -e 'SELECT filename FROM schema_migrations' 2>/dev/null); then
        aviso "o banco restaurado não tem schema_migrations: rode 'sudo unificar-migrar --status' antes de liberar o uso"
        return 0
    fi
    arquivos=$(find "$pasta" -maxdepth 1 -type f -name '*.sql' ! -name '.*' -printf '%f\n' | LC_ALL=C sort)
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
