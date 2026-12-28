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
#                             unificar:<Node> 0710 (storage/ e storage/uploads/,
#                                            só com o app novo ligado): o Node
#                                            só ATRAVESSA, para chegar à pasta
#                                            dele (abaixo); não lista nem lê o
#                                            resto, que segue 0770 do site
#      uploads/manutencao     <Node> 0750 (pastas) e 0640 (arquivos), só com o
#                                            app novo ligado: a raiz privada da
#                                            Manutenção (fotos de OS, de limpeza
#                                            e de inspeção, certificados de
#                                            calibração; DM4/DM105), só do Node
#                                            — nem o PHP nem o www-data entram
#      uploads/rh/<privadas>  unificar 0770  a raiz privada do RH (as seis de
#                                            RH_PRIVADAS), criada aqui; do PHP
#                                            até o modo "sem PHP" (etapa 11)
#    uploads/                 unificar 0755  o Nginx lê o que é público
#      chat/attachments, documentos, rh/<privadas>
#                             unificar 0750  só saem pelo PHP; o www-data não
#                                            atravessa a pasta (segunda tranca)
#      layouts                unificar:<Node> 0775  só com o app novo ligado:
#                                            o PHP e o Node gravam as imagens
#                                            dos layouts (as mesmas linhas)
#      documentos             unificar:unificar-documentos 3770 (pastas) e
#                             0640 (arquivos), só com o app novo ligado: o
#                                            PHP e o Node gravam e leem os
#                                            arquivos dos documentos pelo grupo
#                                            comum; o www-data continua fora
#    modules/documentos/logs, cache
#                             unificar 0770  caminho fixo no código do módulo
#    <base>/backups           unificar 0750  pacotes do backup interno do sistema
#                                            (Core\Backup prefere a pasta IRMÃ da
#                                            instalação; ver README)
#    <base>/portal-config     root:unificar 0750 / config.php 0640
#    sessões do PHP           unificar 0700
#
#  MODO "SEM PHP" (PHP_PUBLICAR=0 no unificar.env; etapa 11, plano §8.3 e
#  webapp/docs/virada.md V14): o dono dos DADOS passa a ser o usuário do Node
#  (unificar-webapp); nenhum arquivo muda de lugar nem de nome.
#    storage/                 unificar:<Node> 0710  o Node só atravessa até
#                                            storage/uploads; logs/, cache/ e
#                                            backups/ ficam do usuário do PHP
#                                            (0770), congelados até a limpeza
#    storage/uploads          <Node> 0750 (pastas) e 0640 (arquivos), inteira:
#                                            a raiz privada do RH (documents,
#                                            certificates, resumes,
#                                            announcement_files, vaccines,
#                                            complaints com a .espera) e a da
#                                            Manutenção; sem a travessia DM112
#    uploads/                 <Node> 0755/0644 nas públicas (branding,
#                                            layouts, chat/emojis, chat/avatars,
#                                            rh/employees|photos|announcements|
#                                            rewards, intranet e as pastas
#                                            antigas da Manutenção, que o Nginx
#                                            nega) e 0750/0640 nas privadas
#                                            (chat/attachments, documentos e as
#                                            privadas antigas do RH), sem
#                                            travessia do www-data
#    o grupo unificar-documentos deixa de ser usado (os arquivos ficam do
#    Node); BACKUPS_DIR, modules/documentos/logs|cache, portal-config e as
#    sessões do PHP ficam como estão até a limpeza de D+1.
#  O modo de hoje (PHP_PUBLICAR=1, o padrão) é o do R2 até a manhã de D+1: ele
#  devolve o dono de tudo ao usuário do PHP, com as mesmas travas abaixo.
#  WEBAPP_PUBLICAR=instalado (o Node instalado sem publicar, T-7) conta como
#  desligado: as pastas seguem só do PHP.
#
#  SEGURANÇA — este script roda como ROOT dentro de pastas que o usuário do
#  site controla (ele pode apagar, renomear e criar qualquer coisa em
#  storage/ e uploads/). A primeira versão fazia "chown unificar" e "chmod"
#  como root nesses caminhos; o ensaio provou o furo: o site troca
#  uploads/chat/emojis por um link para uma pasta do root, o próximo deploy
#  roda este script, e a pasta do root passa a ser do site — com /etc ou
#  /usr/local/sbin como alvo, é o site virando root. Por isso, aqui:
#   - link simbólico no lugar de uma pasta que o script trata é RECUSADO
#     (o script para, e alguém precisa olhar);
#   - chown só com -h: nunca segue link, então trocar um arquivo por link no
#     meio do caminho muda o dono do próprio link, e nada mais;
#   - chmod e mkdir dentro das pastas do site rodam COMO o usuário do site
#     (setpriv): chmod segue link, e um arquivo trocado por um link para
#     /etc/shadow entre o find e o chmod viraria 0644 se fosse o root. Como o
#     usuário do site, o kernel recusa. E o que ele pode mudar assim, ele já
#     podia mudar sozinho.
#  O mesmo vale para o usuário de deploy, dono do código: o "chmod o-w" do
#  fim roda como ele.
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
BACKUPS_DIR=${BACKUPS_DIR:-$BASE/backups}
# App novo (opcional): com WEBAPP_PUBLICAR=1 e o usuário dele criado,
# uploads/layouts passa a ser gravável também pelo Node (ver abaixo).
WEBAPP_PUBLICAR=${WEBAPP_PUBLICAR:-0}
USUARIO_WEBAPP=${USUARIO_WEBAPP:-unificar-webapp}
# Grupo dos arquivos de Documentos com o app novo ligado: só o usuário do
# PHP e o do Node (o provisionar.sh cria e põe os dois; lib/webapp.sh).
GRUPO_DOCUMENTOS=${GRUPO_DOCUMENTOS:-unificar-documentos}

