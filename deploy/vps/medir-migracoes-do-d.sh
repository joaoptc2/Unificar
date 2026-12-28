#!/usr/bin/env bash
# ============================================================================
#  PLATAFORMA UNIFICADA — tempo de cada migração do D (etapa 11)
#
#  webapp/docs/virada.md V10 (tabela das migrações do D); migracao-total.md
#  §8.1, §8.9 (níveis 1 a 3) e §8.10 (a janela).
#
#      sudo deploy/vps/medir-migracoes-do-d.sh --banco NOME [--semear] \
#           [--migracoes DIR] [--dist DIR]
#
#  Aplica as migrações de sql/migrations/node/ UMA A UMA, na ordem, sobre o
#  banco NOME, com uma conta DESCARTÁVEL que tem exatamente o GRANT da conta
#  de DDL do servidor (o do webapp_contas_do_operador, lido do lib/webapp.sh:
#  SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES no banco,
#  sem DROP), e imprime o tempo de cada uma; com --dist (a pasta api/dist de
#  uma versão construída, com o node no PATH ou em NODE_DIR), também o do
#  schema-confere depois delas. Nunca aplica como root: o root só cria e
#  apaga a conta descartável (e semeia, com --semear).
#
#  Nível 1 (máquina local) e 2 (VPS de testes): num banco de TESTE criado do
#  sql/ (scripts/banco-local.php ou scripts/ambiente-testes.php), com
#  --semear: o volume das medições — 400 mil pedidos do Meu espaço com
#  formulário, 200 mil notificações de 20 gestores, 20 mil registros e 20 mil
#  compromissos do RH com o padrão do CID (de 2 000 funcionários fictícios) e
#  20 mil férias com o bloco "[vac:N]" na agenda.
#  Nível 3 (máquina da produção, sobre a cópia do unificar-restaurar-ensaio
#  --manter, banco unificar_restauro_ensaio): SEM --semear (o volume é o real),
#  o mesmo comando.
#
#  Recusa: banco cujo nome não tem "test", "teste" ou "ensaio" (nunca o de
#  produção) e --semear fora de banco de teste. Saída só com nomes de arquivo
#  de migração e tempos.
# ============================================================================
set -Eeuo pipefail
AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=SCRIPTDIR/lib/comum.sh
source "$AQUI/lib/comum.sh"

banco="" semear=0 dist=""
migracoes=$(cd "$AQUI/../.." && pwd)/sql/migrations/node
while [[ $# -gt 0 ]]; do
    case $1 in
        --banco) banco=${2:?}; shift 2 ;;
        --semear) semear=1; shift ;;
        --migracoes) migracoes=${2:?}; shift 2 ;;
        --dist) dist=${2:?}; shift 2 ;;
        -h | --help) sed -n '4,34p' "$0" | sed 's/^#  \{0,1\}//'; exit 0 ;;
        *) erro "opção desconhecida: $1" ;;
    esac
done
[[ $banco =~ ^[A-Za-z0-9_]{1,64}$ ]] || erro "--banco NOME é obrigatório (letras, dígitos e _)"
[[ $banco =~ (test|teste|ensaio) ]] || erro "recusado: '$banco' não parece banco de teste nem de ensaio (o nome precisa ter test, teste ou ensaio)"
if [[ $semear -eq 1 && ! $banco =~ test ]]; then
    erro "recusado: --semear só em banco de teste (no nível 3 o volume é o real)"
