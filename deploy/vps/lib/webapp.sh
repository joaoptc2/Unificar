# shellcheck shell=bash
# ============================================================================
#  PLATAFORMA UNIFICADA — funções do app novo (Node), usadas pelo
#  provisionar.sh, pelo publicar.sh e pelo ensaio local
#
#  Carregado com `source` DEPOIS de lib/comum.sh (usa msg, ok, aviso, erro) e
#  de webapp/versoes.conf (NODE_*, PNPM_*, CHROMIUM_*). Como o lib/comum.sh,
#  é a MESMA função no VPS e no ensaio: o ensaio instala o Node, o pnpm e o
#  Chromium com a conferência de resumo de verdade, monta a versão com o
#  mesmo build e aplica os mesmos privilégios no banco.
# ============================================================================

# ---- Downloads conferidos ------------------------------------------------------

# resumo_confere ALGORITMO ESPERADO ARQUIVO
#   sha256: hexadecimal (o formato do SHASUMS256.txt do Node);
#   sha512: base64 (o "integrity" do npm, sem o prefixo "sha512-").
resumo_confere() {
    local alg=$1 esperado=$2 arq=$3 obtido
    case $alg in
        sha256) obtido=$(sha256sum -- "$arq" | cut -d' ' -f1) ;;
        sha512) obtido=$(openssl dgst -sha512 -binary -- "$arq" | base64 -w0) ;;
        *) erro "algoritmo de resumo desconhecido: $alg" ;;
    esac
    [[ -n $esperado && $obtido == "$esperado" ]]
}

# baixar_conferido URL ALGORITMO ESPERADO DESTINO
#
# Baixa (só por https) para DESTINO e confere o resumo ANTES de qualquer
# coisa ser extraída. Não bateu: apaga e para — um arquivo trocado no
# caminho (espelho comprometido, proxy, download cortado) não chega a rodar.
# Se DESTINO já existe e confere, não baixa de novo (cache entre execuções).
baixar_conferido() {
    local url=$1 alg=$2 esperado=$3 destino=$4
    if [[ -f $destino ]] && resumo_confere "$alg" "$esperado" "$destino"; then
        ok "$(basename -- "$destino"): já baixado, $alg confere"
        return 0
    fi
    mkdir -p -- "$(dirname -- "$destino")"
    msg "Baixando $url"
    curl -fsSL --proto '=https' --tlsv1.2 --retry 3 --max-time 900 -o "$destino.parcial" -- "$url" \
        || { rm -f -- "$destino.parcial"; erro "o download falhou: $url"; }
    if ! resumo_confere "$alg" "$esperado" "$destino.parcial"; then
        rm -f -- "$destino.parcial"
        erro "o arquivo baixado de $url NÃO confere com o $alg fixado em webapp/versoes.conf. Nada foi instalado."
    fi
    mv -f -- "$destino.parcial" "$destino"
    ok "$(basename -- "$destino"): $alg confere com webapp/versoes.conf"
}

# ---- Node, pnpm e Chromium (como root, em pastas do root) ----------------------

# instalar_node BASE CACHE — BASE/node/v<versão> e o link BASE/node/atual.
instalar_node() {
    local base=$1 cache=$2 v=$NODE_VERSAO
    local dir=$base/node/v$v
    if [[ -x $dir/bin/node ]] && [[ $("$dir/bin/node" -v 2>/dev/null) == "v$v" ]]; then
        ok "Node v$v já instalado em $dir"
    else
        local arq=$cache/node-v$v-linux-x64.tar.xz
        baixar_conferido "https://nodejs.org/dist/v$v/node-v$v-linux-x64.tar.xz" sha256 "$NODE_SHA256" "$arq"
        rm -rf -- "$dir.novo"
        install -d -m 0755 "$dir.novo"
        tar -xJf "$arq" -C "$dir.novo" --strip-components=1 --no-same-owner --no-same-permissions
        chmod -R u=rwX,go=rX -- "$dir.novo"
        rm -rf -- "$dir"
        mv -T -- "$dir.novo" "$dir"
        ok "Node $("$dir/bin/node" -v) instalado em $dir"
    fi
    ln -sfn "v$v" "$base/node/atual"
}