# Modo "sem PHP" da virada (PHP_PUBLICAR=0): o Node é o dono dos dados.
PHP_PUBLICAR=${PHP_PUBLICAR:-1}

# Subpastas do RH que o código declara públicas (Upload::$publicSubdirs).
RH_PUBLICAS=(employees photos announcements rewards)
# Pastas PÚBLICAS de uploads/ no modo sem PHP (0755/0644; o Nginx entrega só o
# que as regras dele deixam): a marca, os layouts, os emojis e os avatares do
# chat, as públicas do RH, a intranet e as pastas antigas da Manutenção (que o
# Nginx do modo sem PHP nega; os arquivos ficam no disco).
PUBLICAS_SEM_PHP=(branding layouts intranet chat chat/emojis chat/avatars rh
    rh/employees rh/photos rh/announcements rh/rewards
    manutencao manutencao/os_photos manutencao/calibrations manutencao/cleaning manutencao/inspections)
# Subpastas da raiz privada da Manutenção (<STORAGE_DIR>/uploads/manutencao,
# com STORAGE_DIR = $RAIZ/storage no webapp.env): o "subdir" do uploadFile do
# PHP, que o token gravado no banco repete (webapp/docs/porte-manutencao.md
# DM4 e DM105).
MANUTENCAO_SUBPASTAS=(os_photos calibrations cleaning inspections)
# Subpastas da raiz PRIVADA do RH, <RAIZ>/storage/uploads/rh (o
# Upload::privateDir do PHP e a STORAGE_DIR do app novo; webapp/docs/porte-rh.md
# §16): documentos, atestados e certificados, currículos, anexos de
# comunicados, comprovantes de vacina e anexos do canal de denúncias.
RH_PRIVADAS=(documents certificates resumes announcement_files vaccines complaints)

recusar() {
    echo "unificar-permissoes: $*" >&2
    exit 1
}

id "$USUARIO_APP" >/dev/null 2>&1 || recusar "usuário $USUARIO_APP não existe (rode o provisionar.sh)."
[[ -d $RAIZ && ! -L $RAIZ ]] || recusar "pasta do portal não existe (ou é link): $RAIZ"

# como_app / como_deploy COMANDO... — roda como o usuário, sem shell e sem
# PAM (setpriv, e não sudo/runuser: nada de sessão aberta no journal a cada
# arquivo).
como_app() {
    setpriv --reuid="$USUARIO_APP" --regid="$USUARIO_APP" --init-groups -- "$@"
}
como_deploy() {
    setpriv --reuid="$USUARIO_DEPLOY" --regid="$USUARIO_DEPLOY" --init-groups -- "$@"
}
como_webapp() {
    setpriv --reuid="$USUARIO_WEBAPP" --regid="$USUARIO_WEBAPP" --init-groups -- "$@"
}

# sem_link CAMINHO — recusa link simbólico no lugar de pasta/arquivo tratado.
sem_link() {
    [[ ! -L $1 ]] || recusar "$1 é um LINK SIMBÓLICO (para $(readlink -- "$1")). Nenhuma pasta de dados do portal é link: isto é engano de quem mexeu à mão ou sinal de invasão pelo usuário do site. Investigue antes de rodar de novo."
}

# pasta_app CAMINHO MODO — pasta do usuário do site: cria se faltar e acerta
# dono e modo, sem nunca seguir link (ver SEGURANÇA no cabeçalho).
pasta_app() {
    local d=$1 modo=$2
    sem_link "$d"
    if [[ ! -e $d ]]; then
        # Numa pasta-mãe do root ou do deploy (lista FIXA abaixo), quem cria
        # é o root — ali o site não tem como trocar nada por baixo. Em
        # qualquer outra (dentro de storage/ e uploads/), quem cria é o
        # próprio site: se a mãe tiver sido trocada por um link para /etc
        # entre uma verificação e outra, o mkdir dele falha, e o do root
        # teria criado uma pasta do site dentro de /etc. A decisão é pelo
        # NOME da mãe, nunca por um teste no disco que o site pudesse
        # adulterar.
        case $(dirname -- "$d") in
            "$RAIZ" | "$BASE" | "$RAIZ/modules/documentos" | "$(dirname -- "$SESSOES_DIR")")
                mkdir -m "$modo" -- "$d" ;;
            *)
                como_app mkdir -m "$modo" -- "$d" ;;
        esac
    fi
    [[ -d $d && ! -L $d ]] || recusar "$d não é uma pasta"
    chown -h "$USUARIO_APP:$USUARIO_APP" -- "$d"
    como_app chmod "$modo" -- "$d"
}

