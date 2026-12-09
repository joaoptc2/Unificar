<?php
/**
 * Prévia do reenvio em massa da senha padrão (aba "Acessos dos funcionários").
 * Espera $plano (EmployeeAccess::planoReenvio), $todos e $canManage.
 * Sem CPF nem data de nascimento na tela: contagens e, para quem pode
 * executar, os nomes (para o RH avisar as pessoas).
 */
$motivos    = EmployeeAccess::REENVIO_MOTIVOS;
$nRedefinir = count($plano['redefinir']);
$nFora      = array_sum(array_map('count', $plano['fora']));
$limite     = EmployeeAccess::REENVIO_LIMITE_TELA;
$urlEscopo  = fn (bool $t) => core_admin_url('rh', 'access', ['action' => 'reenvio'] + ($t ? ['escopo' => 'todos'] : []));
$nomes = function (array $contas): string {
    $itens = array_map(fn ($c) => '<li>' . Sanitize::e($c['full_name']) . '</li>', $contas);
    return '<details class="small mt-1"><summary>ver nomes (' . count($contas) . ')</summary><ul class="mb-0">'
        . implode('', $itens) . '</ul></details>';
};
?>
<div class="page-header">
    <h1 class="h5"><i class="bi bi-key-fill me-2"></i>Reenviar a senha padrão (CPF + nascimento)</h1>
    <a href="<?= core_admin_url('rh', 'access') ?>" class="btn btn-outline-secondary btn-sm"><i class="bi bi-arrow-left me-1"></i>Voltar</a>
</div>

<div class="alert alert-warning small py-2">
    <i class="bi bi-exclamation-triangle me-1"></i>
    Cada conta redefinida passa a entrar com o <strong>CPF</strong> e a senha <strong>data de nascimento</strong> (<code>ddmmaaaa</code>),
    com troca obrigatória no primeiro acesso, e as sessões abertas dela são encerradas.
    <strong>Até a pessoa entrar e trocar, a senha dela é a data de nascimento</strong>: combine com o RH como avisar as pessoas
    antes de confirmar. Depois de 3 senhas erradas, a conta com troca pendente fica bloqueada por alguns minutos.
</div>

<ul class="nav nav-pills small mb-3">
    <li class="nav-item"><a class="nav-link<?= $todos ? '' : ' active' ?>" href="<?= $urlEscopo(false) ?>">Senha no formato antigo ou sem senha (recomendado)</a></li>
    <li class="nav-item"><a class="nav-link<?= $todos ? ' active' : '' ?>" href="<?= $urlEscopo(true) ?>">Todas as contas de funcionários ativos</a></li>
</ul>
<?php if ($todos): ?>
    <div class="alert alert-danger small py-2">
        <i class="bi bi-exclamation-octagon me-1"></i>
        Neste escopo, quem já trocou a senha também volta para a data de nascimento. Use só para um reenvio geral combinado com o RH.
    </div>
<?php endif; ?>

<div class="row g-3 mb-3">
    <div class="col-6 col-md-3"><div class="card stat-card shadow-sm"><div class="card-body text-center"><div class="stat-value text-warning" data-reenvio="redefinir"><?= (int) $nRedefinir ?></div><div class="stat-label">Serão redefinidas</div></div></div></div>
    <div class="col-6 col-md-3"><div class="card stat-card shadow-sm"><div class="card-body text-center"><div class="stat-value text-secondary" data-reenvio="fora"><?= (int) $nFora ?></div><div class="stat-label">Ficam de fora</div></div></div></div>
</div>

<div class="card border-0 shadow-sm mb-3">
    <div class="card-body p-0">
        <table class="table table-sm mb-0">
            <thead class="table-light"><tr><th>Ficam de fora, por motivo</th><th class="text-end">Contas</th></tr></thead>
            <tbody>
            <?php if (!$plano['fora']): ?>
                <tr><td colspan="2" class="text-muted">Nenhuma conta fica de fora.</td></tr>
            <?php else: foreach ($plano['fora'] as $motivo => $contas): ?>
                <tr data-motivo="<?= Sanitize::e($motivo) ?>">
                    <td>
                        <?= Sanitize::e($motivos[$motivo] ?? $motivo) ?>
                        <?php if ($canManage && $motivo !== 'ja_custo_12'): ?><?= $nomes($contas) ?><?php endif; ?>
                    </td>
                    <td class="text-end"><?= count($contas) ?></td>
                </tr>
            <?php endforeach; endif; ?>
            </tbody>
        </table>
    </div>
</div>

<?php if ((int) $plano['sem_vinculo_formato_antigo'] > 0): ?>
    <p class="small text-muted">
        <i class="bi bi-info-circle me-1"></i>
        Fora do alcance desta ação: <?= (int) $plano['sem_vinculo_formato_antigo'] ?> conta(s) sem funcionário vinculado ainda com a senha
        no formato antigo (administradores e outras contas da Administração > Usuários): cada uma troca a própria senha.
    </p>
<?php endif; ?>

<?php if ($canManage): ?>
    <?php if ($nRedefinir > 0): ?>
        <div class="card border-0 shadow-sm mb-3"><div class="card-body small">
            <strong>Quem será redefinido</strong> (para avisar): <?= $nomes($plano['redefinir']) ?>
        </div></div>
    <?php endif; ?>

    <?php if (in_array((int) Session::userId(), array_map(fn ($c) => (int) $c['user_id'], $plano['redefinir']), true)): ?>
        <div class="alert alert-info small py-2" data-reenvio="propria-conta">
            <i class="bi bi-person-exclamation me-1"></i>
            A <strong>sua conta</strong> está na lista. Depois de confirmar, você continua conectado e o sistema pede
            na hora uma senha nova para você.
        </div>
    <?php endif; ?>

    <?php if ($nRedefinir === 0): ?>
        <div class="alert alert-info small py-2">Nenhuma conta para redefinir neste escopo.</div>
    <?php elseif ($nRedefinir > $limite): ?>
        <div class="alert alert-danger small py-2">
            São <?= (int) $nRedefinir ?> contas: mais do que a tela redefine de uma vez (<?= (int) $limite ?>).
            Use o script <code>php scripts/senhas-reenviar.php</code> (passo a passo em docs/correcoes-login-producao.md, §5).
        </div>
    <?php else: ?>
        <form method="POST" action="<?= core_admin_url('rh', 'access', ['action' => 'reenviar']) ?>" class="card border-warning shadow-sm">
            <div class="card-body">
                <?= Csrf::field() ?>
                <input type="hidden" name="escopo" value="<?= $todos ? 'todos' : 'padrao' ?>">
                <input type="hidden" name="esperado" value="<?= (int) $nRedefinir ?>">
                <label class="form-label small" for="confirmacao-reenvio">
                    Para redefinir a senha de <strong><?= (int) $nRedefinir ?></strong> conta(s), digite
                    <strong><?= EmployeeAccess::REENVIO_CONFIRMACAO ?></strong>:
                </label>
                <div class="d-flex gap-2">
                    <input type="text" name="confirmacao" id="confirmacao-reenvio" class="form-control form-control-sm" style="max-width: 14rem"
                           autocomplete="off" required>
                    <button type="submit" class="btn btn-warning btn-sm"><i class="bi bi-key-fill me-1"></i>Reenviar a senha padrão</button>
                </div>
            </div>
        </form>
    <?php endif; ?>
<?php endif; ?>
