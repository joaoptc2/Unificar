<?php
/**
 * EmployeeAccessController — aba "Acessos dos funcionários" da
 * Administração central (index.php?m=admin&a=module&slug=rh&tab=access).
 *
 * Lista os funcionários ativos com/sem usuário e permite criar o acesso
 * padrão (CPF / nascimento) individualmente ou para todos de uma vez,
 * redefinir a senha padrão de uma pessoa e reenviá-la em massa (reenvio /
 * reenviar). Servido por admin_panel.php.
 */
class EmployeeAccessController
{
    public function index(): void
    {
        core_require('employee_access.view');

        $rows = EmployeeAccess::overview();
        $withAccess = $without = 0;
        foreach ($rows as $r) {
            $r['user_id'] ? $withAccess++ : $without++;
        }

        $pageTitle = 'Acessos dos funcionários';
        $page = 'access';
        require __DIR__ . '/../views/layout/header.php';
        require __DIR__ . '/../views/admin/access.php';
        require __DIR__ . '/../views/layout/footer.php';
    }

    /** Cria o acesso padrão de UM funcionário (POST). */
    public function ensure(): void
    {
        core_require('employee_access.manage');
        Csrf::check();

        $employee = Employee::find(Sanitize::int($_POST['id'] ?? 0));
        if (!$employee || !empty($employee['anonymized_at'])) {
            Session::flash('error', 'Funcionário não encontrado.');
            core_redirect(core_admin_url('rh', 'access'));
        }
        $r = EmployeeAccess::ensure($employee, Session::userId());
        Session::flash($r['status'] === 'error' ? 'error' : 'success', Sanitize::e($r['message']));
        core_redirect(core_admin_url('rh', 'access'));
    }

    /** Redefine a senha padrão de UM funcionário (POST). */
    public function reset(): void
    {
        core_require('employee_access.manage');
        Csrf::check();

        $employee = Employee::find(Sanitize::int($_POST['id'] ?? 0));
        if (!$employee) {
            Session::flash('error', 'Funcionário não encontrado.');
            core_redirect(core_admin_url('rh', 'access'));
        }
        $password = EmployeeAccess::resetPassword($employee, Session::userId());
        if ($password === null) {
            Session::flash('error', 'O funcionário não possui acesso — crie o acesso primeiro.');
        } else {
            Session::flash('success', 'Senha de ' . Sanitize::e($employee['full_name']) . ' redefinida para <code>' . Sanitize::e($password) . '</code> (troca obrigatória no próximo login).');
        }
        core_redirect(core_admin_url('rh', 'access'));
    }

    /** Cria o acesso padrão para TODOS os funcionários ativos sem usuário (POST). */
    public function create_all(): void
    {
        core_require('employee_access.manage');
        Csrf::check();

        $created = $linked = $errors = 0;
        $messages = [];
        foreach (EmployeeAccess::overview() as $row) {
            if ($row['user_id']) {
                continue;
            }
            $r = EmployeeAccess::ensure($row, Session::userId());
            if ($r['status'] === 'created') {
                $created++;
            } elseif ($r['status'] === 'linked') {
                $linked++;
            } elseif ($r['status'] === 'error') {
                $errors++;
                if (count($messages) < 5) {
                    $messages[] = $row['full_name'] . ': ' . $r['message'];
                }
            }
        }
        AuditLog::log('employee_access.create_all', 'users', null, null, ['created' => $created, 'linked' => $linked, 'errors' => $errors]);

        $msg = "Acessos criados: {$created}. Usuários existentes vinculados: {$linked}.";
        if ($errors) {
            $msg .= " Falhas: {$errors}.";
            Session::flash('error', Sanitize::e(implode(' | ', $messages)));
        }
        Session::flash('success', Sanitize::e($msg) . ($created ? ' Senha inicial = data de nascimento (ddmmaaaa), com troca obrigatória.' : ''));
        core_redirect(core_admin_url('rh', 'access'));
    }

    /**
     * Prévia do reenvio em massa da senha padrão (GET): quantas contas serão
     * redefinidas e quantas ficam de fora, por motivo. Os nomes (para avisar
     * as pessoas) e o formulário de confirmação só para quem pode executar.
     */
    public function reenvio(): void
    {
        core_require('employee_access.view');

        $todos = Sanitize::get('escopo', '') === 'todos';
        $plano = EmployeeAccess::planoReenvio($todos);
        $canManage = core_can('employee_access.manage');

        $pageTitle = 'Reenviar a senha padrão';
        $page = 'access';
        require __DIR__ . '/../views/layout/header.php';
        require __DIR__ . '/../views/admin/access_reenvio.php';
        require __DIR__ . '/../views/layout/footer.php';
    }