# instalar_pnpm BASE CACHE — BASE/pnpm/<versão>/package/bin/pnpm.cjs (rodado
# pelo Node acima; nada de "npm i -g", nada no PATH do sistema).
instalar_pnpm() {
    local base=$1 cache=$2 v=$PNPM_VERSAO
    local dir=$base/pnpm/$v
    if [[ -f $dir/package/bin/pnpm.cjs && -L $dir/bin/pnpm && -f $dir/.conferido ]]; then
        ok "pnpm $v já instalado em $dir"
    else
        local arq=$cache/pnpm-$v.tgz
        baixar_conferido "https://registry.npmjs.org/pnpm/-/pnpm-$v.tgz" sha512 "$PNPM_SHA512" "$arq"
        rm -rf -- "$dir.novo"
        install -d -m 0755 "$dir.novo"
        tar -xzf "$arq" -C "$dir.novo" --no-same-owner --no-same-permissions
        chmod -R u=rwX,go=rX -- "$dir.novo"
        # "pnpm" no PATH só de quem constrói (os scripts do webapp/package.json
        # chamam "pnpm --filter ..."): um link para o pnpm.cjs, cujo #! usa o
        # node do PATH — o deste mesmo BASE.
        chmod 0755 "$dir.novo/package/bin/pnpm.cjs"
        install -d -m 0755 "$dir.novo/bin"
        ln -s ../package/bin/pnpm.cjs "$dir.novo/bin/pnpm"
        : >"$dir.novo/.conferido"
        rm -rf -- "$dir"
        mv -T -- "$dir.novo" "$dir"
        ok "pnpm $v instalado em $dir"
    fi
    ln -sfn "$v" "$base/pnpm/atual"
}

# instalar_chromium PW_BROWSERS CACHE
#
# O headless shell do Chrome for Testing, na arrumação que o playwright-core
# procura (PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell-<revisão>/...):
# a API acha o executável sozinha, e uma troca do playwright-core sem trocar
# o Chromium é pega pelo publicar.sh ANTES de a versão ir ao ar.
instalar_chromium() {
    local pw=$1 cache=$2
    local dir=$pw/chromium_headless_shell-$CHROMIUM_REVISAO
    local exe=$dir/chrome-headless-shell-linux64/chrome-headless-shell
    if [[ -x $exe && -f $dir/INSTALLATION_COMPLETE ]]; then
        ok "Chromium $CHROMIUM_VERSAO (revisão $CHROMIUM_REVISAO) já instalado em $dir"
    else
        local arq=$cache/chrome-headless-shell-linux64-$CHROMIUM_VERSAO.zip
        baixar_conferido "https://storage.googleapis.com/chrome-for-testing-public/$CHROMIUM_VERSAO/linux64/chrome-headless-shell-linux64.zip" \
            sha256 "$CHROMIUM_SHA256" "$arq"
        rm -rf -- "$dir.novo"
        install -d -m 0755 "$dir.novo"
        unzip -q "$arq" -d "$dir.novo"
        chmod -R u=rwX,go=rX -- "$dir.novo"
        # Marcas do playwright-core: instalação completa e dependências do
        # sistema já conferidas (a pasta é só leitura para o serviço; sem a
        # marca ele tentaria gravá-la a cada partida).
        : >"$dir.novo/INSTALLATION_COMPLETE"
        : >"$dir.novo/DEPENDENCIES_VALIDATED"
        rm -rf -- "$dir"
        mv -T -- "$dir.novo" "$dir"
        ok "Chromium $CHROMIUM_VERSAO instalado em $dir"
    fi
    local faltam
    faltam=$(ldd "$exe" 2>/dev/null | awk '/not found/ {print $1}' | sort -u | tr '\n' ' ')
    [[ -z $faltam ]] || erro "bibliotecas do sistema faltando para o Chromium: $faltam"
    ok "bibliotecas do Chromium presentes (ldd)"
}

# ---- Privilégios do banco ---------------------------------------------------------

