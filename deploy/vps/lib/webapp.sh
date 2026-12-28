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

# webapp_sql_privilegios LISTA BANCO USUARIO [TRAVA_EMAIL] — imprime o SQL
# que deixa o usuário com EXATAMENTE o que a lista diz: as visões de
# webapp-visoes.sql (ao lado da lista; pdf2-04), REVOKE ALL e um GRANT por
# linha. Uma tabela "sql-opcional" que não existe neste banco é pulada
# (aviso); uma "drizzle" que não existe é erro (o schema promete que ela
# existe); uma "visao" é criada logo acima, no mesmo SQL.
#
# TRAVA_EMAIL (o MAIL_LOCK do webapp.env; padrão 1): com 1, as linhas das
# visões marcadas "só com MAIL_LOCK=0" saem — a visão de configurações fica
# sem as chaves do servidor SMTP (porte-administracao.md §3.7, DA5) e um
# Node invadido não redireciona os e-mails. Com 0, a tela de e-mail grava o
# servidor pela visão, como o PHP sem o mail.lock.
#
# DO_D (etapa 11, webapp/docs/virada.md V6): as linhas de origem
# "migracao-do-d" dão privilégio em tabela ou coluna que só existe depois das
# migrações do D (sql/migrations/node/). Com "auto" (o padrão), cada uma entra
# se a tabela e TODAS as colunas citadas já existem no banco, e é pulada com
# aviso se não (a instalação de T-7 vem antes das migrações do D; e depois do
# D um provisionar comum continua dando esses GRANT, em vez de perdê-los no
# REVOKE ALL). Com "exigir" (o passo pós-migração do runbook:
# provisionar.sh --somente privilegios), faltar tabela ou coluna é erro: a
# migração do D que a cria não foi aplicada.
webapp_visoes_sql() {
    local visoes=$1 trava=${2:-1}
    [[ $trava == 0 || $trava == 1 ]] || erro "MAIL_LOCK precisa ser 0 ou 1 (está '$trava')"
    if [[ $trava == 1 ]]; then
        grep -vF -- '-- só com MAIL_LOCK=0' "$visoes"
    else
        cat -- "$visoes"
    fi
}

