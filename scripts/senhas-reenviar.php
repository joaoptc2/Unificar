<?php
/**
 * Reenvio em massa da senha padrão dos funcionários — decisão do dono sobre o
 * resíduo do L10 (passo a passo em docs/correcoes-login-producao.md, §5).
 *
 * A MESMA regra da aba "Acessos dos funcionários" > "Reenviar a senha padrão"
 * (EmployeeAccess::planoReenvio / reenviarSenhaPadrao): login = CPF (só
 * dígitos), senha = data de nascimento (ddmmaaaa), troca obrigatória no
 * primeiro acesso, sessões abertas encerradas.
 *
 *   Escopo padrão: contas vinculadas a funcionário ativo cujo hash não é
 *   bcrypt de custo 12 (as migradas dos sistemas antigos; "$2y$12$",
 *   "$2a$12$" e "$2b$12$" contam como custo 12), mais as vinculadas sem senha
 *   local que não são do Moodle.
 *   --todos: todas as contas vinculadas a funcionário ativo.
 *   Sempre de fora: administradores, contas desativadas ou anonimizadas,
 *   funcionário desligado ou afastado, conta só do Moodle, login diferente do
 *   CPF e data de nascimento inválida.
 *
 * Uso:
 *   php scripts/senhas-reenviar.php [--todos]            SOMENTE LEITURA:
 *        contagens por motivo e os ids (conta e funcionário) de cada lista;
 *   php scripts/senhas-reenviar.php [--todos] --aplicar  redefine, numa
 *        transação (todas ou nenhuma), e registra na auditoria
 *        employee_access.reset por conta e employee_access.reset_bulk.
 *
 * Antes de --aplicar: backup do banco, rodar sem a opção e combinar com o RH
 * como avisar as pessoas. Saída e auditoria só com ids e contagens (LGPD):
 * nada de nome, CPF, data de nascimento ou senha. O banco é o do config (o
 * mesmo do portal).
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

$aplicar = false;
$todos   = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } elseif ($a === '--todos') {
        $todos = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/senhas-reenviar.php [--todos] [--aplicar]\n");
        exit(2);
    }
}

/** Ids em linhas de até ~100 caracteres. */
function senhas_ids(array $contas): string
{
    $ids = array_map(fn ($c) => (int) $c['user_id'] . '/' . (int) $c['employee_id'], $contas);
    return '      ' . wordwrap(implode(', ', $ids), 100, "\n      ");
}

$plano = EmployeeAccess::planoReenvio($todos);
$n = count($plano['redefinir']);
$escopo = $todos ? 'todas as contas de funcionários ativos (--todos)' : 'senha no formato antigo ou sem senha (padrão)';

echo "Escopo: {$escopo}\n";
echo "Serão redefinidas: {$n} conta(s)\n";
if ($n > 0) {
    echo "   ids (conta/funcionário):\n", senhas_ids($plano['redefinir']), "\n";
}
echo 'Ficam de fora: ', array_sum(array_map('count', $plano['fora'])), " conta(s)\n";
foreach ($plano['fora'] as $motivo => $contas) {
    printf("   - %s: %d\n", $motivo, count($contas));
    if ($motivo !== 'ja_custo_12') {
        echo senhas_ids($contas), "\n";
    }
}
echo 'Contas sem funcionário vinculado ainda com a senha no formato antigo (fora do alcance): ',
    $plano['sem_vinculo_formato_antigo'], "\n";

if (!$aplicar) {
    echo "\nSomente leitura: nada foi gravado.";
    if ($n > 0) {
        echo ' Para redefinir: php scripts/senhas-reenviar.php' . ($todos ? ' --todos' : '') . ' --aplicar';
    }
    echo "\n";
    exit(0);
}

if ($n === 0) {
    echo "\nNada a redefinir.\n";
    exit(0);
}

$inicio = microtime(true);
try {
    $r = EmployeeAccess::reenviarSenhaPadrao($todos, null, null, 'script');
} catch (ReenvioSenhaRecusado $e) {
    fwrite(STDERR, "\nRecusado, nada foi gravado: " . ($e->getMessage() === ReenvioSenhaRecusado::EM_ANDAMENTO
        ? 'já há um reenvio em andamento (tela ou outro script).'
        : 'a lista de contas mudou; rode de novo sem --aplicar e confira.') . "\n");
    exit(1);
} catch (Throwable $e) {
    // Só a classe, o SQLSTATE e o local, como na tela: a mensagem do banco
    // pode trazer valores da linha (ex.: "Duplicate entry '<CPF>'") ou o
    // texto de um gatilho, e a saída do script não leva dado pessoal.
    fwrite(STDERR, "\nFalhou, nada foi gravado: " . EmployeeAccess::resumoDaFalha($e) . "\n");
    exit(1);
}
printf("\nGRAVADO: %d conta(s) redefinida(s) em %.0f s (auditoria employee_access.reset_bulk).\n",
    $r['redefinidas'], microtime(true) - $inicio);
if ($r['redefinidas'] !== $n) {
    echo "Atenção: a contagem mudou entre a prévia e a gravação (outra pessoa mexeu nos cadastros); confira rodando de novo sem --aplicar.\n";
}