# arvore CAMINHO MODO_PASTA MODO_ARQUIVO [PULAR ...] — dono do app em tudo
# dentro, menos nas subpastas PULAR (tratadas à parte, com modo próprio).
# Só toca no que está diferente: numa pasta de uploads com milhares de
# arquivos, reescrever tudo a cada deploy seria lento e sujaria o ctime.
# As privadas são PULADAS em vez de "abertas e fechadas de novo": no meio do
# caminho elas ficariam legíveis pelo Nginx, e é justamente o que se quer
# impedir. O find nunca desce por link (-P, o padrão).
# ARVORE_FIXOS (global): pastas que o find atravessa SEM mexer nelas (o dono
# e o modo delas são postos à parte) — storage/ e storage/uploads/ com o app
# novo ligado, que o Node atravessa (0710): reescrevê-las a cada passada para
# 0770 e de volta deixaria o Node sem caminho até a pasta dele no meio de um
# envio.
ARVORE_FIXOS=()
arvore() {
    local dir=$1 mp=$2 ma=$3
    shift 3
    local poda=() fixos=() p
    for p in "$@"; do
        poda+=(-path "$p" -prune -o)
    done
    for p in "${ARVORE_FIXOS[@]}"; do
        fixos+=(-path "$p" -o)
    done
    # Dono: root, só com -h.
    find "$dir" "${poda[@]}" "${fixos[@]}" \( -not -user "$USUARIO_APP" -o -not -group "$USUARIO_APP" \) \
        -exec chown -h "$USUARIO_APP:$USUARIO_APP" {} +
    # Modo: como o usuário do site. Pastas com "\;" (uma a uma, ANTES de o
    # find entrar nelas): uma pasta sem permissão de leitura é consertada
    # antes de ser lida. Arquivos em lote.
    como_app find "$dir" "${poda[@]}" "${fixos[@]}" -type d -not -perm "$mp" -exec chmod "$mp" {} \;
    como_app find "$dir" "${poda[@]}" "${fixos[@]}" -type f -not -perm "$ma" -exec chmod "$ma" {} +
}

# pasta_travessia CAMINHO — storage/ ou storage/uploads/ com o app novo
# ligado: dono o site (que continua com tudo), grupo o do Node, 0710 — o
# Node só atravessa, para chegar à raiz privada da Manutenção; não lista a
# pasta nem entra nas outras (que seguem 0770 do site). Na troca, a pasta
# passa por 0700 (nada para grupo nenhum) antes de o grupo mudar: nunca fica
# com o modo antigo (0770) para o grupo novo. Se já está certa, nada é tocado.
pasta_travessia() {
    local d=$1
    sem_link "$d"
    if [[ ! -e $d ]]; then
        case $(dirname -- "$d") in
            "$RAIZ") mkdir -m 0700 -- "$d" ;;
            *) como_app mkdir -m 0700 -- "$d" ;;
        esac
    fi
    [[ -d $d && ! -L $d ]] || recusar "$d não é uma pasta"
    [[ $(stat -c '%U:%G %a' -- "$d") == "$USUARIO_APP:$USUARIO_WEBAPP 710" ]] && return 0
    chown -h "$USUARIO_APP" -- "$d"
    como_app chmod 0700 -- "$d"
    chown -h ":$USUARIO_WEBAPP" -- "$d"
    como_app chmod 0710 -- "$d"
}

# ---- o app novo está ligado? --------------------------------------------------
# Com WEBAPP_PUBLICAR=1 e o usuário do Node criado: uploads/layouts e
# uploads/documentos divididos com o PHP (abaixo) e a raiz privada da
# Manutenção do Node (logo a seguir). Desligado (o padrão), tudo fica do site.
layouts_webapp=0
if [[ $WEBAPP_PUBLICAR == 1 ]]; then
    if id "$USUARIO_WEBAPP" >/dev/null 2>&1; then
        layouts_webapp=1
    else
        echo "AVISO: WEBAPP_PUBLICAR=1, mas o usuário $USUARIO_WEBAPP não existe (rode o provisionar.sh --somente webapp): uploads/layouts, uploads/documentos e storage/ ficam só do site." >&2
    fi
fi
manutencao_webapp=$layouts_webapp
[[ $PHP_PUBLICAR == 0 || $PHP_PUBLICAR == 1 ]] || recusar "PHP_PUBLICAR precisa ser 0 ou 1 (está '$PHP_PUBLICAR')."
sem_php=0
if [[ $PHP_PUBLICAR == 0 ]]; then
    id "$USUARIO_WEBAPP" >/dev/null 2>&1 \
        || recusar "PHP_PUBLICAR=0 (o modo sem PHP), mas o usuário $USUARIO_WEBAPP não existe (rode o provisionar.sh --somente webapp)."
    sem_php=1
fi

# ---- modo "sem PHP": o Node dono dos dados (etapa 11) ----------------------------
# pasta_webapp CAMINHO MODO — pasta do Node: cria se faltar e acerta dono e
# modo, sem seguir link. Como no pasta_app: numa mãe do root ou do deploy
# (RAIZ) quem cria é o root; numa do site (storage/), o site (e o root a passa
# ao Node com chown -h); no resto (dentro do que já é do Node), o Node.
pasta_webapp() {
    local d=$1 modo=$2
    sem_link "$d"
    if [[ ! -e $d ]]; then
        case $(dirname -- "$d") in
            "$RAIZ") mkdir -m 0700 -- "$d" ;;
            "$RAIZ/storage") como_app mkdir -m 0700 -- "$d" ;;
            *) como_webapp mkdir -m 0700 -- "$d" ;;
        esac
    fi
    [[ -d $d && ! -L $d ]] || recusar "$d não é uma pasta"
    chown -h "$USUARIO_WEBAPP:$USUARIO_WEBAPP" -- "$d"
    como_webapp chmod "$modo" -- "$d"
}