webapp_sql_privilegios() {
    local lista=$1 banco=$2 usuario=$3 trava=${4:-1} do_d=${5:-auto}
    [[ -f $lista ]] || erro "lista de privilégios não encontrada: $lista"
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ && $usuario =~ ^[A-Za-z0-9_]{1,32}$ ]] || erro "banco/usuário inválidos"
    [[ $do_d == auto || $do_d == exigir ]] || erro "modo das migrações do D inválido: $do_d (auto ou exigir)"
    local visoes
    visoes=$(dirname -- "$lista")/webapp-visoes.sql
    [[ -f $visoes ]] || erro "visões do usuário do Node não encontradas: $visoes"
    local existentes colunas
    existentes=$(mariadb -N -B -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$banco'")
    colunas=$(mariadb -N -B -e "SELECT CONCAT(table_name, '.', column_name) FROM information_schema.columns WHERE table_schema='$banco'")
    printf 'USE \x60%s\x60;\n' "$banco"
    webapp_visoes_sql "$visoes" "$trava"
    printf '\n'
    printf "REVOKE ALL PRIVILEGES, GRANT OPTION FROM '%s'@'localhost';\n" "$usuario"
    local tabela privs origem _resto
    while read -r tabela privs origem _resto; do
        [[ -z $tabela || $tabela == \#* ]] && continue
        [[ $tabela =~ ^[a-z0-9_]+$ ]] || erro "nome de tabela inválido na lista: $tabela"
        [[ $origem == drizzle || $origem == sql-opcional || $origem == visao || $origem == migracao-do-d ]] || erro "origem inválida para $tabela: $origem"
        [[ $privs == - ]] && continue
        if [[ $origem == migracao-do-d ]]; then
            # Tabela ou colunas que só nascem nas migrações do D (V6).
            local falta="" col
            grep -qxF -- "$tabela" <<<"$existentes" || falta="a tabela $tabela"
            if [[ -z $falta ]]; then
                for col in $(grep -oE '\([a-z0-9_,]+\)' <<<"$privs" | tr -d '()' | tr ',' '\n' | sort -u); do
                    grep -qxF -- "$tabela.$col" <<<"$colunas" || falta+="${falta:+, }a coluna $tabela.$col"
                done
            fi
            if [[ -n $falta ]]; then
                [[ $do_d == exigir ]] && erro "falta $falta em $banco: a migração do D que a cria não foi aplicada (sudo unificar-migrar --status)"
                aviso "falta $falta em $banco (antes das migrações do D): o GRANT dela fica para o passo pós-migração (provisionar.sh --somente privilegios)"
                continue
            fi
        elif [[ $origem != visao ]] && ! grep -qxF -- "$tabela" <<<"$existentes"; then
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

# webapp_construir FONTE DESTINO [MIGRACOES]
#
# FONTE: uma pasta webapp/ limpa (git archive do commit). DESTINO:
# versoes/<commit>, que não pode existir. Usa NODE_DIR, PNPM_CJS e PNPM_STORE.
# MIGRACOES: a pasta sql/migrations DO MESMO COMMIT, copiada para
# DESTINO/sql/migrations (o MIGRACOES_DIR do webapp.env: a tela de
# Atualizações de banco, o checkup e o unificar-migrar leem as migrações da
# versão publicada, e não do código do PHP, que sai depois da virada).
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
    local fonte=${1%/} destino=${2%/} migracoes=${3:-}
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
    if [[ -n $migracoes ]]; then
        [[ -d $migracoes ]] || { rm -rf -- "$trab"; erro "pasta de migrações não encontrada: $migracoes"; }
        install -d -m 0755 "$trab/sql"
        cp -a -- "${migracoes%/}" "$trab/sql/migrations"
    fi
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

# webapp_smtp_loopback WEBAPP_ENV BANCO — sai com 0 quando o servidor SMTP
# que o Node vai usar (a mesma escolha de webapp_smtp_rede) é a própria
# máquina: localhost, 127.0.0.0/8 ou ::1. O Node nunca conecta em loopback
# (porte-administracao.md XA17: a trava contra o SMTP apontado para dentro),
# então um Postfix local que serve ao PHP não serve à fila do app novo.
webapp_smtp_loopback() {
    local linha ip
    linha=$(webapp_smtp_rede "$1" "$2" "" | grep '^IPAddressAllow=' || true)
    for ip in ${linha#IPAddressAllow=}; do
        [[ $ip =~ ^127\. || $ip =~ ^(::1|::ffff:127\..*)$ ]] && return 0
    done
    return 1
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

# webapp_conferir_limpeza WEBAPP_ENV USUARIO — os alvos de arquivo da
# limpeza (LIMPEZA_LOGS_DIRS e <BACKUP_DIR>/tmp do webapp.env) que o usuário
# do Node NÃO consegue gravar (ou que não existem): uma linha por problema,
# nada se estiver tudo certo ou vazio. Vazios são o padrão nos dois modos
# (webapp/docs/virada.md DV16): storage/logs e o BACKUPS_DIR seguem do
# usuário do PHP, congelados sem o PHP, até a limpeza de D+1. Preenchido com
# uma pasta do PHP, a limpeza falharia todo dia — o provisionar avisa.
webapp_conferir_limpeza() {
    local env=$1 usuario=$2 p bk
    local -a dirs=()
    IFS=: read -ra dirs <<<"$(valor_env "$env" LIMPEZA_LOGS_DIRS)"
    bk=$(valor_env "$env" BACKUP_DIR)
    [[ -n $bk ]] && dirs+=("${bk%/}/tmp")
    for p in "${dirs[@]}"; do
        [[ -n $p ]] || continue
        if [[ ! -d $p ]]; then
            printf 'limpeza: %s não existe (LIMPEZA_LOGS_DIRS ou BACKUP_DIR do webapp.env): a limpeza dos arquivos falharia\n' "$p"
        elif ! setpriv --reuid="$usuario" --regid="$usuario" --init-groups -- test -w "$p" -a -x "$p" 2>/dev/null; then
            printf 'limpeza: %s não é gravável pelo %s (é de %s): a limpeza dos arquivos falharia todo dia — esvazie LIMPEZA_LOGS_DIRS/BACKUP_DIR no webapp.env (o padrão; virada.md DV16)\n' \
                "$p" "$usuario" "$(stat -c %U "$p")"
        fi
    done
}

# webapp_chat_escrita WEBAPP_ENV — a ReadWritePaths da tarefa chat-retencao:
# SÓ a pasta dos anexos do chat, <UPLOADS_DIR>/chat/attachments (a rotina
# apaga os anexos das mensagens vencidas e das excluídas; webapp/docs/
# porte-chat.md §14). O "-" faz o systemd subir sem a pasta (nenhum anexo
# gravado ainda). Sem UPLOADS_DIR no webapp.env, nenhuma pasta: a rotina sai
# com erro (SEM_PASTA) antes de apagar qualquer linha.
webapp_chat_escrita() {
    local env=$1 up
    up=$(valor_env "$env" UPLOADS_DIR)
    if [[ -z $up ]]; then
        printf '# UPLOADS_DIR vazio no webapp.env: nenhuma pasta liberada; a rotina sai com\n# erro (SEM_PASTA) sem apagar nada até o UPLOADS_DIR ser definido.\n'
        return 0
    fi
    [[ $up =~ ^/[A-Za-z0-9._/-]+$ && $up != / && $up != *..* ]] || erro "UPLOADS_DIR: caminho inválido '$up'"
    printf 'ReadWritePaths=-%s/chat/attachments\n' "${up%/}"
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

# webapp_api_escrita WEBAPP_ENV MODO UPLOADS — as linhas ReadWritePaths da
# unit da API (o marcador WEBAPP_ESCRITA de systemd/unificar-webapp.service),
# conforme o modo (webapp/docs/virada.md V14):
#  - php (até o dia D, e de novo no R2 até a manhã de D+1): o Node grava só
#    onde divide com o PHP ou onde é dono — uploads/layouts e
#    uploads/documentos (UPLOADS), a raiz privada da Manutenção
#    (webapp_manutencao_escrita) e as duas raízes do RH (webapp_rh_escrita
#    "api");
#  - sem-php (o Node é o dono dos dados; plano §8.3): uploads/ inteira
#    (UPLOADS) e <STORAGE_DIR>/uploads — nunca a storage/ inteira: logs/,
#    cache/, backups/ e as sessões do PHP ficam do usuário do PHP, congelados,
#    até a limpeza de D+1. O "-" deixa a unit subir sem a pasta.
webapp_api_escrita() {
    local env=$1 modo=$2 up=${3%/} st
    [[ $up =~ ^/[A-Za-z0-9._/-]+$ && $up != / && $up != *..* ]] || erro "pasta de uploads inválida '$up'"
    case $modo in
        php)
            printf 'ReadWritePaths=%s/layouts %s/documentos\n' "$up" "$up"
            webapp_manutencao_escrita "$env"
            webapp_rh_escrita "$env" api
            ;;
        sem-php)
            st=$(valor_env "$env" STORAGE_DIR)
            if [[ -z $st ]]; then
                printf 'ReadWritePaths=%s\n' "$up"
                printf '# STORAGE_DIR vazio no webapp.env: sem a raiz privada (storage/uploads), o Node\n# recusa os arquivos privados da Manutenção e do RH.\n'
                return 0
            fi
            [[ $st =~ ^/[A-Za-z0-9._/-]+$ && $st != / && $st != *..* ]] || erro "STORAGE_DIR: caminho inválido '$st'"
            printf 'ReadWritePaths=%s -%s/uploads\n' "$up" "${st%/}"
            ;;
        *) erro "webapp_api_escrita: modo inválido '$modo'" ;;
    esac
}

# webapp_api_cpu MODO — a linha de CPU da unit da API (marcador WEBAPP_CPU):
# com o PHP, CPUWeight=50 (gerar PDF é CPU pura; o PHP, que atende o hospital
# inteiro, tem prioridade); sem o PHP o Node É o portal: o peso padrão do
# systemd (100), sem linha.
webapp_api_cpu() {
    case $1 in
        php) printf 'CPUWeight=50\n' ;;
        sem-php) printf '# CPUWeight: o padrão do systemd (100) — sem o PHP-FPM, o Node atende o portal inteiro.\n' ;;
        *) erro "webapp_api_cpu: modo inválido '$1'" ;;
    esac
}

