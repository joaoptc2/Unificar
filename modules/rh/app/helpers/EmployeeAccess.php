<?php
/**
 * EmployeeAccess — login padrão do funcionário no portal.
 *
 * Regra da plataforma: todo funcionário cadastrado recebe um usuário GLOBAL
 * com username = CPF (só dígitos), senha inicial = data de nascimento
 * (ddmmaaaa, troca obrigatória no primeiro acesso), e-mail = e-mail do
 * funcionário (ou {cpf}@sem-email.local quando vazio/duplicado) e o preset
 * de micropermissões "funcionario" do manifesto. O vínculo usuário ↔
 * funcionário fica em rh_user_profile.
 *
 * Usado pelo cadastro (EmployeeController), pela ficha (criar acesso /
 * redefinir senha / vincular usuário existente) e pela aba "Acessos dos
 * funcionários" da Administração central.
 */
class EmployeeAccess
{
    public const NO_EMAIL_DOMAIN = '@sem-email.local';

    /** Senha inicial padrão: data de nascimento em ddmmaaaa. */
    public static function defaultPassword(array $employee): string
    {
        $ts = strtotime((string)($employee['birth_date'] ?? ''));
        return $ts ? date('dmY', $ts) : Sanitize::cpf($employee['cpf'] ?? '');
    }

    /** Username padrão: CPF só dígitos. */
    public static function defaultUsername(array $employee): string
    {
        return Sanitize::cpf($employee['cpf'] ?? '');
    }

    /** true quando o e-mail é o placeholder gerado (não deve receber e-mails). */
    public static function isPlaceholderEmail(?string $email): bool
    {
        return $email === null || $email === '' || str_ends_with(mb_strtolower($email), self::NO_EMAIL_DOMAIN);
    }

    /** Usuário vinculado ao funcionário (rh_user_profile.employee_id) ou null. */
    public static function linkedUser(int $employeeId): ?array
    {
        return Core\DB::queryOne(
            'SELECT u.id, u.name, u.username, u.email, u.active, u.is_admin, u.last_login_at, u.force_password_change,
                    p.department_id
             FROM rh_user_profile p
             JOIN users u ON u.id = p.user_id
             WHERE p.employee_id = ?',
            [$employeeId]
        );
    }

    /**
     * Usuários ativos ainda sem vínculo com funcionário (para o select
     * "vincular a usuário existente" da ficha).
     */
    public static function unlinkedUsers(): array
    {
        return Core\DB::query(
            'SELECT u.id, u.name, u.username, u.email
             FROM users u
             LEFT JOIN rh_user_profile p ON p.user_id = u.id
             WHERE u.active = 1 AND (p.user_id IS NULL OR p.employee_id IS NULL)
             ORDER BY u.name'
        );
    }