# O -exec do find nas árvores do Node (sh -c, "$0" é o dono ou o modo): todos
# de uma vez e, se falhar, um a um; o que sumiu entre o find listar e o
# comando agir (o Node apagou um temporário, um anexo vencido) não para o
# script; o que falhou e existe para (como em uploads/documentos, v3-06).
# shellcheck disable=SC2016 # o "$0" e o "$@" são do sh -c, não daqui
CHOWN_TOLERANTE='chown -h -- "$0" "$@" 2>/dev/null && exit 0
r=0
for f do
    e=$(chown -h -- "$0" "$f" 2>&1) && continue
    { [ -e "$f" ] || [ -L "$f" ]; } || continue
    printf "%s\n" "$e" >&2; r=1
done
exit $r'
# shellcheck disable=SC2016
CHMOD_TOLERANTE='chmod -- "$0" "$@" 2>/dev/null && exit 0
r=0
for f do
    e=$(chmod -- "$0" "$f" 2>&1) && continue
    [ -e "$f" ] || continue
    printf "%s\n" "$e" >&2; r=1
done
exit $r'

# arvore_webapp CAMINHO MODO_PASTA MODO_ARQUIVO [PULAR ...] — dono o Node em
# tudo dentro (menos as PULAR), só onde está diferente. O temporário que o Node
# ainda escreve (.envio-*.part, .saude-*.part) fica como está; o de mais de 2
# horas é sobra de envio que caiu (o root apaga, -delete não segue link).
arvore_webapp() {
    local dir=$1 mp=$2 ma=$3
    shift 3
    local poda=() p
    for p in "$@"; do
        poda+=(-path "$p" -prune -o)
    done
    local temp=( \( -type f \( -name '.envio-*.part' -o -name '.saude-*.part' \) \) )
    # Sem a poda: o -delete liga o -depth, e com -prune junto o find recusa
    # tudo e sai com 1 (o set -e pararia o script no meio de uploads/). Apagar
    # o temporário velho também nas pastas podadas não abre nada.
    find "$dir" -ignore_readdir_race "${temp[@]}" -mmin +120 -delete
    find "$dir" -ignore_readdir_race "${poda[@]}" "${temp[@]}" -prune -o \
        \( -not -user "$USUARIO_WEBAPP" -o -not -group "$USUARIO_WEBAPP" \) \
        -exec sh -c "$CHOWN_TOLERANTE" "$USUARIO_WEBAPP:$USUARIO_WEBAPP" {} +
    como_webapp find "$dir" -ignore_readdir_race "${poda[@]}" -type d -not -perm "$mp" \
        -exec sh -c "$CHMOD_TOLERANTE" "$mp" {} \;
    como_webapp find "$dir" -ignore_readdir_race "${poda[@]}" "${temp[@]}" -prune -o \
        -type f -not -perm "$ma" -exec sh -c "$CHMOD_TOLERANTE" "$ma" {} +
}