# RH: as três pastas em que a limpeza de órfãos procura (documents,
# certificates e resumes; RH.PASTAS_DE_ORFAOS no código), nas DUAS raízes: a
# privada <STORAGE_DIR>/uploads/rh (o Upload::privateDir do PHP, com as seis
# subpastas de RH_PRIVADAS do permissoes.sh) e a pública legada
# <UPLOADS_DIR>/rh. webapp/docs/porte-rh.md §16.
RH_SUBPASTAS_ORFAOS=(documents certificates resumes)

# webapp_rh_escrita WEBAPP_ENV [api|rotina] — a ReadWritePaths do RH, do
# STORAGE_DIR e do UPLOADS_DIR do webapp.env:
#  - api (a unit do Node): as duas raízes do RH, <STORAGE_DIR>/uploads/rh e
#    <UPLOADS_DIR>/rh — a API grava a foto do funcionário na pública e os
#    documentos, atestados, certificados de treinamento e anexos de
#    advertência na privada, e apaga nas duas (o arquivo antigo pode estar na
#    pública legada);
#  - rotina (o complemento da tarefa rh-rotina): as três pastas da limpeza
#    de órfãos, nas duas raízes, e — desde a revisão 1 da parte (c)
#    (seg1-04) — a complaints/ da raiz privada, onde o passo canal muda o
#    anexo da denúncia da área de espera (complaints/.espera) para a pasta
#    final na hora seguinte; nunca as públicas.
# O "-" deixa a unit subir sem a pasta. ATÉ o modo "sem PHP" do
# permissoes.sh (etapa 11, plano §8.3) as pastas são do usuário do PHP e o
# Node não grava nelas de qualquer jeito (nada de grupo dividido, plano
# §4.5): o envio com arquivo é recusado e a rotina sai com erro, sem apagar.
# Sem STORAGE_DIR, só a pública; sem os dois, nenhuma.
webapp_rh_escrita() {
    local env=$1 modo=${2:-api} st up raiz saida="" sub
    st=$(valor_env "$env" STORAGE_DIR)
    up=$(valor_env "$env" UPLOADS_DIR)
    local -a raizes=()
    if [[ -n $st ]]; then
        [[ $st =~ ^/[A-Za-z0-9._/-]+$ && $st != / && $st != *..* ]] || erro "STORAGE_DIR: caminho inválido '$st'"
        raizes+=("${st%/}/uploads/rh")
    fi
    if [[ -n $up ]]; then
        [[ $up =~ ^/[A-Za-z0-9._/-]+$ && $up != / && $up != *..* ]] || erro "UPLOADS_DIR: caminho inválido '$up'"
        raizes+=("${up%/}/rh")
    fi
    case $modo in
        api)
            for raiz in "${raizes[@]}"; do saida+=" -$raiz"; done
            ;;
        rotina)
            for raiz in "${raizes[@]}"; do
                for sub in "${RH_SUBPASTAS_ORFAOS[@]}"; do saida+=" -$raiz/$sub"; done
            done
            # o anexo da denúncia só existe na raiz privada (a pública não tem complaints/)
            [[ -n $st ]] && saida+=" -${st%/}/uploads/rh/complaints"
            ;;
        *) erro "webapp_rh_escrita: modo inválido '$modo'" ;;
    esac
    if [[ -z $saida ]]; then
        printf '# STORAGE_DIR e UPLOADS_DIR vazios no webapp.env: o Node não tem pasta do RH\n# (envios com arquivo recusados; a limpeza de órfãos não acha pasta nenhuma).\n'
    else
        printf 'ReadWritePaths=%s\n' "${saida# }"
    fi
}

# webapp_renderizar_tarefas MODELOS DESTINO CHAVE=valor...
#
# Grava em DESTINO (a /etc/systemd/system, ou a pasta do ensaio) a unit
# modelo unificar-tarefa@.service, o aviso de falha, um timer por tarefa
# (os unificar-tarefa@<nome>.timer de MODELOS, a pasta deploy/vps/systemd) e
# os complementos de cada tarefa (unificar-tarefa@<nome>.service.d/*.conf).
# As chaves: USUARIO_WEBAPP WEBAPP_ENV WEBAPP_ATUAL NODE_BIN SMTP_REDE
# LIMPEZA_ESCRITA CHAT_ESCRITA RH_ESCRITA TAREFA_FALHOU_BIN. Deixa WEBAPP_TAREFAS_MUDOU=1 quando algum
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

# ---- Comandos do operador (unificar-migrar, unificar-contas) ------------------------

