#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — atualizações de banco do app novo (unificar-migrar)
#
#  Instalado pelo provisionar.sh (etapa webapp) como /usr/local/sbin/unificar-migrar.
#  Roda como root; o comando é o dist/migracoes.js da versão publicada
#  (webapp/docs/porte-administracao.md AD94-AD102, §3.4), o mesmo
#  scripts/migrate.php do PHP: os mesmos sql/migrations, a mesma tabela
#  schema_migrations, o mesmo split, as mesmas notas.
#
#      sudo unificar-migrar --status          # aplicadas e pendentes (só leitura)
#      sudo unificar-migrar --aplicar         # aplica as pendentes (para no 1º erro)
#      sudo unificar-migrar --marcar-todas    # instalação nova: marca sem aplicar
#
#  Conta: a de DDL do MariaDB (MIGRACOES_DB_USER, /etc/unificar/migracoes.env,
#  root 0600), nunca a do Node; a pasta é a sql/migrations DA VERSÃO PUBLICADA
#  (MIGRACOES_DIR do webapp.env). O Node roda como o usuário do operador, sem
#  privilégio (lib/webapp.sh, webapp_comando_operador). A tela de Atualizações
#  do app só LÊ; o PHP continua com a dele até a virada.
#
#  Faça um backup antes (sudo unificar-backup). Saída: 0 ok (ou nada a fazer,
#  ou outra aplicação em andamento), 1 alguma falhou, 2 uso, 3 recusada.
# ============================================================================
set -Eeuo pipefail
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$(dirname -- "$LIB")/webapp.sh"
[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-migrar ...)."
NODE_DIR=${NODE_DIR:-/opt/unificar/node/atual}
WEBAPP_ATUAL=${WEBAPP_ATUAL:-/srv/unificar/webapp/atual}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
USUARIO_CLI=${USUARIO_CLI:-unificar-cli}
webapp_comando_operador migracoes "${MIGRACOES_ENV:-/etc/unificar/migracoes.env}" -- "$@"