fi
[[ -d $migracoes ]] || erro "pasta das migrações do D não encontrada: $migracoes"
mapfile -t arquivos < <(find "$migracoes" -maxdepth 1 -type f -name '*.sql' ! -name '.*' -printf '%f\n' | sort -V)
[[ ${#arquivos[@]} -gt 0 ]] || erro "nenhuma migração do D em $migracoes"
n=$(mariadb -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$banco'")
[[ $n -gt 0 ]] || erro "o banco $banco não existe ou está vazio"

# A conta descartável com o GRANT da conta de DDL do servidor (lib/webapp.sh).
grant=$(grep -oE "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON " "$AQUI/lib/webapp.sh" | head -1)
[[ -n $grant ]] || erro "não achei o GRANT da conta de DDL no lib/webapp.sh"
sorteio=$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')
usuario="unificar_md_$sorteio"
senha=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
[[ $usuario != root ]] || erro "recusado: as migrações não rodam como root"
tmp=$(mktemp -d)
chmod 0700 "$tmp"
# shellcheck disable=SC2317  # chamada pelo trap EXIT
limpar() {
    mariadb -e "DROP USER IF EXISTS '$usuario'@'localhost'" >/dev/null 2>&1 || true
    rm -rf -- "$tmp"
}
trap limpar EXIT
mariadb <<SQL
CREATE USER '$usuario'@'localhost' IDENTIFIED BY '$senha';
$grant \`$banco\`.* TO '$usuario'@'localhost';
SQL
printf '[client]\nuser=%s\npassword=%s\n' "$usuario" "$senha" >"$tmp/conta.cnf"
chmod 0600 "$tmp/conta.cnf"
como_ddl() { mariadb --defaults-extra-file="$tmp/conta.cnf" --default-character-set=utf8mb4 "$banco"; }

if [[ $semear -eq 1 ]]; then
    msg "Semeando o volume das medições em $banco (como root; dados fictícios)"
    mariadb --default-character-set=utf8mb4 "$banco" <<'SQL'
SET SESSION sql_mode = '';
-- 20 gestores e um funcionário por registro (ids altos, para não colidir).
INSERT IGNORE INTO users (id, username, name, email, active)
  SELECT 900000 + seq, CONCAT('medir_u', seq), CONCAT('Pessoa ', seq), CONCAT('medir_u', seq, '@example.com'), 1
    FROM seq_1_to_20;
-- 2 000 funcionários com CPF fictício (000.000.0XX-XX, sem dígito válido;
-- um CPF que já exista no banco de teste é pulado e o funcionário também).
INSERT IGNORE INTO rh_employees (id, full_name, cpf, birth_date, admission_date, status)
  SELECT 900000 + seq, CONCAT('Pessoa fictícia ', seq),
         CONCAT('000.000.0', LPAD(seq DIV 100, 2, '0'), '-', LPAD(seq MOD 100, 2, '0')),
         '1990-01-01', '2020-01-01', 'ativo'
    FROM seq_1_to_2000;
CREATE TEMPORARY TABLE medir_func (n INT PRIMARY KEY, id INT UNSIGNED NOT NULL);
INSERT INTO medir_func (n, id)
  SELECT ROW_NUMBER() OVER (ORDER BY id) - 1, id FROM rh_employees WHERE id > 900000;
-- Meu espaço: 400 mil pedidos, um quarto com formulário (PDMS30).
INSERT IGNORE INTO meu_formularios (id, user_id, titulo, ativo)
  SELECT 900000 + seq, 900001, CONCAT('Formulário ', seq), 1 FROM seq_1_to_40;
INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, formulario_id, titulo)
  SELECT 900001 + seq % 20, 900001 + (seq + 1) % 20, IF(seq % 4 = 0, 900001 + seq % 40, NULL), 'Pedido fictício'
    FROM seq_1_to_400000;
-- Notificações: 10 mil por gestor (a deduplicação do RH e da Manutenção).
INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
  SELECT 900001 + seq % 20, IF(seq % 2 = 0, 'rh', 'manutencao'), 'warning', CONCAT('Aviso fictício ', seq % 500),
         'Mensagem', CONCAT('/app/x/', seq % 50), NOW() - INTERVAL (seq % 365) DAY
    FROM seq_1_to_200000;
-- RH: o histórico e a agenda com o padrão do CID (001) e as férias com o bloco antigo (002).
INSERT INTO rh_employee_records (employee_id, record_type, description, record_date)
  SELECT (SELECT id FROM medir_func WHERE n = seq % (SELECT COUNT(*) FROM medir_func)), 'afastamento',
         CONCAT('Afastado por atestado médico de ', 1 + seq % 15, ' dia(s) (CID Z', LPAD(seq % 100, 2, '0'), '). Retorno previsto: 05/01/2026.'),
         '2026-01-02'
    FROM seq_1_to_20000;
INSERT INTO rh_schedules (employee_id, title, description, event_date)
  SELECT (SELECT id FROM medir_func WHERE n = seq % (SELECT COUNT(*) FROM medir_func)), 'Retorno de afastamento',
         CONCAT('Fim previsto do atestado médico (', 1 + seq % 15, ' dia(s)) — CID Z', LPAD(seq % 100, 2, '0')), '2026-01-05'
    FROM seq_1_to_20000;
INSERT INTO rh_vacations (id, employee_id, period_start, period_end, start_date, end_date, days, status)
  SELECT 900000 + seq, (SELECT id FROM medir_func WHERE n = seq % (SELECT COUNT(*) FROM medir_func)),
         '2025-01-01', '2025-12-31', '2026-03-02', '2026-03-16', 15, 'aprovada'
    FROM seq_1_to_20000;
INSERT INTO rh_schedules (employee_id, title, event_date, event_type, color)
  SELECT (SELECT employee_id FROM rh_vacations WHERE id = 900000 + seq),
         CONCAT('Ferias: Pessoa fictícia ', seq, ' [vac:', 900000 + seq, ']'), '2026-03-02', 'compromisso', '#198754'
    FROM seq_1_to_20000;
SQL
    ok "volume: $(mariadb -N -B "$banco" -e 'SELECT COUNT(*) FROM meu_solicitacoes') pedidos, $(mariadb -N -B "$banco" -e 'SELECT COUNT(*) FROM notifications') notificações, $(mariadb -N -B "$banco" -e 'SELECT COUNT(*) FROM rh_schedules') compromissos"
fi

agora() { date +%s.%N; }
segundos() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.2f", b - a }'; }
msg "Migrações do D em $banco, uma a uma, com a conta descartável de DDL ($usuario)"
total_inicio=$(agora)
for f in "${arquivos[@]}"; do
    inicio=$(agora)
    como_ddl <"$migracoes/$f" || erro "a migração $f falhou (acima): é o que aconteceria no dia D"
    printf '  %-55s %8s s\n' "node/$f" "$(segundos "$inicio" "$(agora)")"
done
printf '  %-55s %8s s\n' "(as ${#arquivos[@]} migrações do D)" "$(segundos "$total_inicio" "$(agora)")"

if [[ -n $dist ]]; then
    node=${NODE_DIR:+$NODE_DIR/bin/node}
    node=${node:-$(command -v node || true)}
    [[ -x $node ]] || erro "não achei o node (NODE_DIR ou PATH)"
    [[ -f $dist/schema-confere.js ]] || erro "não achei $dist/schema-confere.js (construa a versão: pnpm build)"
    inicio=$(agora)
    rc=0
    env -i PATH=/usr/bin:/bin HOME=/nonexistent DB_SOCKET="${DB_SOCKET:-/run/mysqld/mysqld.sock}" DB_NAME="$banco" \
        MIGRACOES_DB_USER="$usuario" MIGRACOES_DB_PASSWORD="$senha" "$node" "$dist/schema-confere.js" || rc=$?
    printf '  %-55s %8s s (código %s)\n' "schema-confere" "$(segundos "$inicio" "$(agora)")" "$rc"
fi