# webapp_comando_operador COMANDO ENV_OPERADOR -- ARGUMENTOS...
#
# Roda dist/COMANDO.js da versão publicada (WEBAPP_ATUAL) para o operador, no
# servidor (porte-administracao.md §3.4): "migracoes" (atualizações de banco,
# com a conta de DDL de /etc/unificar/migracoes.env) ou "contas" (contas de
# administrador, com a conta de /etc/unificar/contas.env). Lê, como root, só
# as chaves de que o comando precisa — do webapp.env (banco, Redis, pasta das
# migrações, nome) e do arquivo do operador (a conta própria do MariaDB) — e
# roda o Node como USUARIO_CLI, sem privilégio, sem capability, com o
# ambiente limpo: o código da versão é do deploy, e o root não executa código
# de outro dono (como o webapp_tarefas_do_codigo). A senha digitada (contas)
# vai pelo terminal, nunca por argumento.
# Usa NODE_DIR, WEBAPP_ATUAL, WEBAPP_ENV e USUARIO_CLI.
webapp_comando_operador() {
    local comando=$1 envop=$2 chave v
    shift 2
    [[ ${1:-} == -- ]] && shift
    : "${NODE_DIR:?}" "${WEBAPP_ATUAL:?}" "${WEBAPP_ENV:?}" "${USUARIO_CLI:?}"
    # schema-confere e arquivos-conferir: os da virada (etapa 11,
    # webapp/docs/virada.md V9 e V12), só leitura, com a conta de DDL.
    case $comando in migracoes | contas | schema-confere | arquivos-conferir) ;; *) erro "comando do operador desconhecido: $comando" ;; esac
    local js=$WEBAPP_ATUAL/api/dist/$comando.js
    [[ -f $js ]] || erro "a versão publicada não tem dist/$comando.js ($js): publique uma versão da etapa 3 (unificar-publicar)."
    [[ -f $WEBAPP_ENV ]] || erro "não achei $WEBAPP_ENV (o app novo está instalado? provisionar.sh --somente webapp)"
    [[ -f $envop ]] || erro "não achei $envop: rode 'provisionar.sh --somente webapp' (cria a conta do MariaDB do comando)."
    local modo dono
    for v in "$WEBAPP_ENV" "$envop"; do
        modo=$(stat -c '%a' "$v"); dono=$(stat -c '%U' "$v")
        [[ $dono == root && ($modo == 600 || $modo == 400) ]] || erro "$v precisa ser do root com modo 600 (está $dono, $modo)."
    done
    id "$USUARIO_CLI" >/dev/null 2>&1 || erro "o usuário $USUARIO_CLI não existe: rode 'provisionar.sh --somente webapp'."
    local -a vars=()
    for chave in DB_SOCKET DB_HOST DB_PORT DB_NAME MIGRACOES_DIR REDIS_URL REDIS_PREFIX APP_NAME UPLOADS_DIR STORAGE_DIR; do
        v=$(valor_env "$WEBAPP_ENV" "$chave")
        [[ -n $v ]] && vars+=("$chave=$v")
    done
    for chave in MIGRACOES_DB_USER MIGRACOES_DB_PASSWORD CONTAS_DB_USER CONTAS_DB_PASSWORD; do
        v=$(valor_env "$envop" "$chave")
        [[ -n $v ]] && vars+=("$chave=$v")
    done
    # Ambiente limpo, montado por "export" (embutido do bash) num subshell: as
    # senhas (a conta do MariaDB, a do Redis na REDIS_URL) vão só pelo
    # ambiente do processo, nunca pela linha de comando do setpriv ou do
    # Node, que o ps de qualquer usuário da máquina mostraria.
    local node=$NODE_DIR/bin/node n
    vars=(PATH=/usr/bin:/bin HOME=/nonexistent LANG=C.UTF-8 TZ=America/Sao_Paulo "${vars[@]}")
    (
        cd / || exit 1
        # shellcheck disable=SC2163  # tira o "export" da variável cujo NOME está em $n
        while IFS= read -r n; do export -n "$n"; done < <(compgen -e)
        export "${vars[@]}"
        exec setpriv --reuid="$USUARIO_CLI" --regid="$USUARIO_CLI" --init-groups --no-new-privs \
            --bounding-set=-all --inh-caps=-all -- "$node" "$js" "$@"
    )
}

# webapp_contas_do_operador BANCO USUARIO_MIGRACOES ENV_MIGRACOES USUARIO_CONTAS ENV_CONTAS LISTA_CONTAS
#
# As duas contas do MariaDB fora do alcance do Node (porte-administracao.md
# §3.7): a de DDL, do unificar-migrar (aplica sql/migrations: CREATE, ALTER,
# INDEX, REFERENCES e os dados que uma migração corrige; sem DROP, sem GRANT,
# sem FILE), e a das contas de administrador, do unificar-contas (só o que a
# lista mariadb/contas-privilegios.txt diz, coluna a coluna). As senhas nascem
# aqui, aleatórias, UMA vez, cada uma num arquivo do root (0600) — nunca no
# webapp.env (que o systemd entrega ao processo do Node). Banco vazio: fica
# para depois (como o usuário do Node).
webapp_contas_do_operador() {
    local banco=$1 u_mig=$2 env_mig=$3 u_contas=$4 env_contas=$5 lista=$6 senha
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ && $u_mig =~ ^[A-Za-z0-9_]{1,32}$ && $u_contas =~ ^[A-Za-z0-9_]{1,32}$ ]] \
        || erro "banco ou usuários do operador inválidos"
    local n
    n=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$banco'")
    if [[ $n -eq 0 ]]; then
        aviso "banco $banco vazio: as contas do unificar-migrar e do unificar-contas ficam para depois da importação."
        return 0
    fi
    # A conta de DDL: tudo o que uma migração faz, neste banco e só nele.
    senha=$(webapp_senha_do_operador "$env_mig" MIGRACOES_DB_USER "$u_mig" MIGRACOES_DB_PASSWORD)
    mariadb <<SQL
