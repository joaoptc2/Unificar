#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — aviso de falha de uma tarefa agendada do app novo
#
#  Instalado como /usr/local/sbin/unificar-tarefa-falhou e chamado pela
#  unificar-tarefa-falhou@.service (o OnFailure= das tarefas). Roda como root.
#
#      unificar-tarefa-falhou <nome-da-tarefa>
#
#  Com MONITOR_TAREFAS_URL no unificar.env, chama <URL>/fail (convenção do
#  healthchecks). Só o fato vai junto: nem o nome da tarefa, nem a saída
#  dela, nem trecho do journal (LGPD: o journal das tarefas já não tem dado
#  pessoal, e o monitoramento não precisa nem disso). Para saber qual
#  falhou: systemctl --failed; journalctl -u unificar-tarefa@<nome>.
# ============================================================================
set -Eeuo pipefail

ENV_ARQ=${UNIFICAR_ENV:-/etc/unificar/unificar.env}
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"

tarefa=${1:-}
[[ $tarefa =~ ^[a-z][a-z0-9-]{0,39}$ ]] || erro "nome de tarefa inválido"
[[ $EUID -eq 0 ]] || erro "rode como root."
carregar_env "$ENV_ARQ"

aviso "a tarefa $tarefa falhou (journalctl -u unificar-tarefa@$tarefa -n 50)"
if [[ -z ${MONITOR_TAREFAS_URL:-} ]]; then
    aviso "MONITOR_TAREFAS_URL vazio no $ENV_ARQ: ninguém é avisado além do 'systemctl --failed'."
    exit 0
fi
curl -fsS -m 10 --retry 3 -o /dev/null "${MONITOR_TAREFAS_URL%/}/fail" \
    || erro "o ping de falha do monitoramento não foi aceito"
ok "monitoramento avisado"