    /**
     * Reenvio em massa da senha padrão (POST, mesma permissão do "criar para
     * todos"). Exige a confirmação digitada e que a contagem não tenha mudado
     * desde a prévia; tudo numa transação (ou todas as contas, ou nenhuma).
     */
    public function reenviar(): void
    {
        core_require('employee_access.manage');
        Csrf::check();

        $todos = ($_POST['escopo'] ?? '') === 'todos';
        $volta = core_admin_url('rh', 'access', ['action' => 'reenvio'] + ($todos ? ['escopo' => 'todos'] : []));

        // Campo que não é texto (POST forjado com confirmacao[] ou esperado[])
        // vale como inválido, sem converter array em string (o aviso do PHP).
        $confirmacao = is_string($_POST['confirmacao'] ?? null) ? $_POST['confirmacao'] : '';
        if (mb_strtoupper(trim($confirmacao)) !== EmployeeAccess::REENVIO_CONFIRMACAO) {
            Session::flash('error', 'Confirmação incorreta: digite ' . EmployeeAccess::REENVIO_CONFIRMACAO
                . ' para confirmar. Nenhuma senha foi alterada.');
            core_redirect($volta);
        }
        $esperado = is_string($_POST['esperado'] ?? null) && preg_match('/^\d+$/', $_POST['esperado'])
            ? (int) $_POST['esperado'] : -1;
        if ($esperado > EmployeeAccess::REENVIO_LIMITE_TELA) {
            Session::flash('error', 'São contas demais para redefinir pela tela de uma vez: use o script '
                . '<code>scripts/senhas-reenviar.php</code> (docs/correcoes-login-producao.md, §5). Nenhuma senha foi alterada.');
            core_redirect($volta);
        }

        // bcrypt de custo 12 em cada conta (~0,2-0,3 s): até o limite da tela
        // cabe no teto do PHP-FPM (300 s); quem fechar a aba não interrompe.
        set_time_limit(0);
        ignore_user_abort(true);
        try {
            $r = EmployeeAccess::reenviarSenhaPadrao($todos, Session::userId(), $esperado, 'tela');
        } catch (ReenvioSenhaRecusado $e) {
            Session::flash('error', $e->getMessage() === ReenvioSenhaRecusado::EM_ANDAMENTO
                ? 'Já há um reenvio da senha padrão em andamento. Aguarde terminar e confira de novo. Nenhuma senha foi alterada.'
                : 'A lista de contas mudou desde que a prévia foi aberta. Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.');
            core_redirect($volta);
        } catch (Throwable $e) {
            // Falha do banco (PDOException também é RuntimeException: por isso a
            // recusa prevista tem classe própria). A transação foi desfeita.
            // No log, só a classe, o SQLSTATE e o local: a mensagem do banco
            // pode trazer valores da linha.
            error_log('reenvio da senha padrão (tela) falhou, nada foi gravado: ' . EmployeeAccess::resumoDaFalha($e));
            Session::flash('error', 'Falha ao gravar: nenhuma senha foi alterada. O erro foi registrado no log do servidor '
                . '(php_errors.log); avise o suporte antes de tentar de novo.');
            core_redirect($volta);
        }

        if (!empty($r['propria_conta'])) {
            // A conta de quem executou estava na lista (operador do RH
            // vinculado a funcionário, em geral em "todas as contas"). Sem
            // isto, a troca de senha carimbada derrubava a sessão DELE no
            // redirecionamento: o aviso do resultado se perdia e a pessoa
            // não sabia que a própria senha passara a ser a data de
            // nascimento. A sessão continua (foi ela que redefiniu), e a
            // troca obrigatória pede a senha nova já na próxima tela.
            Core\Auth::refreshOwnPwdEpoch((int) Session::userId());
        }
        $fora = array_sum($r['fora']);
        Session::flash('success', 'Senha padrão reenviada: ' . (int) $r['redefinidas'] . ' conta(s) redefinida(s). '
            . 'Cada pessoa entra com o CPF e a data de nascimento (ddmmaaaa) e troca a senha no primeiro acesso; '
            . 'as sessões abertas dessas contas foram encerradas.'
            . ($fora ? ' Ficaram de fora: ' . (int) $fora . ' (veja os motivos em "Reenviar a senha padrão").' : '')
            . (!empty($r['propria_conta']) ? ' A sua conta também estava na lista: por isso o sistema pediu a sua senha nova.' : ''));
        core_redirect(core_admin_url('rh', 'access'));
    }
}