CREATE USER IF NOT EXISTS '$u_mig'@'localhost' IDENTIFIED BY '$senha';
ALTER USER '$u_mig'@'localhost' IDENTIFIED BY '$senha' WITH MAX_USER_CONNECTIONS 2;
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$u_mig'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`$banco\`.* TO '$u_mig'@'localhost';
SQL
    ok "conta $u_mig@localhost (unificar-migrar): DDL de migração em $banco, sem DROP nem GRANT; senha só em $env_mig"
    # A conta das contas de administrador: coluna a coluna (lista).
    senha=$(webapp_senha_do_operador "$env_contas" CONTAS_DB_USER "$u_contas" CONTAS_DB_PASSWORD)
    local sql tabela privs _resto
    sql="CREATE USER IF NOT EXISTS '$u_contas'@'localhost' IDENTIFIED BY '$senha';
ALTER USER '$u_contas'@'localhost' IDENTIFIED BY '$senha' WITH MAX_USER_CONNECTIONS 2;
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$u_contas'@'localhost';"
    [[ -f $lista ]] || erro "lista de privilégios do unificar-contas não encontrada: $lista"
    while read -r tabela privs _resto; do
        [[ -z $tabela || $tabela == \#* ]] && continue
        [[ $tabela =~ ^[a-z0-9_]+$ ]] || erro "nome de tabela inválido em $lista: $tabela"
        sql+=$'\n'"GRANT $(privilegios_sql "$privs") ON \`$banco\`.\`$tabela\` TO '$u_contas'@'localhost';"
    done <"$lista"
    mariadb <<<"$sql"
    ok "conta $u_contas@localhost (unificar-contas): $(grep -c '^GRANT' <<<"$sql") tabelas, coluna a coluna (contas-privilegios.txt); senha só em $env_contas"
}

# webapp_senha_do_operador ARQUIVO CHAVE_USUARIO USUARIO CHAVE_SENHA — a senha
# guardada no arquivo do root, ou uma nova (gravada nele, 0600) se não houver.
webapp_senha_do_operador() {
    local arq=$1 chave_u=$2 usuario=$3 chave_s=$4 senha
    senha=$(valor_env "$arq" "$chave_s" 2>/dev/null || true)
    if [[ ! $senha =~ ^[0-9a-f]{48}$ ]]; then
        senha=$(openssl rand -hex 24)
        (umask 077; printf '# Gerado pelo provisionar.sh: a conta do MariaDB do comando do operador.\n# Só o root lê. Guarde no cofre de senhas da TI, junto com o unificar.env.\n%s=%s\n%s=%s\n' \
            "$chave_u" "$usuario" "$chave_s" "$senha" >"$arq")
    fi
    chown root:root "$arq"
    chmod 0600 "$arq"
    printf '%s' "$senha"
}

# ---- Rede da API para o e-mail (teste de entrega, fila, diagnóstico, caixa) ---------

# webapp_imap_rede BANCO — as linhas IPAddressAllow= do servidor da caixa de
# recebimento que a tela de e-mail testa (mail.inbox.host de settings; não
# há camada de arquivo para a caixa). Sem servidor: só um comentário.
webapp_imap_rede() {
    local banco=$1 host ips
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "banco inválido"
    host=$(mariadb -N -B "$banco" -e "SELECT setting_value FROM settings WHERE setting_key = 'mail.inbox.host' AND setting_value IS NOT NULL" 2>/dev/null | tr -d '[:space:]' || true)
    if [[ -z $host ]]; then
        printf '# Nenhuma caixa de recebimento configurada (mail.inbox.host): nada liberado para IMAP/POP3.\n'
        return 0
    fi
    [[ $host =~ ^[A-Za-z0-9._:-]{1,253}$ ]] || erro "servidor da caixa de recebimento com caracteres inesperados (mail.inbox.host)"
    if [[ $host =~ ^[0-9.]+$ || $host == *:* ]]; then
        ips=$host
    else
        ips=$(getent ahosts "$host" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
    fi
    if [[ -z $ips ]]; then
        printf '# %s (mail.inbox.host) não resolveu no provisionamento: nada liberado para IMAP/POP3.\n' "$host"
        return 0
    fi
    printf '# %s, de mail.inbox.host (a tela de recebimento), resolvido no provisionamento.\nIPAddressAllow=%s\n' "$host" "$ips"
}

# webapp_cep_rede WEBAPP_ENV — as linhas IPAddressAllow= da consulta de CEP
# do RH (DR1 de webapp/docs/porte-rh.md: a API consulta RH_CEP_URL, com só
# os 8 dígitos saindo). RH_CEP_REDES (redes fixadas pela TI, em CIDR) vale
# primeiro; senão, o host de RH_CEP_URL (sem a chave, o padrão da API, a
# ViaCEP) resolvido no provisionamento. Um serviço atrás de CDN troca de
# endereço: a busca do CEP no /app passa a dar "indisponível" (a tela segue,
# sem preencher o endereço) até o provisionar rodar de novo — por isso
# RH_CEP_REDES existe. Sem resolver: nada liberado, só o comentário.
webapp_cep_rede() {
    local env=$1 redes url host ips r
    redes=$(valor_env "$env" RH_CEP_REDES)
    if [[ -n $redes ]]; then
        for r in $redes; do
            [[ $r =~ ^[0-9A-Fa-f.:]+(/[0-9]{1,3})?$ ]] || erro "RH_CEP_REDES: '$r' não é um endereço nem uma rede (CIDR)"
        done
        printf '# RH_CEP_REDES do webapp.env (consulta de CEP do RH; redes fixadas pela TI).\nIPAddressAllow=%s\n' "$redes"
        return 0
    fi
    url=$(valor_env "$env" RH_CEP_URL)
    url=${url:-https://viacep.com.br/ws}
    host=${url#*://}
    host=${host%%/*}
    host=${host%%:*}
    [[ $url == https://* && $host =~ ^[A-Za-z0-9.-]{1,253}$ ]] || erro "RH_CEP_URL inesperada (só https:// com um nome ou IPv4)"
    if [[ $host =~ ^[0-9.]+$ ]]; then
        ips=$host
    else
        ips=$(getent ahosts "$host" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
    fi
    if [[ -z $ips ]]; then
        printf '# %s (RH_CEP_URL) não resolveu no provisionamento: nada liberado; a busca\n# do CEP no cadastro do RH fica "indisponível" (a tela segue sem preencher).\n' "$host"
        return 0
    fi
    printf '# %s, de RH_CEP_URL (consulta de CEP do RH), resolvido no provisionamento.\nIPAddressAllow=%s\n' "$host" "$ips"
}

# ---- Meu espaço e Assistente (etapa 8, webapp/docs/porte-meu-espaco.md §15): início --
#
# A saída de rede que o Meu espaço e o Assistente pedem à API (padrão a
# confirmar pelo dono: a DMS3 e a exigência de MEU_EMAIL_SAIDA=1 do §15 do
# porte; os interruptores, DMS2, aprovados pelo dono em 27/12/2026):
#  - Assistente LIGADO (ia.ativo = '1' em settings; desligado por padrão):
#    HTTPS ao host da API de IA, só os endereços dele (IA_REDES do
#    webapp.env, fixadas pela TI, ou o host resolvido no provisionamento);
#  - caixa de e-mail pessoal LIGADA (MEU_EMAIL_SAIDA=1 no webapp.env E o
#    interruptor meu.email.ativo diferente de '0'): IMAP e SMTP para
#    QUALQUER host público — o servidor que cada pessoa configurou. O
#    systemd troca o "nega tudo" por "nega as redes internas e reservadas" e
#    a regra nftables (nftables/unificar-saida-webapp.nft, carregada pela
#    própria unit) prende essa saída nova às portas MEU_EMAIL_PORTAS_IMAP e
#    MEU_EMAIL_PORTAS_SMTP. Os endereços já liberados um a um (SMTP e caixa
#    das telas da Administração, CEP do RH, API de IA) seguem como antes.
# Desligados: nada disso é aberto — a unit fica com o "IPAddressDeny=any" de
# sempre e a tabela nftables é apagada. Mudou um interruptor (tela ou
# webapp.env): rode 'provisionar.sh --somente webapp' de novo.

# O host do ENDPOINT_DA_API (webapp/apps/api/src/nucleo/assistente/cliente.ts);
# o teste implantacao-meu.test.ts confere que é o mesmo.
WEBAPP_IA_HOST=api.anthropic.com
# Onde o provisionar grava a regra nftables preenchida (só o root lê).
: "${WEBAPP_NFT_SAIDA:=/etc/unificar/unificar-saida-webapp.nft}"
# As redes que a saída da caixa pessoal NUNCA alcança (a trava de SSRF da API
# já as recusa; aqui é a segunda camada): IPv4 e IPv6 internas, reservadas e
# de documentação, e as faixas IPv6 que embutem IPv4 ou levam a túnel
# (::/96, ::ffff:0:0:0/96, 64:ff9b:1::/48, 6to4 2002::/16, Teredo 2001::/32,
# site-local fec0::/10, 3fff::/20 — etapa 8, revisão 1, seg1-04). A mesma
# lista de REDES_NUNCA_*/REDES_INTERNAS_* de redeSegura.ts (o teste
# meu-email-html-rede.test.ts confere). O loopback IPv4 fica de fora e o
# ::1 (dentro de ::/96) passa: a unit libera localhost (IPAddressAllow vence).
WEBAPP_REDES_INTERNAS='0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.0.2.0/24 192.168.0.0/16 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 224.0.0.0/4 240.0.0.0/4 ::/96 ::ffff:0:0/96 ::ffff:0:0:0/96 64:ff9b::/96 64:ff9b:1::/48 100::/64 2001::/32 2001:db8::/32 2002::/16 3fff::/20 fc00::/7 fe80::/10 fec0::/10 ff00::/8'

# webapp_config_banco BANCO CHAVE — o setting_value de settings ("" sem a
# linha, "NULL" com valor nulo). Banco fora do ar: sai com 2 (quem chama
# trata como desligado — nada abre por engano).
webapp_config_banco() {
    local banco=$1 chave=$2 saida
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ && $chave =~ ^[a-z0-9._-]{1,64}$ ]] || erro "banco ou chave de settings inválidos"
    saida=$(mariadb -N -B "$banco" -e "SELECT setting_value FROM settings WHERE setting_key = '$chave'" 2>/dev/null) || return 2
    head -n1 <<<"$saida" | tr -d '[:space:]'
}

# webapp_ia_ligado BANCO — 0 com o Assistente ligado (ia.ativo = '1').
webapp_ia_ligado() {
    local v
    v=$(webapp_config_banco "$1" ia.ativo) || return 1
    [[ $v == 1 ]]
}

# webapp_email_pessoal_ligado WEBAPP_ENV BANCO — 0 quando a caixa de e-mail
# pessoal pode sair: MEU_EMAIL_SAIDA=1 no webapp.env (a decisão da TI na
# virada; padrão 0) e meu.email.ativo diferente de '0' (sem a linha = ligado,
# como no PHP). Banco fora do ar: desligada.
webapp_email_pessoal_ligado() {
    local env=$1 banco=$2 v
    [[ $(valor_env "$env" MEU_EMAIL_SAIDA) == 1 ]] || return 1
    v=$(webapp_config_banco "$banco" meu.email.ativo) || return 1
    [[ $v != 0 ]]
}

# webapp_portas_email_pessoal WEBAPP_ENV — as portas de MEU_EMAIL_PORTAS_IMAP
# e MEU_EMAIL_PORTAS_SMTP (os padrões da API quando vazias: 993,143 e
# 465,587), uma vez cada, separadas por ", " (o formato do nftables).
webapp_portas_email_pessoal() {
    local env=$1 imap smtp p lista=() saida="" visto=" "
    imap=$(valor_env "$env" MEU_EMAIL_PORTAS_IMAP)
    smtp=$(valor_env "$env" MEU_EMAIL_PORTAS_SMTP)
    IFS=, read -r -a lista <<<"${imap:-993,143},${smtp:-465,587}"
    for p in "${lista[@]}"; do
        p=${p//[[:space:]]/}
        if ! [[ $p =~ ^[0-9]{1,5}$ ]] || ((10#$p < 1 || 10#$p > 65535)); then
            erro "MEU_EMAIL_PORTAS_IMAP/SMTP: '$p' não é uma porta"
        fi
        p=$((10#$p))
        [[ $visto == *" $p "* ]] && continue
        visto+="$p "
        saida+="${saida:+, }$p"
    done
    printf '%s' "$saida"
}

# webapp_ia_rede WEBAPP_ENV BANCO — as linhas IPAddressAllow= do host da API
# de IA, só com o Assistente ligado. IA_REDES (redes fixadas pela TI, em
# CIDR) vale primeiro: o host fica atrás de CDN e troca de endereço — sem
# IA_REDES, o Assistente passa a responder "indisponível" até o provisionar
# rodar de novo. Sem resolver: nada liberado, só o comentário.
webapp_ia_rede() {
    local env=$1 banco=$2 redes ips r
    if ! webapp_ia_ligado "$banco"; then
        printf '# Assistente desligado (ia.ativo): nada liberado para a API de IA.\n'
        return 0
    fi
    redes=$(valor_env "$env" IA_REDES)
    if [[ -n $redes ]]; then
        for r in $redes; do
            [[ $r =~ ^[0-9A-Fa-f.:]+(/[0-9]{1,3})?$ ]] || erro "IA_REDES: '$r' não é um endereço nem uma rede (CIDR)"
        done
        printf '# IA_REDES do webapp.env (Assistente, HTTPS à API de IA; redes fixadas pela TI).\nIPAddressAllow=%s\n' "$redes"
        return 0
    fi
    ips=$(getent ahosts "$WEBAPP_IA_HOST" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
    if [[ -z $ips ]]; then
        printf '# %s (Assistente) não resolveu no provisionamento: nada liberado; o Assistente\n# responde que não conseguiu falar com o serviço.\n' "$WEBAPP_IA_HOST"
        return 0
    fi
    printf '# %s (Assistente, HTTPS à API de IA), resolvido no provisionamento.\nIPAddressAllow=%s\n' "$WEBAPP_IA_HOST" "$ips"
}

# webapp_email_pessoal_rede — a negação das redes internas (no lugar do
# "IPAddressDeny=any") e o ExecStartPre que carrega a regra das portas, com a
# caixa de e-mail pessoal ligada.
webapp_email_pessoal_rede() {
    printf '%s\n' "# Caixa de e-mail pessoal ligada (MEU_EMAIL_SAIDA=1 e meu.email.ativo): a API" \
        "# conecta no servidor IMAP/SMTP que cada pessoa configurou, sempre PÚBLICO (a" \
        "# trava de SSRF recusa os internos e conecta no IP conferido). Em vez de negar" \
        "# tudo, nega as redes internas e reservadas; as portas ficam presas às de" \
        "# MEU_EMAIL_PORTAS_IMAP/SMTP pela regra nftables carregada antes da API subir." \
        "IPAddressDeny=$WEBAPP_REDES_INTERNAS" \
        "ExecStartPre=+/usr/sbin/nft -f $WEBAPP_NFT_SAIDA"
}

# webapp_nft_saida MODELO DESTINO UID WEBAPP_ENV REDE — preenche a regra
# nftables (nftables/unificar-saida-webapp.nft): o UID do usuário do app
# novo, as portas da caixa pessoal e os endereços que a seção REDE da unit já
# libera um a um (linhas IPAddressAllow=, menos localhost), separados em IPv4
# e IPv6 (conjunto vazio não existe no nftables: o loopback entra no lugar).
webapp_nft_saida() {
    local modelo=$1 destino=$2 uid=$3 env=$4 rede=$5 portas linha a partes v4="" v6=""
    [[ $uid =~ ^[0-9]{1,10}$ ]] || erro "UID inválido para a regra nftables: $uid"
    portas=$(webapp_portas_email_pessoal "$env") || exit 1
    while IFS= read -r linha; do
        read -r -a partes <<<"$linha"
        for a in "${partes[@]}"; do
            [[ $a == localhost ]] && continue
            [[ $a =~ ^[0-9A-Fa-f.:]+(/[0-9]{1,3})?$ ]] || erro "endereço inesperado na rede da unit: $a"
            if [[ $a == *:* ]]; then v6+="${v6:+, }$a"; else v4+="${v4:+, }$a"; fi
        done
    done < <(sed -n 's/^IPAddressAllow=//p' <<<"$rede")
    sed -e "s|@@UID@@|$uid|g" -e "s|@@PORTAS@@|$portas|g" \
        -e "s|@@LIBERADOS4@@|${v4:-127.0.0.1}|g" -e "s|@@LIBERADOS6@@|${v6:-::1}|g" \
        "$modelo" >"$destino"
    ! grep -q '@@[A-Z0-9_]*@@' "$destino" || erro "marcador sem valor em $destino"
}

# webapp_saida_meu REDE WEBAPP_ENV USUARIO MODELO — aplica (ou apaga) a regra
# nftables da caixa pessoal conforme a seção REDE da unit pede: com o
# ExecStartPre, preenche WEBAPP_NFT_SAIDA (root 0600), confere com "nft -c"
# e carrega; sem ele, apaga a tabela e o arquivo. Como root (provisionar).
webapp_saida_meu() {
    local rede=$1 env=$2 usuario=$3 modelo=$4 novo
    if grep -qxF "ExecStartPre=+/usr/sbin/nft -f $WEBAPP_NFT_SAIDA" <<<"$rede"; then
        novo=$(mktemp "${WEBAPP_NFT_SAIDA}.XXXXXX")
        webapp_nft_saida "$modelo" "$novo" "$(id -u "$usuario")" "$env" "$rede"
        nft -c -f "$novo" || { rm -f -- "$novo"; erro "a regra nftables da caixa pessoal não passou no 'nft -c' (nada mudou)"; }
        chmod 0600 "$novo"
        mv -f -- "$novo" "$WEBAPP_NFT_SAIDA"
        nft -f "$WEBAPP_NFT_SAIDA"
        ok "saída da caixa de e-mail pessoal: hosts públicos só nas portas $(webapp_portas_email_pessoal "$env") (nftables, $WEBAPP_NFT_SAIDA)"
    else
        if command -v nft >/dev/null 2>&1 && nft list table inet unificar_saida_webapp >/dev/null 2>&1; then
            nft delete table inet unificar_saida_webapp
        fi
        rm -f -- "$WEBAPP_NFT_SAIDA"
    fi
}
# ---- Meu espaço e Assistente: fim ----------------------------------------------------

# webapp_rede_da_api WEBAPP_ENV BANCO [REDES_FIXAS] — a seção "Rede" da unit
# da API: com o Moodle ligado, saída aberta (como antes); senão, só a
# máquina, mais o servidor SMTP (o teste de entrega, o "Processar agora" da
# fila e o diagnóstico de portas rodam no processo da API —
# porte-administracao.md §3.7), o da caixa de recebimento e o da consulta
# de CEP do RH (webapp_cep_rede). Os endereços do e-mail saem da mesma
# resolução da tarefa fila-email (webapp_smtp_rede).
webapp_rede_da_api() {
    local env=$1 banco=$2 fixas=${3:-}
    if [[ $(valor_env "$env" MOODLE_ENABLED) == 1 ]]; then
        printf '%s\n' "# MOODLE_ENABLED=1 no webapp.env: a API precisa chegar ao Moodle por HTTPS," \
            "# então a saída para a internet fica aberta (sem IPAddressDeny)."
        return 0
    fi
    printf '%s\n' "# Moodle desligado no webapp.env: a API não fala com nada fora da máquina" \
        "# (banco pelo socket, Redis e Nginx no loopback) além do servidor de e-mail" \
        "# das telas da Administração e da consulta de CEP do RH (abaixo). Um" \
        "# processo comprometido, ou um Chromium que escapasse do sandbox, não tem" \
        "# para onde mandar dados. Trocou o servidor de e-mail (aqui ou na tela)," \
        "# o RH_CEP_URL ou ligou o Moodle: rode 'provisionar.sh --somente webapp'" \
        "# de novo."
    # Meu espaço e Assistente (etapa 8): início — a caixa de e-mail pessoal
    # ligada troca a negação geral pela das redes internas (e carrega a regra
    # das portas); o Assistente ligado libera o host da API de IA.
    if webapp_email_pessoal_ligado "$env" "$banco"; then
        webapp_email_pessoal_rede
    else
        printf 'IPAddressDeny=any\n'
    fi
    printf 'IPAddressAllow=localhost\n'
    # Meu espaço e Assistente: fim
    webapp_smtp_rede "$env" "$banco" "$fixas"
    webapp_imap_rede "$banco"
    webapp_cep_rede "$env"
    # Meu espaço e Assistente (etapa 8)
    webapp_ia_rede "$env" "$banco"
}

# ---- Instalação nova (provisionar.sh --instalar) -----------------------------------

# instalar_banco_novo REPO BANCO — o instalador do PHP (install.php,
# porte-administracao.md AD102) como etapa do provisionamento, nunca como
# rota: num banco SEM tabelas, aplica sql/schema.sql e sql/modules/*.sql (na
# ordem do install.php), marca todas as sql/migrations como aplicadas (o
# mesmo INSERT do "unificar-migrar --marcar-todas", com a nota
# "instalação") e NEUTRALIZA a conta "admin" de exemplo do schema.sql (senha
# conhecida, escrita no próprio arquivo): password_hash vazio, que o PHP e o
# Node recusam, e troca obrigatória. O primeiro administrador é essa conta,
# assumida pelo operador com o unificar-contas (senha e dados). Recusa banco
# com tabelas: instalação é para banco vazio; banco existente é importado
# (README, "Migração do banco").
instalar_banco_novo() {
    local repo=${1%/} banco=$2 n f
    [[ $banco =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "banco inválido"
    [[ -f $repo/sql/schema.sql && -d $repo/sql/migrations ]] || erro "não achei sql/schema.sql e sql/migrations em $repo"
    n=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$banco'")
    [[ $n -eq 0 ]] || erro "o banco $banco já tem $n tabelas: a instalação nova só roda em banco vazio (nada foi mudado)."
    msg "Instalação nova em $banco: sql/schema.sql e sql/modules/*.sql"
    mariadb --default-character-set=utf8mb4 "$banco" <"$repo/sql/schema.sql"
    while IFS= read -r f; do
        mariadb --default-character-set=utf8mb4 "$banco" <"$f"
    done < <(find "$repo/sql/modules" -maxdepth 1 -name '*.sql' -type f | sort)
    local marcas="" quantas=0
    while IFS= read -r f; do
        marcas+="('$(basename -- "$f")', 'instalação'),"
        quantas=$((quantas + 1))
    done < <(find "$repo/sql/migrations" -maxdepth 1 -name '*.sql' -type f | sort -V)
    mariadb --default-character-set=utf8mb4 "$banco" <<SQL
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   VARCHAR(150) PRIMARY KEY,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notes      TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
${marcas:+INSERT INTO schema_migrations (filename, notes) VALUES ${marcas%,} ON DUPLICATE KEY UPDATE applied_at = applied_at;}
UPDATE users SET password_hash = '', force_password_change = 1
 WHERE username = 'admin' AND email = 'admin@example.com';
SQL
    ok "$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$banco'") tabelas; $quantas migrações marcadas como aplicadas; a conta 'admin' de exemplo sem senha (entra só depois do unificar-contas)"
}