# dados_sem_php — storage/ e uploads/ no modo sem PHP (o cabeçalho diz o
# desenho). Roda NO LUGAR das duas seções de baixo (storage/ e uploads/ do
# modo PHP); o resto do script (modules/documentos, BACKUPS_DIR, a
# configuração, as sessões, os avisos de link e de código) é igual.
dados_sem_php() {
    local sub d nome p publica
    # storage/: do site, com a travessia do Node; logs/cache/backups do site.
    pasta_travessia "$RAIZ/storage"
    for sub in logs cache backups; do
        pasta_app "$RAIZ/storage/$sub" 0770
    done
    ARVORE_FIXOS=("$RAIZ/storage")
    arvore "$RAIZ/storage" 0770 0660 "$RAIZ/storage/uploads"
    ARVORE_FIXOS=()
    # storage/uploads inteira do Node (as raízes privadas do RH e da Manutenção).
    pasta_webapp "$RAIZ/storage/uploads" 0750
    pasta_webapp "$RAIZ/storage/uploads/rh" 0750
    for sub in "${RH_PRIVADAS[@]}"; do
        pasta_webapp "$RAIZ/storage/uploads/rh/$sub" 0750
    done
    pasta_webapp "$RAIZ/storage/uploads/manutencao" 0750
    for sub in "${MANUTENCAO_SUBPASTAS[@]}"; do
        pasta_webapp "$RAIZ/storage/uploads/manutencao/$sub" 0750
    done
    arvore_webapp "$RAIZ/storage/uploads" 0750 0640

    # uploads/: do Node; públicas 0755/0644, privadas 0750/0640.
    pasta_webapp "$RAIZ/uploads" 0755
    for sub in "${PUBLICAS_SEM_PHP[@]}"; do
        pasta_webapp "$RAIZ/uploads/$sub" 0755
    done
    local privadas_np=("$RAIZ/uploads/chat/attachments" "$RAIZ/uploads/documentos")
    for d in "$RAIZ"/uploads/rh/*/; do
        d=${d%/}
        sem_link "$d"
        [[ -d $d ]] || continue
        nome=$(basename -- "$d")
        publica=0
        for p in "${RH_PUBLICAS[@]}"; do [[ $nome == "$p" ]] && publica=1; done
        [[ $publica -eq 1 ]] || privadas_np+=("$d")
    done
    arvore_webapp "$RAIZ/uploads" 0755 0644 "${privadas_np[@]}"
    for d in "${privadas_np[@]}"; do
        pasta_webapp "$d" 0750
        arvore_webapp "$d" 0750 0640
    done
    # uploads/documentos vinha com setgid e sticky do modo dividido (3770):
    # o chmod numérico preserva o setgid de pasta — tirado aqui.
    como_webapp find "$RAIZ/uploads/documentos" -ignore_readdir_race -type d -perm /3000 \
        -exec sh -c "$CHMOD_TOLERANTE" g-s,a-t {} +
}

if [[ $sem_php -eq 1 ]]; then
    dados_sem_php
else
# ---- storage/ (modo PHP: até o dia D, e no R2) --------------------------------
# Com o app novo ligado, a raiz privada da Manutenção (<STORAGE_DIR>/uploads/
# manutencao, STORAGE_DIR = $RAIZ/storage no webapp.env; DM4 e DM105 de
# webapp/docs/porte-manutencao.md) é do Node, e SÓ dele: nenhum grupo
# dividido com o PHP (plano da migração, §4.5). storage/ e storage/uploads/
# ficam do site com o grupo do Node e 0710 (o Node atravessa; não lista nem
# entra em logs/, cache/, backups/ nem nas privadas do RH, que seguem 0770 do
# site); a pasta da Manutenção e as subpastas, do Node, 0750/0640. O www-data
# continua sem entrar em storage/. Desligado, tudo volta ao site (0770/0660,
# pelo arvore abaixo, que então não poda a pasta). No modo "sem PHP" da
# virada (etapa 11, plano §8.3), storage/uploads inteira passa ao Node.
if [[ $manutencao_webapp -eq 1 ]]; then
    pasta_travessia "$RAIZ/storage"
else
    pasta_app "$RAIZ/storage" 0770
fi
# Temporários de foto de OS, certificado ou foto de limpeza e inspeção
# (.envio-<hex>.part) que o Node deixou ao cair no meio de um envio (carga1-09
# da Manutenção). Sobra de mais de 2 horas é apagada pelo root, como em
# uploads/documentos.
if [[ -d "$RAIZ/storage/uploads/manutencao" ]]; then
    find "$RAIZ/storage/uploads/manutencao" -ignore_readdir_race -type f -name '.envio-*.part' \
        -mmin +120 -delete
fi
for sub in logs cache backups; do
    pasta_app "$RAIZ/storage/$sub" 0770
done
if [[ $manutencao_webapp -eq 1 ]]; then
    pasta_travessia "$RAIZ/storage/uploads"
    ARVORE_FIXOS=("$RAIZ/storage" "$RAIZ/storage/uploads")
    arvore "$RAIZ/storage" 0770 0660 "$RAIZ/storage/uploads/manutencao"
    ARVORE_FIXOS=()
    m=$RAIZ/storage/uploads/manutencao
    sem_link "$m"
    # A mãe (storage/uploads) é do site: quem cria é o site; o root passa a
    # pasta ao Node só com chown -h (um link posto no lugar muda só o dono do
    # próprio link). Dentro dela, quem cria e quem dá o modo é o Node.
    [[ -e $m ]] || como_app mkdir -m 0700 -- "$m"
    [[ -d $m && ! -L $m ]] || recusar "$m não é uma pasta"
    chown -h "$USUARIO_WEBAPP:$USUARIO_WEBAPP" -- "$m"
    como_webapp chmod 0750 -- "$m"
    for sub in "${MANUTENCAO_SUBPASTAS[@]}"; do
        sem_link "$m/$sub"
        [[ -e $m/$sub ]] || como_webapp mkdir -m 0750 -- "$m/$sub"
    done
    find "$m" -ignore_readdir_race \( -not -user "$USUARIO_WEBAPP" -o -not -group "$USUARIO_WEBAPP" \) \
        -exec chown -h "$USUARIO_WEBAPP:$USUARIO_WEBAPP" {} +
    como_webapp find "$m" -ignore_readdir_race -type d -not -perm 0750 -exec chmod 0750 {} \;
    # O temporário que o Node ainda escreve (.envio-*.part) fica como está.
    como_webapp find "$m" -ignore_readdir_race -type f -not -name '.envio-*.part' -not -perm 0640 \
        -exec chmod 0640 {} +
else
    pasta_app "$RAIZ/storage/uploads" 0770
    arvore "$RAIZ/storage" 0770 0660
fi
# Raiz privada do RH: storage/uploads/rh e as seis subpastas, do usuário do
# site como o resto de storage/ (o Upload do PHP grava aqui; a mãe é do site,
# então quem cria é o site — pasta_app). O app novo tem estas pastas no
# ReadWritePaths da unit (lib/webapp.sh, webapp_rh_escrita), mas NADA de grupo
# dividido com o PHP (plano §4.5 de webapp/docs/migracao-total.md): o Node só
# grava aqui depois do modo "sem PHP" deste script (etapa 11, plano §8.3), que
# passa a raiz privada inteira ao usuário do Node. Até lá, o envio com arquivo
# do RH pelo /app é recusado e a rotina rh-rotina sai com erro sem apagar.
pasta_app "$RAIZ/storage/uploads/rh" 0770
for sub in "${RH_PRIVADAS[@]}"; do
    pasta_app "$RAIZ/storage/uploads/rh/$sub" 0770
done

# ---- uploads/ ----------------------------------------------------------------
pasta_app "$RAIZ/uploads" 0755
for sub in branding chat chat/emojis chat/avatars rh; do
    pasta_app "$RAIZ/uploads/$sub" 0755
done

# Privadas: dono só o app, sem travessia para o www-data. Mesmo que uma regra
# do Nginx fosse apagada, o disco recusaria (segunda tranca, como o .htaccess
# de cada uma fazia na hospedagem).
privadas=("$RAIZ/uploads/chat/attachments" "$RAIZ/uploads/documentos" "$RAIZ/uploads/rh/announcement_files")
for d in "$RAIZ"/uploads/rh/*/; do
    d=${d%/}
    sem_link "$d"
    [[ -d $d ]] || continue
    nome=$(basename "$d")
    publica=0
    for p in "${RH_PUBLICAS[@]}"; do [[ $nome == "$p" ]] && publica=1; done
    if [[ $publica -eq 0 ]]; then
        privadas+=("$d")
    fi
done
# Sem duplicatas (announcement_files aparece nas duas listas).
mapfile -t privadas < <(printf '%s\n' "${privadas[@]}" | sort -u)

# uploads/layouts com o app novo ligado: o PHP (dono) e o Node (pelo grupo)
# gravam as imagens do cadastro de layouts na MESMA pasta — as linhas de
# intra_layouts apontam para ela, dos dois lados. Pasta 0775
# unificar:<usuário do Node>, sem setgid e sem sticky: cada um apaga o que
# o outro gravou (trocar a logo de um layout criado do outro lado), e os
# arquivos 0644 continuam legíveis pelo Nginx. O Node não ganha nada além
# disso: as pastas privadas e o resto de uploads/ seguem do site (de
# storage/, só a travessia até a raiz privada da Manutenção, acima).
# Desligado (o padrão), a pasta fica como todo o resto de uploads/.
# (O app novo ligado — layouts_webapp — é decidido antes de storage/.)

# uploads/documentos com o app novo ligado (docs/porte-documentos.md §6.5 do
# webapp): o PHP e o Node gravam e leem os MESMOS arquivos (as linhas de
# doc_documents e doc_document_versions apontam para eles, dos dois lados).
# Pelo grupo GRUPO_DOCUMENTOS, do qual só os dois usuários fazem parte:
#   - pastas 3770 unificar:<grupo>: o setgid faz todo arquivo e pasta novos
#     nascerem com o grupo, quem quer que grave; o sticky impede que um lado
#     apague ou renomeie o que é do outro (nenhum dos dois apaga arquivo de
#     documento, D72 — só o Node apaga o temporário DELE, .envio-*.part);
#   - arquivos 0640: o Node grava 0640 (com o grupo da pasta); o PHP, 0644
#     (umask 022 do FPM), e o move_uploaded_file, quando renomeia o
#     temporário, deixa o grupo do próprio PHP — o Node lê esse pelo
#     "outros" do 0644, que ninguém de fora alcança (as pastas não dão nada
#     aos outros). Aqui todos viram 0640 unificar:<grupo>;
#   - "outros" sem nada: o www-data não atravessa a pasta (segunda tranca,
#     além do "deny all" do Nginx em /uploads/documentos/).
# O Node não ganha mais nada: as outras pastas privadas e o resto de
# uploads/ seguem do site (de storage/, só a raiz privada da Manutenção). Desligado, a pasta volta a ser privada do PHP
# como as outras (0750/0640 unificar:unificar).
documentos_webapp=0
if [[ $layouts_webapp -eq 1 ]]; then
    if ! getent group "$GRUPO_DOCUMENTOS" >/dev/null; then
        echo "AVISO: o grupo $GRUPO_DOCUMENTOS não existe (rode o provisionar.sh --somente webapp): uploads/documentos fica só do site." >&2
    elif ! id -nG "$USUARIO_APP" | tr ' ' '\n' | grep -qxF "$GRUPO_DOCUMENTOS" \
        || ! id -nG "$USUARIO_WEBAPP" | tr ' ' '\n' | grep -qxF "$GRUPO_DOCUMENTOS"; then
        echo "AVISO: $USUARIO_APP e $USUARIO_WEBAPP precisam estar no grupo $GRUPO_DOCUMENTOS (rode o provisionar.sh --somente webapp): uploads/documentos fica só do site." >&2
    else
        documentos_webapp=1
    fi
fi
if [[ $documentos_webapp -eq 1 ]]; then
    mapfile -t privadas < <(printf '%s\n' "${privadas[@]}" | grep -vxF "$RAIZ/uploads/documentos")
fi

if [[ $layouts_webapp -eq 1 ]]; then
    arvore "$RAIZ/uploads" 0755 0644 "${privadas[@]}" "$RAIZ/uploads/layouts" "$RAIZ/uploads/documentos"
else
    arvore "$RAIZ/uploads" 0755 0644 "${privadas[@]}"
fi
for d in "${privadas[@]}"; do
    pasta_app "$d" 0750
    arvore "$d" 0750 0640
done

if [[ $documentos_webapp -eq 1 ]]; then
    d=$RAIZ/uploads/documentos
    sem_link "$d"
    # A mãe (uploads/) é do site: quem cria é o site (ver pasta_app).
    [[ -e $d ]] || como_app mkdir -m 0750 -- "$d"
    [[ -d $d && ! -L $d ]] || recusar "$d não é uma pasta"
    # Para o -exec do find em uploads/documentos (sh -c, "$0" é o dono ou o
    # modo): o comando com todos os arquivos de uma vez e, se falhar, um a um;
    # o arquivo que falhou e já não existe sumiu depois de o find listar (o
    # envio terminou, o documento foi apagado) e não para o script; o que
    # falhou e existe é erro de verdade e para (v3-trava_deploy-06).
    # shellcheck disable=SC2016 # o "$0" e o "$@" são do sh -c, não daqui
    chown_tolerante='chown -h -- "$0" "$@" 2>/dev/null && exit 0
r=0
for f do
    e=$(chown -h -- "$0" "$f" 2>&1) && continue
    { [ -e "$f" ] || [ -L "$f" ]; } || continue
    printf "%s\n" "$e" >&2; r=1
done
exit $r'
    # shellcheck disable=SC2016
    chmod_tolerante='chmod -- "$0" "$@" 2>/dev/null && exit 0
r=0
for f do
    e=$(chmod -- "$0" "$f" 2>&1) && continue
    [ -e "$f" ] || continue
    printf "%s\n" "$e" >&2; r=1
done
exit $r'
    # Os temporários que o Node AINDA escreve (.envio-<hex>.part de um envio
    # em andamento, .saude-<hex>.part da conferência) ficam de fora (carga2-03):
    # trocar o dono no meio do envio fazia o link() do Node falhar com EPERM
    # (fs.protected_hardlinks), o envio dava 500 e o temporário, com o arquivo
    # inteiro, ficava para sempre — numa pasta com sticky, o Node não apaga o
    # que deixou de ser dele. Temporário que ninguém escreve há mais de 2 horas
    # é sobra de envio que caiu: o root apaga (-delete não segue link).
    # O Node apaga o temporário quando o envio termina (e um documento
    # removido sai da pasta) enquanto o find varre (v3-trava_deploy-06):
    # -ignore_readdir_race pula o que sumiu entre ler a pasta e olhar o
    # arquivo, e o chown/chmod abaixo toleram o que sumiu entre o find listar
    # e o comando agir — antes, o set -e parava o script no meio (e o
    # publicar.sh entre a cópia do código e as migrações).
    find "$d" -ignore_readdir_race -type f \( -name '.envio-*.part' -o -name '.saude-*.part' \) \
        -mmin +120 -delete
    # Só ARQUIVO com nome de temporário fica de fora (v3-trava_deploy-07): uma
    # pasta com esse nome (o Node não cria pastas assim) recebe dono e modo
    # como as outras — antes, ela escapava do chown, o chmod do site dava
    # EPERM nela e o script parava em toda publicação.
    while IFS= read -r -d '' estranha; do
        echo "AVISO: pasta com nome de temporário do Node em uploads/documentos (o Node não cria pastas assim; confira e apague): $estranha" >&2
    done < <(find "$d" -ignore_readdir_race -mindepth 1 -type d \( -name '.envio-*.part' -o -name '.saude-*.part' \) -print0)
    # Dono e grupo pelo root, sem seguir link (-h); o modo pelo próprio site,
    # que é dono depois do chown e está no grupo (sem estar no grupo, o
    # kernel tiraria o setgid em silêncio no chmod).
    find "$d" -ignore_readdir_race \( -type f \( -name '.envio-*.part' -o -name '.saude-*.part' \) \) -prune -o \
        \( -not -user "$USUARIO_APP" -o -not -group "$GRUPO_DOCUMENTOS" \) \
        -exec sh -c "$chown_tolerante" "$USUARIO_APP:$GRUPO_DOCUMENTOS" {} +
    como_app find "$d" -ignore_readdir_race -type d -not -perm 3770 -exec sh -c "$chmod_tolerante" 3770 {} \;
    como_app find "$d" -ignore_readdir_race -type f -not -name '.envio-*.part' -not -name '.saude-*.part' \
        -not -perm 0640 -exec sh -c "$chmod_tolerante" 0640 {} +
elif [[ -d $RAIZ/uploads/documentos ]]; then
    # Desligado depois de ligado: o arvore acima devolveu dono e grupo ao
    # site e o modo 0750, mas o chmod numérico preserva o setgid de pasta.
    como_app find "$RAIZ/uploads/documentos" -type d -perm /3000 -exec chmod g-s,a-t {} +
fi

if [[ $layouts_webapp -eq 1 ]]; then
    d=$RAIZ/uploads/layouts
    pasta_app "$d" 0775
    # O grupo é trocado pelo root, sem seguir link (-h); o modo, pelo próprio
    # site (dono da pasta e dos arquivos depois do chown), como no resto.
    chown -h "$USUARIO_APP:$USUARIO_WEBAPP" -- "$d"
    find "$d" -mindepth 1 \( -not -user "$USUARIO_APP" -o -not -group "$USUARIO_WEBAPP" \) \
        -exec chown -h "$USUARIO_APP:$USUARIO_WEBAPP" {} +
    como_app find "$d" -mindepth 1 -type d -not -perm 0775 -exec chmod 0775 {} \;
    como_app find "$d" -mindepth 1 -type f -not -perm 0644 -exec chmod 0644 {} +
fi

fi  # (fim do modo PHP de storage/ e uploads/; o modo sem PHP é o dados_sem_php)

# ---- modules/documentos (caminhos fixos no código do módulo) -----------------
if [[ -d $RAIZ/modules/documentos ]]; then
    for sub in logs cache; do
        pasta_app "$RAIZ/modules/documentos/$sub" 0770
        arvore "$RAIZ/modules/documentos/$sub" 0770 0660
    done
fi

# ---- pacotes do backup interno, FORA da raiz servida ----------------------------
# O Core\Backup grava em dirname(BASE_PATH)/backups quando consegue criar e
# gravar ali, e só cai em storage/backups se não conseguir. Criar a pasta
# aqui, com o dono certo, é o que faz a tela e o cron concordarem sobre onde
# os pacotes estão (o README manda fixar backup.path no config.php também).
pasta_app "$BACKUPS_DIR" 0750
# As pastas do root dentro dela ficam como estão (0700/0600 do root): o
# retrato da virada e as guardas da contingência R2 (virada/, com o dump do
# banco, a cópia do unificar.env e a cópia do canal de denúncias) e os dumps
# de antes de publicar. Sem a poda, o permissoes.sh do T0 (passo 8) e o do R2
# (passo 5) as davam ao usuário do PHP com 0640 (achado do ensaio do R2,
# virada.md V37).
arvore "$BACKUPS_DIR" 0750 0640 "$BACKUPS_DIR/virada" "$BACKUPS_DIR/antes-de-publicar"

# ---- configuração fora da raiz servida ---------------------------------------
# Pasta do root (o site só lê): aqui o root pode agir direto, porque nem o
# site nem o deploy gravam em BASE nem em CONFIG_DIR.
sem_link "$CONFIG_DIR"
[[ -d $CONFIG_DIR ]] || mkdir -m 0750 -- "$CONFIG_DIR"
chown -h root:"$USUARIO_APP" -- "$CONFIG_DIR"
chmod 0750 -- "$CONFIG_DIR"
if [[ -e $CONFIG_DIR/config.php ]]; then
    sem_link "$CONFIG_DIR/config.php"
    chown -h root:"$USUARIO_APP" -- "$CONFIG_DIR/config.php"
    chmod 0640 -- "$CONFIG_DIR/config.php"
fi
if [[ -f $RAIZ/config/config.php ]]; then
    echo "AVISO: existe $RAIZ/config/config.php DENTRO da raiz servida." >&2
    echo "       O bootstrap usa $CONFIG_DIR/config.php primeiro; apague a cópia de dentro." >&2
fi

# ---- sessões do PHP ----------------------------------------------------------
pasta_app "$SESSOES_DIR" 0700

# ---- links simbólicos nas pastas de dados --------------------------------------
# Nenhum upload legítimo é link, e o Nginx não segue link em uploads/
# (disable_symlinks). Um link lá dentro é sinal de algo errado: só avisa
# (apagar evidência não é papel deste script).
links=$(find "$RAIZ/storage" "$RAIZ/uploads" -type l -print 2>/dev/null | head -20)
if [[ -n $links ]]; then
    echo "AVISO: links simbólicos dentro das pastas de dados (primeiros 20) — investigue:" >&2
    printf '  %s\n' "$links" >&2
fi

# ---- o código não pode ser gravável pelo site --------------------------------
# Procura fora das pastas de dados qualquer coisa do usuário do site ou
# gravável por outros. Não "conserta" dono de código: isso esconderia um
# deploy feito do jeito errado. Só avisa — e tira a escrita de "outros" do
# que é do deploy, COMO o deploy (o mesmo motivo do chmod como o site acima).
podar_dados=(\( -path "$RAIZ/storage" -o -path "$RAIZ/uploads"
             -o -path "$RAIZ/modules/documentos/logs" -o -path "$RAIZ/modules/documentos/cache" \) -prune)
gravaveis=$(find "$RAIZ" "${podar_dados[@]}" \
    -o \( -user "$USUARIO_APP" -o -perm -o+w \) -print 2>/dev/null | head -20)
if [[ -n $gravaveis ]]; then
    echo "AVISO: arquivos de CÓDIGO graváveis pelo site ou por qualquer um (primeiros 20):" >&2
    printf '  %s\n' "$gravaveis" >&2
    como_deploy find "$RAIZ" "${podar_dados[@]}" \
        -o -user "$USUARIO_DEPLOY" -perm -o+w -not -type l -exec chmod o-w {} + 2>/dev/null || true
fi

if [[ $sem_php -eq 1 ]]; then
    echo "permissões conferidas em $RAIZ (modo SEM PHP: dados do $USUARIO_WEBAPP)"
else
    echo "permissões conferidas em $RAIZ"
fi
