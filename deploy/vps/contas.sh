#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — contas de ADMINISTRADOR pelo operador (unificar-contas)
#
#  Instalado pelo provisionar.sh (etapa webapp) como /usr/local/sbin/unificar-contas.
#  Decisão DA2 de webapp/docs/porte-administracao.md (padrão a confirmar pelo
#  dono; §10 item 7 do plano): a visão de contas do Node continua sem
#  administradores, e a senha, o 2FA, os dados, o papel e a ativação de um
#  administrador são trocados AQUI, no servidor, por quem tem o root — com
#  uma conta do MariaDB que o Node não tem (CONTAS_DB_USER,
#  /etc/unificar/contas.env, root 0600; mariadb/contas-privilegios.txt).
#
#      sudo unificar-contas listar-admins
#      sudo unificar-contas senha <usuario>          # pede a senha duas vezes (sem eco)
#      sudo unificar-contas 2fa-desligar <usuario>
#      sudo unificar-contas 2fa-ligar <usuario>      # mostra a chave e confere um código
#      sudo unificar-contas promover <usuario>
#      sudo unificar-contas rebaixar <usuario>       # recusa o último administrador ativo
#      sudo unificar-contas ativar <usuario>
#      sudo unificar-contas desativar <usuario>      # recusa o último administrador ativo
#      sudo unificar-contas dados <usuario> [--nome=X] [--telefone=X] [--email=X] [--usuario=X]
#
#  A senha nunca vai por argumento (ficaria no histórico e no ps). Cada ação
#  audita com "origem":"linha_de_comando" e derruba as sessões da conta no
#  Redis quando a senha muda, a conta é desativada ou rebaixada. A saída só
#  traz ids e contagens. Saída: 0 ok, 1 falha, 2 uso, 3 recusada.
# ============================================================================
set -Eeuo pipefail
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$(dirname -- "$LIB")/webapp.sh"
[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-contas ...)."
NODE_DIR=${NODE_DIR:-/opt/unificar/node/atual}
WEBAPP_ATUAL=${WEBAPP_ATUAL:-/srv/unificar/webapp/atual}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
USUARIO_CLI=${USUARIO_CLI:-unificar-cli}
webapp_comando_operador contas "${CONTAS_ENV:-/etc/unificar/contas.env}" -- "$@"