    /**
     * Garante o acesso padrão do funcionário:
     *  - já vinculado → nada a fazer;
     *  - existe usuário com username = CPF → apenas vincula (senha intacta),
     *    se for uma conta do PORTAL (com senha própria, sem vínculo com o
     *    Moodle); conta que veio do Moodle ou sem senha do portal é recusada
     *    (ver contaQueNaoProvaIdentidade);
     *  - senão cria o usuário global com a senha padrão.
     *
     * @return array{status: 'exists'|'linked'|'created'|'error', user_id: int, username: string, password: ?string, message: string}
     */
    public static function ensure(array $employee, ?int $by): array
    {
        $employeeId = (int)$employee['id'];
        $cpf        = self::defaultUsername($employee);
        if (!Sanitize::isValidCpf($cpf)) {
            return ['status' => 'error', 'user_id' => 0, 'username' => $cpf, 'password' => null,
                    'message' => 'CPF inválido (' . ($cpf !== '' ? Sanitize::formatCpf($cpf) : 'vazio') . ') — acesso não criado. Corrija o CPF na ficha do funcionário.'];
        }

        $linked = self::linkedUser($employeeId);
        if ($linked) {
            return ['status' => 'exists', 'user_id' => (int)$linked['id'], 'username' => (string)$linked['username'],
                    'password' => null, 'message' => 'O funcionário já possui acesso (login ' . $linked['username'] . ').'];
        }

        $existing = Core\DB::queryOne(
            'SELECT id, username, moodle_user_id, auth_source, password_hash IS NULL AS sem_senha
             FROM users WHERE username = ? LIMIT 1',
            [$cpf]
        );
        if ($existing) {
            $other = Core\DB::queryOne('SELECT employee_id FROM rh_user_profile WHERE user_id = ? AND employee_id IS NOT NULL AND employee_id <> ?',
                [(int)$existing['id'], $employeeId]);
            if ($other) {
                return ['status' => 'error', 'user_id' => (int)$existing['id'], 'username' => $cpf, 'password' => null,
                        'message' => 'Já existe um usuário com o CPF ' . Sanitize::formatCpf($cpf) . ' vinculado a outro funcionário — acesso não criado.'];
            }
            $motivo = self::contaQueNaoProvaIdentidade($existing);
            if ($motivo !== null) {
                // Só ids e o motivo (LGPD): nada de nome, CPF ou e-mail no registro.
                Core\Audit::log('employee_access.link_refused', 'users', (string)$existing['id'],
                    ['employee_id' => $employeeId, 'motivo' => $motivo], $by, 'rh');
                return ['status' => 'error', 'user_id' => (int)$existing['id'], 'username' => $cpf, 'password' => null,
                        'message' => 'Já existe um usuário com o CPF ' . Sanitize::formatCpf($cpf) . ', '
                                   . ($motivo === 'conta_sem_senha_do_portal' ? 'sem senha do portal' : 'criado pelo login do Moodle')
                                   . ', e ele NÃO foi vinculado ao funcionário: qualquer pessoa pode ter criado essa conta. '
                                   . 'Confira com o funcionário se a conta é dele (nome e e-mail em Administração > Usuários) e, '
                                   . 'se for, vincule pela ficha do funcionário ("Vincular usuário existente").'];
            }
            self::link($employeeId, (int)$existing['id'], $employee['department_id'] ?? null, $by);
            Core\Audit::log('employee_access.link', 'users', (string)$existing['id'], ['employee_id' => $employeeId, 'origem' => 'cpf'], $by, 'rh');
            return ['status' => 'linked', 'user_id' => (int)$existing['id'], 'username' => $cpf, 'password' => null,
                    'message' => 'Já existia um usuário com o CPF ' . Sanitize::formatCpf($cpf) . ' — vinculado ao funcionário (senha mantida).'];
        }

        // O CPF (o login novo) não pode ser o e-mail de outra conta: o mesmo
        // texto de login casaria com duas contas.
        $cruzado = Core\DB::queryOne('SELECT id FROM users WHERE email = ? LIMIT 1', [$cpf]);
        if ($cruzado) {
            return ['status' => 'error', 'user_id' => (int)$cruzado['id'], 'username' => $cpf, 'password' => null,
                    'message' => 'Já existe um usuário cujo e-mail é o CPF ' . Sanitize::formatCpf($cpf) . ' — acesso não criado. Corrija o e-mail daquele usuário na administração.'];
        }

        $password = self::defaultPassword($employee);
        $email    = self::availableEmail((string)($employee['email'] ?? ''), $cpf);

        Core\DB::execute(
            'INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
             VALUES (?, ?, ?, ?, 0, 1, 1)',
            [(string)$employee['full_name'], $cpf, $email, password_hash($password, PASSWORD_BCRYPT, ['cost' => 12])]
        );
        $userId = Core\DB::lastId();
        Core\Auth::stampPwdChange((int) $userId);

        self::link($employeeId, $userId, $employee['department_id'] ?? null, $by);
        Core\Audit::log('employee_access.create', 'users', (string)$userId, ['employee_id' => $employeeId], $by, 'rh');

        return ['status' => 'created', 'user_id' => $userId, 'username' => $cpf, 'password' => $password,
                'message' => 'Acesso criado: login ' . Sanitize::formatCpf($cpf) . ' / senha inicial ' . $password . ' (troca obrigatória no primeiro acesso).'];
    }

    /**
     * A conta com username = CPF NÃO prova que é do funcionário? Devolve o
     * motivo, ou null quando é uma conta do portal (com senha própria e sem
     * vínculo com o Moodle), que continua sendo vinculada sozinha.
     *
     * Quem decide o nome de usuário no Moodle é quem se cadastra lá (com o
     * autocadastro por e-mail, qualquer pessoa). Alguém criava no Moodle um
     * usuário igual ao CPF de um funcionário ainda sem acesso, entrava no
     * portal pelo Moodle (o que cria a conta local com username = CPF, sem
     * senha) e, quando o RH cadastrava o funcionário, esta função vinculava a
     * conta dele ao funcionário ("senha mantida"): o Meu espaço, as vacinas e
     * as solicitações do funcionário passavam a quem tinha a senha do Moodle,
     * e a redefinição de senha pelo RH não desfazia nada. O L6 fechava só a
     * ordem inversa (conta do portal primeiro, Moodle depois).
     */
    private static function contaQueNaoProvaIdentidade(array $conta): ?string
    {
        if (!empty($conta['moodle_user_id']) || (string)($conta['auth_source'] ?? '') === 'moodle') {
            return 'conta_do_moodle';
        }
        if (!empty($conta['sem_senha'])) {
            return 'conta_sem_senha_do_portal';
        }
        return null;
    }

