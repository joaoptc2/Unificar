#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — schema-confere no servidor (unificar-schema-confere)
#
#  Instalado pelo provisionar.sh (etapa webapp) como
#  /usr/local/sbin/unificar-schema-confere. Etapa 11 da migração total
#  (webapp/docs/virada.md V9; migracao-total.md §8.11, passo 10, e §8.2).
#
#      sudo unificar-schema-confere                       # o banco do webapp.env
#      sudo unificar-schema-confere --estrutura ARQ.sql   # T-7: a estrutura da produção
#
#  Roda o dist/schema-confere.js da versão publicada — a MESMA comparação dos
#  testes do vitest (packages/db/src/conferir.ts): cada tabela do schema
#  Drizzle × o information_schema (colunas, tipos, nulidade, índices
#  declarados, colação; nas tabelas conferidas por inteiro, também padrões,
#  índices exatos, chave primária e chaves estrangeiras). Saída só com nomes
#  de tabela, coluna e índice. Código 0 confere, 1 difere.
#
#  Sem opção: o banco de produção (DB_NAME do webapp.env), com a conta de DDL
#  (/etc/unificar/migracoes.env), como o unificar-migrar. No dia D roda logo
#  depois do "unificar-migrar --aplicar" das migrações do D: 1 = parar e
#  acionar o R2 (runbook, webapp/docs/virada.md).
#
#  --estrutura ARQ.sql (T-7, §8.2 item 1): ARQ.sql é um dump SEM DADOS do
#  banco de produção, sem CREATE DATABASE nem USE:
#      mariadb-dump --no-data --skip-triggers <banco> > /root/estrutura.sql
#  O comando cria um banco descartável (unificar_estrutura_<sorteio>), importa
#  a estrutura, marca as migrações de cima (o dump não tem as linhas de
#  schema_migrations), aplica as do D (sql/migrations/node/) com uma conta
#  descartável de DDL só nesse banco, roda o schema-confere nele e apaga o
#  banco e a conta no fim (inclusive se algo falhar). O banco de produção não
#  é tocado. Imprime o tempo das migrações do D e o do schema-confere.
# ============================================================================
set -Eeuo pipefail
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$(dirname -- "$LIB")/webapp.sh"
[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-schema-confere ...)."
NODE_DIR=${NODE_DIR:-/opt/unificar/node/atual}
WEBAPP_ATUAL=${WEBAPP_ATUAL:-/srv/unificar/webapp/atual}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
USUARIO_CLI=${USUARIO_CLI:-unificar-cli}
MIGRACOES_ENV=${MIGRACOES_ENV:-/etc/unificar/migracoes.env}

if [[ $# -eq 0 ]]; then
    webapp_comando_operador schema-confere "$MIGRACOES_ENV" --
    exit $?
fi
[[ $# -eq 2 && $1 == --estrutura ]] || erro "uso: unificar-schema-confere [--estrutura ARQUIVO.sql]"
estrutura=$2
[[ -f $estrutura && -r $estrutura ]] || erro "não achei o arquivo da estrutura: $estrutura"
# Um dump com CREATE DATABASE/USE escreveria em outro banco (o de produção!).
if grep -qiE '^[[:space:]]*(USE|CREATE[[:space:]]+DATABASE|DROP[[:space:]]+DATABASE)[[:space:]]' -- "$estrutura"; then
    erro "o arquivo tem USE ou CREATE/DROP DATABASE: gere o dump SEM --databases (mariadb-dump --no-data <banco>)"
fi
# Um dump com dados não é o pedido (e levaria dado da produção para o banco descartável).
if grep -qiE '^[[:space:]]*INSERT[[:space:]]+INTO' -- "$estrutura"; then
    erro "o arquivo tem INSERT: gere o dump com --no-data"
fi

sorteio=$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')
banco="unificar_estrutura_$sorteio"
usuario="unificar_sc_$sorteio"
senha=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
tmp=$(mktemp -d)
chmod 0700 "$tmp"
# shellcheck disable=SC2317  # chamada pelo trap EXIT
limpar() {
    mariadb -e "DROP USER IF EXISTS '$usuario'@'localhost'; DROP DATABASE IF EXISTS \`$banco\`" >/dev/null 2>&1 || true
    rm -rf -- "$tmp"
}
trap limpar EXIT

msg "Estrutura da produção num banco descartável ($banco)"
mariadb -e "CREATE DATABASE \`$banco\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb --default-character-set=utf8mb4 "$banco" <"$estrutura"
ok "estrutura importada: $(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$banco'") tabelas"
mariadb <<SQL
CREATE USER '$usuario'@'localhost' IDENTIFIED BY '$senha';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`$banco\`.* TO '$usuario'@'localhost';
SQL
# Um webapp.env e um migracoes.env descartáveis (root 0600), só com o banco e a conta trocados.
sed "s|^DB_NAME=.*|DB_NAME=$banco|" "$WEBAPP_ENV" >"$tmp/webapp.env"
printf 'MIGRACOES_DB_USER=%s\nMIGRACOES_DB_PASSWORD=%s\n' "$usuario" "$senha" >"$tmp/migracoes.env"
chmod 0600 "$tmp/webapp.env" "$tmp/migracoes.env"
WEBAPP_ENV=$tmp/webapp.env

webapp_comando_operador migracoes "$tmp/migracoes.env" -- --marcar-todas >/dev/null
inicio=$(date +%s.%N)
if ! webapp_comando_operador migracoes "$tmp/migracoes.env" -- --aplicar; then
    erro "uma migração do D falhou sobre a estrutura da produção (acima): é o que aconteceria no dia D."
fi
fim=$(date +%s.%N)
ok "migrações do D aplicadas sobre a estrutura em $(awk -v a="$inicio" -v b="$fim" 'BEGIN { printf "%.1f", b - a }') s"
inicio=$(date +%s.%N)
rc=0
webapp_comando_operador schema-confere "$tmp/migracoes.env" -- || rc=$?
fim=$(date +%s.%N)
ok "schema-confere em $(awk -v a="$inicio" -v b="$fim" 'BEGIN { printf "%.1f", b - a }') s (código $rc)"
exit "$rc"