# privilegios_sql "SELECT,INSERT" → "SELECT, INSERT"
#                 "SELECT(a,b)"   → "SELECT (`a`, `b`)"
# Só SELECT, INSERT, UPDATE e DELETE são aceitos: nem por engano a lista
# concede DDL, GRANT ou FILE ao usuário do Node.
privilegios_sql() {
    local resto=$1 saida="" tok cols casou
    while [[ -n $resto ]]; do
        [[ $resto =~ ^([A-Z]+)(\(([a-z0-9_,]+)\))?(,|$) ]] || erro "privilégios ilegíveis: $1"
        # Guardados ANTES do próximo =~, que sobrescreve o BASH_REMATCH.
        casou=${BASH_REMATCH[0]}
        tok=${BASH_REMATCH[1]}
        cols=${BASH_REMATCH[3]:-}
        case $tok in
            SELECT | INSERT | UPDATE | DELETE) ;;
            *) erro "privilégio não permitido para o usuário do Node: $tok" ;;
        esac
        if [[ -n $cols ]]; then
            tok="$tok (\`${cols//,/\`, \`}\`)"
        fi
        saida+=${saida:+, }$tok
        resto=${resto:${#casou}}
    done
    printf '%s' "$saida"
}

# webapp_sql_privilegios LISTA BANCO USUARIO — imprime o SQL que deixa o
# usuário com EXATAMENTE o que a lista diz: as visões de webapp-visoes.sql
# (ao lado da lista; pdf2-04), REVOKE ALL e um GRANT por linha. Uma tabela
# "sql-opcional" que não existe neste banco é pulada (aviso); uma "drizzle"
# que não existe é erro (o schema promete que ela existe); uma "visao" é
# criada logo acima, no mesmo SQL.
webapp_sql_privilegios() {
    local lista=$1 banco=$2 usuario=$3
    [[ -f $lista ]] || erro "lista de privilégios não encontrada: $lista"
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ && $usuario =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "banco/usuário inválidos"
    local visoes
    visoes=$(dirname -- "$lista")/webapp-visoes.sql
    [[ -f $visoes ]] || erro "visões do usuário do Node não encontradas: $visoes"
    local existentes
    existentes=$(mariadb -N -B -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$banco'")
    printf 'USE \x60%s\x60;\n' "$banco"
    cat -- "$visoes"
    printf '\n'
    printf "REVOKE ALL PRIVILEGES, GRANT OPTION FROM '%s'@'localhost';\n" "$usuario"
    local tabela privs origem _resto
    while read -r tabela privs origem _resto; do
        [[ -z $tabela || $tabela == \#* ]] && continue
        [[ $tabela =~ ^[a-z0-9_]+$ ]] || erro "nome de tabela inválido na lista: $tabela"
        [[ $origem == drizzle || $origem == sql-opcional || $origem == visao ]] || erro "origem inválida para $tabela: $origem"
        [[ $privs == - ]] && continue
        if [[ $origem != visao ]] && ! grep -qxF -- "$tabela" <<<"$existentes"; then
            if [[ $origem == sql-opcional ]]; then
                aviso "tabela $tabela não existe em $banco (módulo não instalado): sem privilégio nela"
                continue
            fi
            erro "a tabela $tabela (do schema Drizzle) não existe no banco $banco"
        fi
        # Fora do printf: um erro dentro de $( ) não pararia a função, e
        # sairia um "GRANT  ON ..." vazio.
        local sql_privs
        sql_privs=$(privilegios_sql "$privs") || erro "privilégios inválidos para $tabela: $privs"
        printf "GRANT %s ON \`%s\`.\`%s\` TO '%s'@'localhost';\n" "$sql_privs" "$banco" "$tabela" "$usuario"
    done <"$lista"
}

# ---- Pasta de uploads dos Documentos (dividida com o PHP) -------------------------

# webapp_grupo_documentos GRUPO USUARIO_PHP USUARIO_NODE
#
# O grupo que divide uploads/documentos entre o PHP-FPM e o Node (o
# permissoes.sh põe a pasta em 3770 com esse grupo): criado se faltar, com
# os DOIS usuários e mais ninguém. Deixa WEBAPP_GRUPO_PHP_MUDOU=1 quando o
# usuário do PHP acabou de entrar no grupo — os processos do FPM só ganham o
# grupo novo quando são criados de novo (reload), e quem chama decide.
webapp_grupo_documentos() {
    local grupo=$1 php=$2 node=$3 u
    # shellcheck disable=SC2034  # lida por quem chama (provisionar.sh, ensaio)
    WEBAPP_GRUPO_PHP_MUDOU=0
    [[ $grupo =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || erro "nome de grupo inválido: $grupo"
    if ! getent group "$grupo" >/dev/null; then
        groupadd --system "$grupo"
    fi
    for u in "$php" "$node"; do
        id "$u" >/dev/null 2>&1 || erro "usuário $u não existe"
        if ! id -nG "$u" | tr ' ' '\n' | grep -qxF "$grupo"; then
            usermod -aG "$grupo" "$u"
            # shellcheck disable=SC2034  # lida por quem chama
            [[ $u == "$php" ]] && WEBAPP_GRUPO_PHP_MUDOU=1
        fi
    done
    # Ninguém além dos dois: um terceiro membro (posto à mão) leria os
    # documentos enviados. Avisa e não remove (pode ser de propósito).
    local membros
    membros=$(getent group "$grupo" | cut -d: -f4 | tr ',' '\n' | grep -vxF -e "$php" -e "$node" | grep -v '^$' || true)
    [[ -z $membros ]] || aviso "o grupo $grupo tem membros além de $php e $node: $(tr '\n' ' ' <<<"$membros")— confira (eles leem os arquivos dos Documentos)."
    ok "grupo $grupo: $php (PHP-FPM) e $node (Node)"
}

# webapp_pastas_unidades RAIZ BANCO USUARIO_PHP
#
# Cria uploads/documentos/hospital_<id> de cada unidade (doc_hospitals não
# excluídas, mais a default_hospital_id dos settings, que é a da sessão do
# PHP; sem ela, 1), como o usuário do PHP e já em 3770. A pasta que o PHP
# cria sozinho no primeiro envio nasce 0755 (mkdir do save_upload, que não
# muda): o Node não gravaria nela até o próximo unificar-permissoes. Com a
# pasta criada aqui, isso não acontece. Banco sem as tabelas: avisa e sai.
webapp_pastas_unidades() {
    local raiz=$1 banco=$2 php=$3 ids id d
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "banco inválido"
    d=$raiz/uploads/documentos
    [[ -d $d && ! -L $d ]] || { aviso "$d não existe ainda: as pastas das unidades ficam para depois."; return 0; }
    if ! ids=$(mariadb -N -B "$banco" -e "
        SELECT id FROM doc_hospitals WHERE deleted_at IS NULL
        UNION SELECT COALESCE((SELECT CAST(setting_value AS UNSIGNED) FROM settings
                               WHERE setting_key = 'default_hospital_id' LIMIT 1), 1)" 2>/dev/null); then
        aviso "não consegui ler as unidades em $banco (banco vazio?): as pastas hospital_<id> ficam para depois."
        return 0
    fi
    for id in $ids; do
        [[ $id =~ ^[1-9][0-9]{0,9}$ ]] || continue
        if [[ ! -e $d/hospital_$id ]]; then
            setpriv --reuid="$php" --regid="$php" --init-groups -- mkdir -m 3770 -- "$d/hospital_$id"
        fi
    done
    ok "pastas das unidades em $d: $(find "$d" -mindepth 1 -maxdepth 1 -type d -name 'hospital_*' -printf '%f ' 2>/dev/null)"
}

# ---- Build e versões publicadas ---------------------------------------------------

# webapp_construir FONTE DESTINO
#
# FONTE: uma pasta webapp/ limpa (git archive do commit). DESTINO:
# versoes/<commit>, que não pode existir. Usa NODE_DIR, PNPM_CJS e PNPM_STORE.
#
# 1. pnpm install --frozen-lockfile: as versões e os resumos (sha512) de
#    TODO pacote vêm do pnpm-lock.yaml do commit; um pacote que não confere
#    derruba a instalação. Scripts de instalação só os do esbuild
#    (onlyBuiltDependencies no pnpm-workspace.yaml).
# 2. pnpm build: o web (Vite) e a API (esbuild, um dist/index.js).
# 3. pnpm deploy --prod: a API com SÓ as dependências de produção — o que vai
#    para a versão. Vite, TypeScript, Vitest e o resto do build ficam na pasta
#    de construção.
# A versão é montada ao lado (DESTINO.construindo) e só ganha o nome final
# inteira: uma construção que cai no meio não deixa versão pela metade.
webapp_construir() {
    local fonte=${1%/} destino=${2%/}
    local trab=$destino.construindo
    [[ ! -e $destino ]] || erro "$destino já existe"
    [[ -f $fonte/pnpm-lock.yaml && -f $fonte/apps/api/package.json ]] || erro "$fonte não parece a pasta webapp/"
    : "${NODE_DIR:?}" "${PNPM_CJS:?}" "${PNPM_STORE:?}"
    rm -rf -- "$trab"
    install -d -m 0755 "$trab"
    # Os passos encadeados com &&: dentro de "( ... ) || ...", o set -e do
    # bash não vale, e um install que falhasse seguiria para o build.
    (
        cd "$fonte" &&
            export PATH="$NODE_DIR/bin:${PNPM_CJS%/package/bin/pnpm.cjs}/bin:$PATH" CI=true npm_config_store_dir="$PNPM_STORE" &&
            # O Vite com o React e o PWA passa de 1 GB de pilha em pico; o
            # teto protege o resto da máquina sem estrangular o build.
            export NODE_OPTIONS=--max-old-space-size=2048 &&
            "$NODE_DIR/bin/node" "$PNPM_CJS" install --frozen-lockfile --reporter=append-only &&
            "$NODE_DIR/bin/node" "$PNPM_CJS" build &&
            "$NODE_DIR/bin/node" "$PNPM_CJS" --filter @unificar/api deploy --legacy --prod "$trab/api" --reporter=append-only
    ) || { rm -rf -- "$trab"; erro "o build do app novo falhou (acima): nada foi publicado."; }
    cp -a -- "$fonte/apps/web/dist" "$trab/web"
    # Os mapas de código ficam na pasta de construção, fora do que é servido
    # (o build os gera "hidden"; servidos, levariam o código-fonte com os
    # comentários — pdf-08). A API e o Nginx também os negam.
    find "$trab/web" -type f -name '*.map' -delete
    [[ -f $trab/api/dist/index.js && -f $trab/web/index.html ]] || { rm -rf -- "$trab"; erro "o build não gerou api/dist/index.js e web/index.html"; }
    chmod -R u+rwX,go+rX,go-w -- "$trab"
    mv -T -- "$trab" "$destino"
}

# webapp_revisao_chromium VERSAO_DIR — a revisão do headless shell que o
# playwright-core DESTA versão vai procurar.
webapp_revisao_chromium() {
    local bj=$1/api/node_modules/playwright-core/browsers.json
    [[ -f $bj ]] || erro "não achei $bj"
    "$NODE_DIR/bin/node" -e '
        const b = require(process.argv[1]).browsers.find((x) => x.name === "chromium-headless-shell");
        if (!b) process.exit(1);
        process.stdout.write(b.revision);' "$bj"
}

# webapp_conferir_chromium VERSAO_DIR PW_BROWSERS — a versão nova acha o
# Chromium instalado? (senão o PDF quebraria só depois de ir ao ar)
webapp_conferir_chromium() {
    local versao=$1 pw=$2 rev
    rev=$(webapp_revisao_chromium "$versao") || erro "não consegui ler a revisão do Chromium da versão nova"
    local exe=$pw/chromium_headless_shell-$rev/chrome-headless-shell-linux64/chrome-headless-shell
    [[ -x $exe ]] || erro "a versão nova pede o Chromium da revisão $rev, que não está instalado ($exe). Atualize deploy/vps/webapp/versoes.conf e rode 'sudo provisionar.sh --somente webapp' antes de publicar."
    ok "Chromium da revisão $rev presente"
}

# webapp_esperar_saude URL SEGUNDOS — espera o /healthz responder ok:true.
webapp_esperar_saude() {
    local url=$1 limite=${2:-30} i corpo
    for ((i = 0; i < limite * 2; i++)); do
        corpo=$(curl -fsS --noproxy '*' --max-time 3 "$url" 2>/dev/null || true)
        if [[ $corpo == *'"ok":true'* ]]; then
            return 0
        fi
        sleep 0.5
    done
    printf '    última resposta: %s\n' "${corpo:-nenhuma}" >&2
    return 1
}

# webapp_conferir_pdf URL [TENTATIVAS] — o gerador de PDF da versão no ar abre
# o Chromium e gera uma página (/app/api/healthz/pdf, só no loopback). Até
# 40 s por tentativa: o primeiro PDF carrega o playwright-core e abre o
# navegador. A conferência tem vaga própria, fora da fila dos documentos
# (pdf2-05); "pdf_ocupado" (outra conferência ao mesmo tempo) é tentar de
# novo, não gerador quebrado — só pdf_indisponivel, pdf_demorou ou nenhuma
# resposta reprovam (antes, com as vagas tomadas por documentos, o
# publicar.sh voltava o link de uma versão saudável).
webapp_conferir_pdf() {
    local url=$1 tentativas=${2:-6} corpo i
    for ((i = 1; i <= tentativas; i++)); do
        corpo=$(curl -sS --noproxy '*' --max-time 40 "$url" 2>&1 || true)
        if [[ $corpo == *'"ok":true'* ]]; then
            return 0
        fi
        [[ $corpo == *'"pdf_ocupado"'* && $i -lt $tentativas ]] || break
        sleep 5
    done
    printf '    gerador de PDF: %s\n' "${corpo:-sem resposta}" >&2
    return 1
}

# webapp_conferir_documentos URL — a versão no ar grava na pasta dos arquivos
# dos Documentos (/app/api/healthz/documentos, só no loopback: cria e apaga um
# temporário em uploads/documentos e em cada hospital_<id>). Uma versão
# anterior aos Documentos responde 404: não se aplica, passa. {"ok":false}
# (sem_pasta ou sem_gravacao, com a pasta) reprova: grupo, setgid ou
# ReadWritePaths errados só apareceriam no primeiro envio de alguém.
webapp_conferir_documentos() {
    local url=$1 corpo cod
    corpo=$(curl -sS --noproxy '*' --max-time 15 -w '\n%{http_code}' "$url" 2>&1 || true)
    cod=${corpo##*$'\n'}
    corpo=${corpo%$'\n'*}
    if [[ $cod == 200 && $corpo == *'"ok":true'* ]]; then
        return 0
    fi
    if [[ $cod == 404 && $corpo != *'"ok"'* ]]; then
        aviso "esta versão não tem a conferência da pasta dos Documentos (anterior ao porte): não se aplica."
        return 0
    fi
    printf '    pasta dos Documentos: HTTP %s %s\n' "$cod" "${corpo:-sem resposta}" >&2
    return 1
}

# webapp_limpar_versoes VERSOES_DIR ATUAL MANTER — apaga as versões antigas,
# mantendo a publicada e as MANTER mais recentes (para voltar atrás rápido).
webapp_limpar_versoes() {
    local dir=$1 atual=$2 manter=${3:-3} v n=0
    while IFS= read -r v; do
        [[ -n $v ]] || continue
        [[ $(readlink -f -- "$v") == "$(readlink -f -- "$atual")" ]] && continue
        n=$((n + 1))
        if [[ $n -gt $manter ]]; then
            rm -rf -- "$v"
        fi
    done < <(find "$dir" -mindepth 1 -maxdepth 1 -type d -not -name '*.construindo' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-)
}

# ---- webapp.env -------------------------------------------------------------------

# valor_env ARQUIVO CHAVE — o valor da chave num arquivo no formato do
# systemd (a última linha vale; aspas simples ou duplas em volta, tiradas).
valor_env() {
    local v
    v=$(sed -n "s/^$2=//p" "$1" 2>/dev/null | tail -1)
    if [[ $v == \"*\" && ${#v} -ge 2 ]]; then
        v=${v:1:${#v}-2}
    elif [[ $v == \'*\' && ${#v} -ge 2 ]]; then
        v=${v:1:${#v}-2}
    fi
    printf '%s' "$v"
}

# webapp_conferir_app_key CONFIG_PHP WEBAPP_ENV PHP_BIN
#
# O APP_KEY do webapp.env cifra as senhas como a app.key do config.php?
# Compara o sha256 das duas, sem mostrar nenhuma (nem no terminal, nem num
# argumento de processo). Com outra chave, as senhas cifradas no banco
# (mail.pass, a caixa IMAP, a IA) viram lixo e a fila fica retida calada.
# Devolve:
#   0 = equivalentes (a mesma chave; ou app.key AUSENTE do config.php e
#       APP_KEY=sem-chave, a chave de exemplo que o PHP usa nesse caso);
#   1 = diferentes;
#   2 = APP_KEY vazio, com a app.key preenchida (copiar o valor);
#   3 = config.php ilegível;
#   4 = app.key PRESENTE e vazia (ou null) no config.php: o PHP cifra com a
#       chave vazia, que NENHUM APP_KEY reproduz — o vazio do Node é
#       "ausente" (achado fid1-04). Gerar uma chave nos dois e recadastrar
#       as senhas;
#   5 = APP_KEY vazio e app.key ausente do config.php: equivalem na cifra,
#       mas a fila-email recusa APP_KEY vazio em produção (fid1-04): gravar
#       APP_KEY=sem-chave (ou, melhor, gerar uma chave nos dois).
webapp_conferir_app_key() {
    local cfg=$1 env=$2 php=$3 do_php do_node app_key
    [[ -r $cfg && -x $php ]] || return 3
    # O Config::get do PHP só cai no padrão ('sem-chave') quando a chave NÃO
    # existe (array_key_exists); presente e vazia ou null é a chave vazia.
    # shellcheck disable=SC2016  # código PHP, não do shell
    do_php=$("$php" -r '$c = @include $argv[1];
        if (!is_array($c)) { echo "ilegivel"; exit; }
        $a = $c["app"] ?? null;
        if (!is_array($a) || !array_key_exists("key", $a)) { echo "ausente"; exit; }
        $k = $a["key"];
        echo ($k === null || (string)$k === "") ? "vazia" : hash("sha256", (string)$k);' "$cfg" 2>/dev/null) || return 3
    case $do_php in
        ilegivel | "") return 3 ;;
        vazia) return 4 ;;
    esac
    app_key=$(valor_env "$env" APP_KEY)
    if [[ -z $app_key ]]; then
        [[ $do_php == ausente ]] && return 5
        return 2
    fi
    if [[ $do_php == ausente ]]; then
        [[ $app_key == sem-chave ]]
        return
    fi
    do_node=$(printf '%s' "$app_key" | sha256sum | cut -d' ' -f1)
    [[ $do_php == "$do_node" ]]
}

# ---- Tarefas agendadas (unificar-tarefa@<nome>) -----------------------------------

# webapp_smtp_rede WEBAPP_ENV BANCO [REDES_FIXAS]
#
# As linhas do complemento da fila-email (smtp.conf): IPAddressAllow= com os
# endereços do SMTP que a fila vai usar. A ordem é a do
# nucleo/email/config.ts: o mail.host de settings (a tela), ou o MAIL_HOST
# do webapp.env quando settings não tem a chave ou com MAIL_LOCK=1.
# REDES_FIXAS (o TAREFAS_SMTP_REDE do unificar.env): endereços/redes
# separados por espaço, no lugar da resolução — para provedores que publicam
# as faixas —, ou "qualquer" (a fila sai para qualquer endereço; último
# recurso). O nome do servidor vai no comentário (não é dado pessoal).
webapp_smtp_rede() {
    local env=$1 banco=$2 fixas=${3:-} host="" origem="" bruto ips
    if [[ -n $fixas ]]; then
        if [[ $fixas == qualquer ]]; then
            printf '# TAREFAS_SMTP_REDE=qualquer no unificar.env: a fila-email sai para\n# qualquer endereço (último recurso; prefira as redes do provedor).\nIPAddressDeny=\n'
            return 0
        fi
        local r
        for r in $fixas; do
            [[ $r =~ ^[0-9A-Fa-f.:]+(/[0-9]{1,3})?$ ]] || erro "TAREFAS_SMTP_REDE: '$r' não é um endereço nem uma rede (CIDR)"
        done
        printf '# TAREFAS_SMTP_REDE do unificar.env (redes fixadas pela TI).\nIPAddressAllow=%s\n' "$fixas"
        return 0
    fi
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "banco inválido"
    if [[ $(valor_env "$env" MAIL_LOCK) != 1 ]]; then
        bruto=$(mariadb -N -B "$banco" -e "SELECT setting_value FROM settings WHERE setting_key = 'mail.host' AND setting_value IS NOT NULL" 2>/dev/null || true)
        if [[ -n $bruto ]]; then
            host=$bruto
            origem="mail.host de settings (a tela de e-mail)"
        fi
    fi
    if [[ -z $origem ]]; then
        host=$(valor_env "$env" MAIL_HOST)
        origem="MAIL_HOST do webapp.env"
    fi
    host=$(tr -d '[:space:]' <<<"$host")
    if [[ -z $host ]]; then
        printf '# Nenhum servidor SMTP configurado (nem na tela, nem no MAIL_HOST): nada\n# liberado além da máquina; a fila fica retida até a configuração.\n'
        return 0
    fi
    [[ $host =~ ^[A-Za-z0-9._:-]{1,253}$ ]] || erro "servidor SMTP com caracteres inesperados ($origem)"
    if [[ $host =~ ^[0-9.]+$ || $host == *:* ]]; then
        ips=$host
    else
        ips=$(getent ahosts "$host" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
    fi
    if [[ -z $ips ]]; then
        printf '# %s (%s) não resolveu no provisionamento: nada liberado;\n# a fila fica retida. Confira o nome e rode o provisionar.sh de novo.\n' "$host" "$origem"
        return 0
    fi
    printf '# %s, de %s, resolvido no provisionamento.\nIPAddressAllow=%s\n' "$host" "$origem" "$ips"
}

# webapp_limpeza_escrita WEBAPP_ENV — a ReadWritePaths da tarefa limpeza: as
# pastas de LIMPEZA_LOGS_DIRS e o <BACKUP_DIR>/tmp, quando o webapp.env os
# tem (vazios até o modo sem PHP: as pastas são do PHP). O "-" faz o systemd
# seguir sem a pasta (a limpeza pula o alvo).
webapp_limpeza_escrita() {
    local env=$1 bk p saida=""
    local -a dirs=()
    IFS=: read -ra dirs <<<"$(valor_env "$env" LIMPEZA_LOGS_DIRS)"
    bk=$(valor_env "$env" BACKUP_DIR)
    for p in "${dirs[@]}"; do
        [[ -n $p ]] || continue
        [[ $p =~ ^/[A-Za-z0-9._/-]+$ && $p != / ]] || erro "LIMPEZA_LOGS_DIRS: caminho inválido '$p'"
        saida+=" -$p"
    done
    if [[ -n $bk ]]; then
        [[ $bk =~ ^/[A-Za-z0-9._/-]+$ && $bk != / ]] || erro "BACKUP_DIR: caminho inválido '$bk'"
        saida+=" -${bk%/}/tmp"
    fi
    if [[ -z $saida ]]; then
        printf '# LIMPEZA_LOGS_DIRS e BACKUP_DIR vazios no webapp.env: a limpeza só apaga\n# linhas do banco (os alvos de arquivo ficam com o cron.php até a virada).\n'
    else
        printf 'ReadWritePaths=%s\n' "${saida# }"
    fi
}

# webapp_manutencao_escrita WEBAPP_ENV — a ReadWritePaths da API para a raiz
# privada da Manutenção, <STORAGE_DIR>/uploads/manutencao (fotos de OS, de
# limpeza e de inspeção, certificados de calibração; webapp/docs/
# porte-manutencao.md DM4 e DM105): só essa pasta, nunca a storage/ inteira.
# O "-" deixa a unit subir sem a pasta (o permissoes.sh a cria com o app
# ligado; sem ela, o envio com arquivo é recusado e o registro é gravado sem
# o arquivo, como o uploadFile do PHP que devolve nulo). Sem STORAGE_DIR no
# webapp.env, nenhuma pasta: o Node não tem raiz privada e recusa o arquivo.
webapp_manutencao_escrita() {
    local env=$1 st
    st=$(valor_env "$env" STORAGE_DIR)
    if [[ -z $st ]]; then
        printf '# STORAGE_DIR vazio no webapp.env: sem raiz privada, o Node recusa as fotos e
# os certificados da Manutenção (o registro é gravado sem o arquivo).
'
        return 0
    fi
    [[ $st =~ ^/[A-Za-z0-9._/-]+$ && $st != / && $st != *..* ]] || erro "STORAGE_DIR: caminho inválido '$st'"
    printf 'ReadWritePaths=-%s/uploads/manutencao\n' "${st%/}"
}

# webapp_renderizar_tarefas MODELOS DESTINO CHAVE=valor...
#
# Grava em DESTINO (a /etc/systemd/system, ou a pasta do ensaio) a unit
# modelo unificar-tarefa@.service, o aviso de falha, um timer por tarefa
# (os unificar-tarefa@<nome>.timer de MODELOS, a pasta deploy/vps/systemd) e
# os complementos de cada tarefa (unificar-tarefa@<nome>.service.d/*.conf).
# As chaves: USUARIO_WEBAPP WEBAPP_ENV WEBAPP_ATUAL NODE_BIN SMTP_REDE
# LIMPEZA_ESCRITA TAREFA_FALHOU_BIN. Deixa WEBAPP_TAREFAS_MUDOU=1 quando algum
# arquivo mudou (quem chama recarrega o systemd).
webapp_renderizar_tarefas() {
    local modelos=${1%/} destino=${2%/} f rel
    shift 2
    # shellcheck disable=SC2034  # lida por quem chama (provisionar.sh, ensaio)
    WEBAPP_TAREFAS_MUDOU=0
    for f in "$modelos"/unificar-tarefa@.service "$modelos"/unificar-tarefa-falhou@.service \
             "$modelos"/unificar-tarefa@*.timer "$modelos"/unificar-tarefa@*.service.d/*.conf; do
        [[ -f $f ]] || continue
        rel=${f#"$modelos"/}
        # shellcheck disable=SC2034
        if renderizar "$f" "$destino/$rel" "$@"; then WEBAPP_TAREFAS_MUDOU=1; fi
        chmod 0644 "$destino/$rel"
    done
}

# webapp_tarefas_do_codigo VERSAO_DIR USUARIO — os nomes que o
# "dist/tarefas.js --listar" da versão publicada declara, um por linha.
# Roda como o usuário do Node, sem privilégio e com o ambiente limpo: o
# código da versão é do deploy, e o root não executa código de outro dono.
webapp_tarefas_do_codigo() {
    local versao=$1 usuario=$2 json
    [[ -f $versao/api/dist/tarefas.js ]] || return 1
    json=$(cd / && setpriv --reuid="$usuario" --regid="$usuario" --init-groups --no-new-privs -- \
        env -i PATH=/usr/bin:/bin HOME=/nonexistent "${NODE_DIR:?}/bin/node" "$versao/api/dist/tarefas.js" --listar 2>/dev/null) || return 1
    grep -o '"nome":"[a-z][a-z0-9-]*"' <<<"$json" | cut -d'"' -f4
}