    /**
     * Redefine a senha do usuário vinculado para a padrão (nascimento
     * ddmmaaaa) e obriga a troca no próximo login.
     */
    public static function resetPassword(array $employee, ?int $by): ?string
    {
        $linked = self::linkedUser((int)$employee['id']);
        if (!$linked) {
            return null;
        }
        $password = self::defaultPassword($employee);
        self::gravarSenhaPadrao((int) $linked['id'], (int) $employee['id'],
            password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]), $by);
        return $password;
    }

    /**
     * Grava o hash da senha padrão, obriga a troca no próximo login, carimba a
     * troca de senha (derruba as sessões abertas da conta) e audita
     * employee_access.reset — só ids. A redefinição de UMA pessoa (ficha e aba
     * "Acessos") reativa a conta, como sempre fez; a em massa só grava em conta
     * ativa e não administradora (defesa a mais: o plano já as deixou de fora).
     */
    private static function gravarSenhaPadrao(int $userId, int $employeeId, string $hash, ?int $by, bool $emMassa = false): bool
    {
        if ($emMassa) {
            $n = Core\DB::execute(
                'UPDATE users SET password_hash = ?, force_password_change = 1 WHERE id = ? AND active = 1 AND is_admin = 0',
                [$hash, $userId]
            );
            if ($n !== 1) {
                return false;
            }
        } else {
            Core\DB::execute(
                'UPDATE users SET password_hash = ?, force_password_change = 1, active = 1 WHERE id = ?',
                [$hash, $userId]
            );
        }
        Core\Auth::stampPwdChange($userId);
        $detalhes = ['employee_id' => $employeeId];
        if ($emMassa) {
            $detalhes['origem'] = 'reenvio_em_massa';
        }
        Core\Audit::log('employee_access.reset', 'users', (string) $userId, $detalhes, $by, 'rh');
        return true;
    }

    // ------------------------------------------------------------------
    // Reenvio em massa da senha padrão (decisão do dono sobre o resíduo do
    // L10, docs/correcoes-login-producao.md §5): login = CPF, senha =
    // nascimento ddmmaaaa, troca obrigatória. A MESMA regra serve a aba
    // "Acessos dos funcionários" e scripts/senhas-reenviar.php.
    // ------------------------------------------------------------------

    /** Texto que a pessoa digita para confirmar o reenvio na tela. */
    public const REENVIO_CONFIRMACAO = 'REENVIAR';

    /** A tela redefine até este número de contas de uma vez (bcrypt ~0,2-0,3 s cada, teto de 300 s do PHP-FPM); acima, o script. */
    public const REENVIO_LIMITE_TELA = 800;

    /**
     * Por que uma conta vinculada a funcionário fica fora do reenvio, na
     * ordem em que a regra confere (a primeira que vale é o motivo).
     */
    public const REENVIO_MOTIVOS = [
        'ja_custo_12'            => 'Senha já gravada com custo 12, o do formato atual (entram só com "todas as contas")',
        'administrador'          => 'Administradores globais (trocam a própria senha: senha de administrador não pode ser a data de nascimento)',
        'conta_anonimizada'      => 'Contas anonimizadas pela LGPD',
        'conta_inativa'          => 'Contas desativadas',
        'funcionario_desligado'  => 'Funcionário desligado',
        'funcionario_afastado'   => 'Funcionário afastado (redefinir na ficha quando voltar)',
        'conta_so_moodle'        => 'Conta só do Moodle, sem senha do portal',
        'login_diferente_do_cpf' => 'Login diferente do CPF do funcionário (redefinir na ficha e avisar qual é o login)',
        'sem_nascimento_valido'  => 'Sem data de nascimento válida (corrigir o cadastro e redefinir na ficha)',
    ];

    /**
     * Prefixos de bcrypt de custo 12. O sistema grava "$2y$12$"; "$2a$12$" e
     * "$2b$12$" (contas migradas de outros sistemas) são o mesmo algoritmo e
     * o mesmo custo: a senha errada leva o mesmo tempo, sem o resíduo do L10.
     * Por isso ficam fora do escopo padrão, como as "$2y$12$" (o login certo
     * ainda os regrava como "$2y$12$", password_needs_rehash). Bloco 7b de
     * sql/consultas/login-producao.sql: a mesma lista.
     */
    public const REENVIO_PREFIXOS_CUSTO_12 = ['$2y$12$', '$2a$12$', '$2b$12$'];

    /** "LEFT(coluna, 7) IN (...)" com REENVIO_PREFIXOS_CUSTO_12 (valores fixos do código, não da entrada). */
    private static function sqlCusto12(string $coluna): string
    {
        return 'LEFT(' . $coluna . ", 7) IN ('" . implode("', '", self::REENVIO_PREFIXOS_CUSTO_12) . "')";
    }

    /**
     * Data de nascimento que serve de senha em massa: data de calendário
     * (aaaa-mm-dd) entre 100 e 14 anos antes de hoje. Fora disso é erro de
     * cadastro (0000-00-00, 1900-01-01 de preenchimento, a data de admissão
     * no lugar da de nascimento...): a pessoa não saberia a própria senha, e
     * o CPF (o que defaultPassword() usaria) não pode virar senha em massa.
     *
     * Os limites são meses de CALENDÁRIO (Core\Datas::somarMeses, a regra do
     * D1): em 29/02/2028 o de 14 anos é 28/02/2014. O "-14 years" do
     * DateTime dava 01/03/2014 e, por um dia, aceitava quem nasceu em
     * 01/03/2014 (13 anos). $hoje ('aaaa-mm-dd', padrão: hoje no fuso do app)
     * inválido → false (ninguém entra).
     */
    public static function nascimentoValido(?string $data, ?string $hoje = null): bool
    {
        $data = (string) $data;
        $iso  = Sanitize::date($data);
        if ($iso === null || $iso !== $data) {
            return false;
        }
        $hoje   = $hoje ?? date('Y-m-d');
        $minimo = Core\Datas::somarMeses($hoje, -100 * 12);
        $maximo = Core\Datas::somarMeses($hoje, -14 * 12);
        return $minimo !== null && $maximo !== null && $iso >= $minimo && $iso <= $maximo;
    }

    /**
     * Motivo pelo qual a conta fica FORA do reenvio, ou null quando ela é
     * redefinida. $c é uma linha de contasParaReenvio() (senha: 'sem_senha',
     * 'custo_12' ou 'outro' — o hash nunca sai do banco). Escopo padrão
     * ($todos = false): só quem tem hash que não é bcrypt de custo 12 (o
     * resíduo do L10; "$2y$", "$2a$" ou "$2b$", REENVIO_PREFIXOS_CUSTO_12)
     * ou não tem senha local; com $todos, todas.
     */
    public static function motivoForaDoReenvio(array $c, bool $todos, ?string $hoje = null): ?string
    {
        $senha = (string) ($c['senha'] ?? '');
        if (!$todos && $senha === 'custo_12') {
            return 'ja_custo_12';
        }
        if ((int) ($c['is_admin'] ?? 0) !== 0) {
            return 'administrador';
        }
        if (!empty($c['anonymized_at']) || str_starts_with((string) ($c['username'] ?? ''), 'anon_')) {
            return 'conta_anonimizada';
        }
        if ((int) ($c['active'] ?? 0) !== 1) {
            return 'conta_inativa';
        }
        $status = (string) ($c['status'] ?? '');
        if ($status !== 'ativo') {
            return $status === 'afastado' ? 'funcionario_afastado' : 'funcionario_desligado';
        }
        if ($senha === 'sem_senha' && (!empty($c['moodle_user_id']) || (string) ($c['auth_source'] ?? '') === 'moodle')) {
            return 'conta_so_moodle';
        }
        $cpf = Sanitize::cpf((string) ($c['cpf'] ?? ''));
        if (strlen($cpf) !== 11 || (string) ($c['username'] ?? '') !== $cpf) {
            return 'login_diferente_do_cpf';
        }
        if (!self::nascimentoValido($c['birth_date'] ?? null, $hoje)) {
            return 'sem_nascimento_valido';
        }
        return null;
    }

    /** Contas vinculadas a funcionário, com o que a regra do reenvio precisa (sem o hash). */
    private static function contasParaReenvio(bool $travar): array
    {
        return Core\DB::query(
            "SELECT u.id AS user_id, u.username, u.is_admin, u.active, u.auth_source, u.moodle_user_id,
                    CASE WHEN u.password_hash IS NULL OR u.password_hash = '' THEN 'sem_senha'
                         WHEN " . self::sqlCusto12('u.password_hash') . " THEN 'custo_12'
                         ELSE 'outro' END AS senha,
                    e.id AS employee_id, e.full_name, e.cpf, e.birth_date, e.status, e.anonymized_at,
                    e.department_id
             FROM rh_user_profile p
             JOIN users u ON u.id = p.user_id
             JOIN rh_employees e ON e.id = p.employee_id
             ORDER BY e.full_name, u.id" . ($travar ? ' FOR UPDATE' : '')
        );
    }

    /**
     * O que o reenvio faria agora, sem gravar nada.
     *
     * @return array{todos: bool, redefinir: list<array>, fora: array<string, list<array>>, sem_vinculo_formato_antigo: int}
     *   redefinir/fora: linhas de contasParaReenvio() (com nome e CPF — só
     *   para a tela de quem tem a permissão; o script imprime só os ids);
     *   fora: por motivo, na ordem de REENVIO_MOTIVOS, só os que têm contas;
     *   sem_vinculo_formato_antigo: contas SEM funcionário vinculado com hash
     *   que não é de custo 12 (o resíduo do L10 que o reenvio não alcança).
     */
    public static function planoReenvio(bool $todos, bool $travar = false, ?string $hoje = null): array
    {
        $redefinir = [];
        $fora = array_fill_keys(array_keys(self::REENVIO_MOTIVOS), []);
        foreach (self::contasParaReenvio($travar) as $c) {
            $motivo = self::motivoForaDoReenvio($c, $todos, $hoje);
            if ($motivo === null) {
                $redefinir[] = $c;
            } else {
                $fora[$motivo][] = $c;
            }
        }
        $semVinculo = Core\DB::queryOne(
            "SELECT COUNT(*) AS n FROM users u
             LEFT JOIN rh_user_profile p ON p.user_id = u.id AND p.employee_id IS NOT NULL
             WHERE p.user_id IS NULL AND u.password_hash IS NOT NULL AND u.password_hash <> ''
               AND NOT " . self::sqlCusto12('u.password_hash')
        );
        return [
            'todos'     => $todos,
            'redefinir' => $redefinir,
            'fora'      => array_filter($fora),
            'sem_vinculo_formato_antigo' => (int) ($semVinculo['n'] ?? 0),
        ];
    }

    /**
     * Reenvia a senha padrão às contas do plano, numa transação: ou todas, ou
     * nenhuma. Os hashes (a parte lenta: bcrypt de custo 12) são calculados
     * ANTES de abrir a transação; dentro dela o plano é refeito com as linhas
     * travadas (FOR UPDATE) e só recebe o hash quem continua elegível com a
     * mesma data de nascimento — quem entrou no plano no meio do caminho tem o
     * hash calculado ali. Uma trava do banco (GET_LOCK) impede dois reenvios
     * ao mesmo tempo (tela e script, ou duas abas).
     *
     * Cada conta: employee_access.reset (com origem 'reenvio_em_massa'), a
     * troca de senha carimbada e as sessões derrubadas, como na redefinição
     * de uma pessoa. No fim, employee_access.reset_bulk só com contagens.
     *
     * @param ?int $esperado quantas contas a pessoa viu na tela antes de
     *   confirmar (null = não conferir, o script); diferente → 'mudou'
     * @return array{redefinidas: int, fora: array<string, int>, todos: bool, propria_conta: bool}
     *   propria_conta: a conta de $by (quem executou) estava entre as
     *   redefinidas (operador do RH vinculado a funcionário, em geral no
     *   escopo "todas as contas")
     * @throws ReenvioSenhaRecusado 'em_andamento' (outro reenvio rodando) ou
     *   'mudou', antes de gravar qualquer coisa
     * @throws Throwable qualquer outra falha (do banco, em geral PDOException),
     *   com a transação desfeita: nenhuma conta foi alterada. Depois do COMMIT
     *   nada mais lança (a trava é solta em silêncio; se a conexão caiu, o
     *   banco já a soltou), para quem chama nunca dizer "nada foi gravado"
     *   sobre um reenvio que gravou.
     */
    public static function reenviarSenhaPadrao(bool $todos, ?int $by, ?int $esperado = null, string $origem = 'tela'): array
    {
        // A trava do MariaDB vale para o servidor inteiro: o nome leva o banco.
        $nomeTrava = 'unificar.reenvio_senha.' . md5((string) (Core\DB::queryOne('SELECT DATABASE() AS b')['b'] ?? ''));
        $trava = Core\DB::queryOne('SELECT GET_LOCK(?, 0) AS ok', [$nomeTrava]);
        if ((int) ($trava['ok'] ?? 0) !== 1) {
            throw new ReenvioSenhaRecusado(ReenvioSenhaRecusado::EM_ANDAMENTO);
        }
        try {
            $plano = self::planoReenvio($todos);
            if ($esperado !== null && count($plano['redefinir']) !== $esperado) {
                throw new ReenvioSenhaRecusado(ReenvioSenhaRecusado::MUDOU);
            }
            $hashes = [];
            foreach ($plano['redefinir'] as $c) {
                $hashes[(int) $c['user_id']] = self::hashDoReenvio($c);
            }
            return Core\DB::transaction(function () use ($todos, $by, $hashes, $origem): array {
                $plano = self::planoReenvio($todos, true);
                $n = 0;
                $propria = false;
                foreach ($plano['redefinir'] as $c) {
                    $h = $hashes[(int) $c['user_id']] ?? null;
                    if ($h === null || $h['employee_id'] !== (int) $c['employee_id'] || $h['birth_date'] !== (string) $c['birth_date']) {
                        $h = self::hashDoReenvio($c);
                    }
                    if (self::gravarSenhaPadrao((int) $c['user_id'], (int) $c['employee_id'], $h['hash'], $by, true)) {
                        $n++;
                        $propria = $propria || ($by !== null && (int) $c['user_id'] === $by);
                    }
                }
                $fora = array_map('count', $plano['fora']);
                Core\Audit::log('employee_access.reset_bulk', 'users', null, [
                    'escopo'      => $todos ? 'todos' : 'padrao',
                    'redefinidas' => $n,
                    'fora'        => $fora,
                    'origem'      => $origem,
                ], $by, 'rh');
                return ['redefinidas' => $n, 'fora' => $fora, 'todos' => $todos, 'propria_conta' => $propria];
            });
        } finally {
            try {
                Core\DB::queryOne('SELECT RELEASE_LOCK(?) AS ok', [$nomeTrava]);
            } catch (Throwable) {
                // conexão perdida: o banco solta a trava junto com a conexão
            }
        }
    }

    /**
     * Resumo de uma falha do reenvio para o log, SEM dados: a classe, o
     * SQLSTATE e o código do banco (de PDOException) e onde foi lançada. Nunca
     * a mensagem: a do banco pode trazer valores da linha (ex.: "Duplicate
     * entry '<CPF>'") ou o texto de um gatilho.
     */
    public static function resumoDaFalha(Throwable $e): string
    {
        $r = get_class($e);
        if ($e instanceof PDOException) {
            $estado = (string) ($e->errorInfo[0] ?? $e->getCode());
            if (preg_match('/^[0-9A-Z]{5}$/', $estado)) {
                $r .= ' SQLSTATE ' . $estado;
            }
            if (isset($e->errorInfo[1]) && is_int($e->errorInfo[1])) {
                $r .= ' (erro ' . $e->errorInfo[1] . ')';
            }
        }
        $base = defined('BASE_PATH') ? rtrim((string) BASE_PATH, '/') . '/' : '';
        $relativo = static fn (string $f): string => ($base !== '/' && str_starts_with($f, $base)) ? substr($f, strlen($base)) : $f;
        $r .= ' em ' . $relativo($e->getFile()) . ':' . $e->getLine();
        // Erro do banco nasce em core/src/DB.php: aponta também a linha do RH.
        if (!str_contains($e->getFile(), '/modules/')) {
            foreach ($e->getTrace() as $quadro) {
                if (isset($quadro['file'], $quadro['line']) && str_contains($quadro['file'], '/modules/')) {
                    $r .= ' (via ' . $relativo($quadro['file']) . ':' . $quadro['line'] . ')';
                    break;
                }
            }
        }
        return $r;
    }

    /**
     * Hash da senha padrão da conta (defaultPassword: a data de nascimento,
     * que o plano já conferiu com nascimentoValido — nunca o CPF).
     * @return array{employee_id: int, birth_date: string, hash: string}
     */
    private static function hashDoReenvio(array $c): array
    {
        return [
            'employee_id' => (int) $c['employee_id'],
            'birth_date'  => (string) $c['birth_date'],
            'hash'        => password_hash(self::defaultPassword($c), PASSWORD_BCRYPT, ['cost' => 12]),
        ];
    }

    /**
     * Vincula (ou re-vincula) um usuário ao funcionário e garante as
     * micropermissões do preset "funcionario" (mescladas às existentes).
     */
    public static function link(int $employeeId, int $userId, $departmentId, ?int $by): void
    {
        $departmentId = (int)$departmentId ?: null;
        // Libera o funcionário de qualquer outro usuário (chave única).
        Core\DB::execute('UPDATE rh_user_profile SET employee_id = NULL WHERE employee_id = ? AND user_id <> ?', [$employeeId, $userId]);
        Core\DB::execute(
            'INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id), department_id = VALUES(department_id)',
            [$userId, $employeeId, $departmentId]
        );
        self::grantPreset($userId, $by);
    }

    /**
     * Vincula o funcionário a um usuário global já existente (escolhido na
     * ficha). Recusa usuários já vinculados a outro funcionário.
     *
     * @return array{ok: bool, message: string}
     */
    public static function linkExisting(array $employee, int $userId, ?int $by): array
    {
        $employeeId = (int)$employee['id'];
        if ($userId <= 0) {
            return ['ok' => false, 'message' => 'Selecione o usuário a vincular.'];
        }
        if (self::linkedUser($employeeId)) {
            return ['ok' => false, 'message' => 'O funcionário já possui um usuário vinculado.'];
        }
        $user = Core\DB::queryOne('SELECT id, name, username FROM users WHERE id = ?', [$userId]);
        if (!$user) {
            return ['ok' => false, 'message' => 'Usuário não encontrado.'];
        }
        $other = Core\DB::queryOne('SELECT employee_id FROM rh_user_profile WHERE user_id = ? AND employee_id IS NOT NULL', [$userId]);
        if ($other) {
            return ['ok' => false, 'message' => 'Este usuário já está vinculado a outro funcionário.'];
        }
        self::link($employeeId, $userId, $employee['department_id'] ?? null, $by);
        Core\Audit::log('employee_access.link', 'users', (string)$userId, ['employee_id' => $employeeId], $by, 'rh');
        return ['ok' => true, 'message' => 'Usuário ' . $user['name'] . ' (' . $user['username'] . ') vinculado ao funcionário.'];
    }

    /** Mantém rh_user_profile.department_id igual ao departamento do funcionário. */
    public static function syncDepartment(int $employeeId, ?int $departmentId): void
    {
        Core\DB::execute('UPDATE rh_user_profile SET department_id = ? WHERE employee_id = ?', [$departmentId, $employeeId]);
    }

    /**
     * Departamento efetivo do usuário (o do funcionário vinculado; senão o
     * gravado em rh_user_profile). null = sem departamento.
     */
    public static function departmentOf(?int $userId): ?int
    {
        if (!$userId) {
            return null;
        }
        $row = Core\DB::queryOne(
            'SELECT p.department_id, e.department_id AS emp_dept
             FROM rh_user_profile p LEFT JOIN rh_employees e ON e.id = p.employee_id
             WHERE p.user_id = ?',
            [$userId]
        );
        $d = (int)($row['emp_dept'] ?? $row['department_id'] ?? 0);
        return $d ?: null;
    }

    /**
     * Desativa (ou reativa) o usuário vinculado ao funcionário — usado no
     * desligamento e na anonimização. Administradores globais não são
     * desativados automaticamente (evita bloquear a administração).
     * @return string|null mensagem para a flash (null = nada feito)
     */
    public static function setLinkedUserActive(int $employeeId, bool $active, ?int $by): ?string
    {
        $linked = self::linkedUser($employeeId);
        if (!$linked || (int)$linked['active'] === (int)$active) {
            return null;
        }
        if (!empty($linked['is_admin']) && !$active) {
            return 'O usuário vinculado (' . $linked['username'] . ') é administrador global e NÃO foi desativado automaticamente — revise na administração central.';
        }
        Core\DB::execute('UPDATE users SET active = ? WHERE id = ?', [$active ? 1 : 0, (int)$linked['id']]);
        Core\Audit::log($active ? 'employee_access.activate' : 'employee_access.deactivate', 'users', (string)$linked['id'], ['employee_id' => $employeeId], $by, 'rh');
        return $active
            ? 'Acesso ao sistema do usuário ' . $linked['username'] . ' reativado.'
            : 'Acesso ao sistema do usuário ' . $linked['username'] . ' desativado.';
    }

    /**
     * Mantém o login (username = CPF) sincronizado quando o CPF do
     * funcionário muda. Só altera se o username atual era o CPF antigo.
     * @return string|null mensagem para a flash (null = nada feito)
     */
    public static function syncUsername(int $employeeId, string $oldCpf, string $newCpf, ?int $by): ?string
    {
        $oldCpf = Sanitize::cpf($oldCpf);
        $newCpf = Sanitize::cpf($newCpf);
        if ($oldCpf === $newCpf || strlen($newCpf) !== 11) {
            return null;
        }
        $linked = self::linkedUser($employeeId);
        if (!$linked || (string)$linked['username'] !== $oldCpf) {
            return null;
        }
        // Cruzado também: o CPF novo não pode ser o usuário nem o e-mail de outra conta.
        $dup = Core\DB::queryOne('SELECT id FROM users WHERE (username = ? OR email = ?) AND id <> ? LIMIT 1', [$newCpf, $newCpf, (int)$linked['id']]);
        if ($dup) {
            return 'O login do usuário vinculado NÃO foi alterado para o novo CPF: já existe outro usuário com o login ou o e-mail ' . Sanitize::formatCpf($newCpf) . '.';
        }
        Core\DB::execute('UPDATE users SET username = ? WHERE id = ?', [$newCpf, (int)$linked['id']]);
        // Só ids e o nome do campo (LGPD): o CPF antigo e o novo iam para a auditoria.
        Core\Audit::log('employee_access.rename', 'users', (string)$linked['id'], ['employee_id' => $employeeId, 'campos' => ['username']], $by, 'rh');
        return 'Login do usuário vinculado atualizado para o novo CPF (' . Sanitize::formatCpf($newCpf) . ').';
    }

    /** ID do funcionário vinculado ao usuário logado (0 se não houver). */
    public static function employeeIdOf(?int $userId): int
    {
        if (!$userId) {
            return 0;
        }
        $row = Core\DB::queryOne('SELECT employee_id FROM rh_user_profile WHERE user_id = ?', [$userId]);
        return (int)($row['employee_id'] ?? 0);
    }

    /** Aplica o preset "funcionario" do manifesto (união com o que o usuário já tem). */
    public static function grantPreset(int $userId, ?int $by): void
    {
        $manifest = Core\Modules::manifest('rh') ?? [];
        $keys     = (array)($manifest['presets']['funcionario']['keys'] ?? ['my.view']);
        $preset   = Core\Perms::expand('rh', $keys);

        $row = Core\DB::queryOne('SELECT is_admin FROM users WHERE id = ?', [$userId]);
        if (!empty($row['is_admin'])) {
            return; // administradores globais já têm tudo
        }
        $current = array_keys(Core\Perms::effective($userId, 'rh'));
        Core\Perms::setUserGrants($userId, 'rh', array_values(array_unique(array_merge($current, $preset))), $by);
    }

    /** Lista de funcionários ativos com o usuário vinculado (ou NULL) — 1 query. */
    public static function overview(): array
    {
        return Core\DB::query(
            "SELECT e.id, e.full_name, e.cpf, e.birth_date, e.email, e.department_id, e.status,
                    d.name AS department_name,
                    u.id AS user_id, u.username, u.email AS user_email, u.active AS user_active,
                    u.last_login_at, u.force_password_change
             FROM rh_employees e
             LEFT JOIN rh_departments d ON d.id = e.department_id
             LEFT JOIN rh_user_profile p ON p.employee_id = e.id
             LEFT JOIN users u ON u.id = p.user_id
             WHERE e.status = 'ativo' AND e.anonymized_at IS NULL
             ORDER BY e.full_name"
        );
    }

    /**
     * E-mail válido e livre, senão o placeholder {cpf}@sem-email.local (ou
     * {cpf}.2@sem-email.local...: também livre como e-mail e como usuário de
     * outra conta — ver Core\Auth::emailSubstituto).
     */
    private static function availableEmail(string $email, string $cpf): string
    {
        $email = mb_strtolower(trim($email));
        if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) {
            // Cruzado também: o e-mail não pode ser o usuário de outra conta.
            $dup = Core\DB::queryOne('SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1', [$email, $email]);
            if (!$dup) {
                return $email;
            }
        }
        return Core\Auth::emailSubstituto($cpf, self::NO_EMAIL_DOMAIN);
    }
}
