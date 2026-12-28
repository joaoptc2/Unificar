#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — conferência dos arquivos referenciados
#  (unificar-arquivos-conferir)
#
#  Instalado pelo provisionar.sh (etapa webapp) como
#  /usr/local/sbin/unificar-arquivos-conferir. Etapa 11 da migração total
#  (webapp/docs/virada.md V12; migracao-total.md §8.3 e §8.11, passo 13).
#
#      sudo unificar-arquivos-conferir
#
#  Roda o dist/arquivos-conferir.js da versão publicada: para cada coluna do
#  banco que guarda o caminho de um arquivo (documentos, layouts, marca,
#  avatares, chat, RH, Manutenção), quantos existem e quantos faltam; e, em
#  cada pasta de envio (uploads/chat/attachments incluída), quantos arquivos
#  nenhuma linha cita. SÓ LÊ (SELECT das colunas de caminho, em transação só
#  leitura, e stat/readdir no disco). A saída leva só tabela, coluna, pasta e
#  contagens — nunca nome nem caminho de arquivo.
#
#  Antes do D (linha de base: o PHP já pode ter órfãos e faltas) e depois
#  (passo 13): os números têm de bater.
#
#  Conta do banco: a de DDL (/etc/unificar/migracoes.env), que lê todas as
#  tabelas. Usuário do sistema: o DONO de uploads/ (o do PHP antes do D, o do
#  Node depois do modo "sem PHP" do permissoes.sh) — quem consegue atravessar
#  as pastas privadas; nunca o root.
# ============================================================================
set -Eeuo pipefail
LIB=${UNIFICAR_LIB:-/usr/local/lib/unificar/comum.sh}
[[ -f $LIB ]] || LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/comum.sh"
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$LIB"
# shellcheck source=SCRIPTDIR/lib/webapp.sh
source "$(dirname -- "$LIB")/webapp.sh"
[[ $EUID -eq 0 ]] || erro "rode como root (sudo unificar-arquivos-conferir)."
[[ $# -eq 0 ]] || erro "uso: sudo unificar-arquivos-conferir"
NODE_DIR=${NODE_DIR:-/opt/unificar/node/atual}
WEBAPP_ATUAL=${WEBAPP_ATUAL:-/srv/unificar/webapp/atual}
WEBAPP_ENV=${WEBAPP_ENV:-/etc/unificar/webapp.env}
MIGRACOES_ENV=${MIGRACOES_ENV:-/etc/unificar/migracoes.env}
[[ -f $WEBAPP_ENV ]] || erro "não achei $WEBAPP_ENV (o app novo está instalado? provisionar.sh --somente webapp)"
uploads=$(valor_env "$WEBAPP_ENV" UPLOADS_DIR)
[[ -n $uploads && -d $uploads ]] || erro "UPLOADS_DIR do $WEBAPP_ENV não é uma pasta: $uploads"
dono=$(stat -c '%U' -- "$uploads")
[[ $dono != root ]] || erro "$uploads é do root: confira o unificar-permissoes antes (a conferência não roda como root)."
USUARIO_CLI=$dono
webapp_comando_operador arquivos-conferir "$MIGRACOES_ENV" --
