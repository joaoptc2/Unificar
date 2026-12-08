<?php

declare(strict_types=1);

namespace Core;

/**
 * Autenticação única (SSO interno da plataforma).
 *
 * Ordem de autenticação:
 *  1. Usuário local (users.password_hash, bcrypt);
 *  2. Moodle (config moodle.enabled) — valida credenciais no Moodle e
 *     auto-provisiona/atualiza o usuário local.
 *
 * Variáveis de sessão definidas no login (superset usado pelos módulos):
 *  user_id, user_name, user_email, user_avatar, hospital_id, hospital_name,
 *  is_global_admin, login_time. is_global_admin é só uma cópia, atualizada
 *  a cada requisição por user(): quem decide é isGlobalAdmin(), pela linha
 *  de users relida do banco.
 */
final class Auth
{
    private static ?array $cachedUser = null;
    /** Cache por request: users.password_changed_at existe? (migração 019) */
    private static ?bool $pwdCol = null;

    /** Resposta única das recusas de login (L1, L2, L9, L10). */
    public const CREDENCIAIS_INVALIDAS = 'Credenciais inválidas.';

    /** Falhas na janela que travam a conta de primeiro acesso (força troca de senha). */
    private const TETO_PRIMEIRO_ACESSO = 3;

    /**
     * Hash bcrypt (custo 12, o de todas as senhas gravadas pelo sistema) de
     * um valor aleatório descartado. Conferir a senha contra ele gasta o
     * tempo de um bcrypt de verdade quando não há senha local para conferir:
     * responder mais rápido dizia, de fora, quais logins (CPFs) têm conta.
     */
    private const HASH_DESCARTAVEL = '$2y$12$98S.J.KE7PlsMNRIULo1oOSBq2WVycF6RiYMisv.39oIIQJbyQi6u';

    /** @return array{ok: bool, error?: string, user?: array} */
    public static function attempt(string $login, string $password): array
    {
        $login = trim($login);
        if ($login === '' || $password === '') {
            return ['ok' => false, 'error' => 'Informe usuário e senha.'];
        }

        // CPF digitado com pontuação → usuário é o CPF só com dígitos
        // (login padrão dos funcionários criados pelo módulo RH).
        if (preg_match('/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/', $login)) {
            $login = preg_replace('/\D/', '', $login);
        }

        // ':' não existe em CPF, e-mail nem nos usuários criados pelo sistema
        // (a tela de usuários recusa), e bytes que não são UTF-8 não existem
        // em conta nenhuma — gravá-los em login_attempts derrubava o login
        // com erro do banco (1366, HTTP 500). Recusa sem gravar nada. Quem
        // impede o texto digitado de cair numa chave interna é chaveDoTexto().
        if (str_contains($login, ':') || !mb_check_encoding($login, 'UTF-8')) {
            return ['ok' => false, 'error' => self::CREDENCIAIS_INVALIDAS];
        }

        // Se o e-mail de uma pessoa for o usuário de outra (o banco aceita: os
        // UNIQUE são separados, e as telas antigas não cruzavam), vale o
        // USUÁRIO — e não a linha que o otimizador devolver primeiro.
        $user = self::contaPeloLogin($login);

        // Um contador por CONTA: pelo texto digitado, o e-mail e o usuário da
        // mesma pessoa eram contadores separados (5 + 5 palpites por janela;
        // 3 + 3 na conta de primeiro acesso, cujo e-mail do RH é o previsível
        // "<cpf>@sem-email.local"). Login que não casa com nenhuma conta
        // conta pelo texto, com prefixo próprio (chaveDoTexto). A mesma chave
        // no app novo (TS).
        $chave  = $user ? 'conta:' . (int) $user['id'] : self::chaveDoTexto($login);
        $chaves = [$chave];

        // Com o Moodle ligado, o Moodle recebe o usuário como ele mesmo o lê
        // (MoodleAuth::usuarioDoMoodle: minúsculas, sem espaço, só
        // [-.@_a-z0-9]) e o palpite conta TAMBÉM na chave desse usuário: na
        // conta local que ele casa, ou em "login:<usuário do Moodle>". Com o
        // texto cru, "jsilva!", "j silva" ou "jsilva}" entravam no Moodle como
        // "jsilva", mas cada variante era uma chave nova aqui, e a conta já
        // vinculada abria a sessão mesmo com "conta:<id>" no limite. Sem conta
        // local pelo texto digitado, só a chave do Moodle conta (o passo local
        // não tem como acertar). A conta casada pelo usuário do Moodle é
        // também a que o vínculo automático considera (provisionFromMoodle):
        // "jsilvá" casa aqui com "jsilva" (a collation ignora o acento), mas o
        // Moodle autentica "jsilv".
        $loginMoodle     = null; // null: o Moodle não é consultado
        $existenteMoodle = $user;
        if (Config::get('moodle.enabled', false)) {
            $limpo = MoodleAuth::usuarioDoMoodle($login);
            if ($limpo !== '') {
                $loginMoodle     = $limpo;
                $existenteMoodle = $limpo === $login ? $user : self::contaPeloLogin($limpo);
                $chaveMoodle     = $existenteMoodle
                    ? 'conta:' . (int) $existenteMoodle['id']
                    : self::chaveDoTexto($limpo);
                if ($user === null) {
                    $chave = $chaveMoodle;
                }
                $chaves = array_values(array_unique([$chave, $chaveMoodle]));
            }
        }

        // A falha é gravada ANTES de conferir a senha e a contagem vem depois,
        // já com ela (RateLimit::reservar): conferindo antes e gravando depois,
        // 30 tentativas simultâneas passavam por uma contagem de 0 e 17 eram
        // conferidas. Chave (qualquer uma) ou IP no limite → recusa, sem
        // contar. A tentativa errada deixa a reserva como está: ela é a falha.
        $reserva = RateLimit::reservar($chaves);
        if ($reserva['bloqueado']) {
            return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
        }

        // Trava reforçada para contas de PRIMEIRO ACESSO (força troca de
        // senha). A senha inicial do funcionário é a data de nascimento
        // (ddmmaaaa, baixa entropia e às vezes conhecida). O limite comum
        // (5/15min) some no caso de um palpite certeiro; um teto estrito por
        // conta (3 falhas) encarece a tentativa remota de adivinhar a data.
        // O gate de force_password_change (index.php) completa a defesa:
        // mesmo autenticado, a conta só alcança a tela de troca de senha.
        //
        // A contagem roda para TODO login (é a da reserva) e a recusa é igual
        // à da senha errada, na mensagem e no tempo (um bcrypt e, com o
        // Moodle ligado, a ida ao Moodle): a mensagem própria, e a resposta
        // mais rápida, diziam que o login existe e ainda usa a senha inicial.
        // A orientação "procure o RH" é texto fixo da tela de login, igual
        // para todos. A reserva conta esta tentativa: mais de 3 = já havia 3.
        $primeiroAcessoBloqueado = ($reserva['falhas'][$chave] ?? 0) > self::TETO_PRIMEIRO_ACESSO;
        if ($user && (int) ($user['force_password_change'] ?? 0) === 1 && $primeiroAcessoBloqueado) {
            password_verify($password, self::HASH_DESCARTAVEL);
            self::igualarTempoDoMoodle($loginMoodle, $password);
            return ['ok' => false, 'error' => self::CREDENCIAIS_INVALIDAS];
        }

        // 1) Autenticação local. Sem senha local (login inexistente ou conta
        //    só do Moodle) confere contra o hash descartável, com o mesmo custo.
        $hashLocal = $user ? (string) ($user['password_hash'] ?? '') : '';
        $senhaConfere = password_verify($password, $hashLocal !== '' ? $hashLocal : self::HASH_DESCARTAVEL)
            && $hashLocal !== '';
        if ($user && $senhaConfere) {
            if (!(int) $user['active']) {
                // Mesma resposta da senha errada, também no tempo: "Usuário
                // desativado" só aparecia com a senha CERTA e a confirmava
                // (reaproveitável no Moodle, no e-mail ou numa reativação).
                self::igualarTempoDoMoodle($loginMoodle, $password);
                return ['ok' => false, 'error' => self::CREDENCIAIS_INVALIDAS];
            }
            self::regravarHashSeAntigo($user, $password);
            RateLimit::sucesso($reserva, $chave);
            self::establish($user);
            return ['ok' => true, 'user' => $user];
        }

        // 2) Moodle (auto-provisionamento)
        if ($loginMoodle !== null) {
            $moodle = MoodleAuth::attempt($loginMoodle, $password);
            $vinculado = $moodle['ok'] ? self::provisionFromMoodle($moodle['user'], $existenteMoodle) : null;
            if ($vinculado !== null) {
                if (!(int) $vinculado['active']) {
                    // Como a conta desativada local: mesma resposta, e a falha
                    // conta (antes este caminho nem registrava a tentativa).
                    return ['ok' => false, 'error' => self::CREDENCIAIS_INVALIDAS];
                }
                // O sucesso apaga as falhas da conta em que a pessoa ENTROU
                // (que pode não ser a casada pelo texto digitado).
                RateLimit::sucesso($reserva, 'conta:' . (int) $vinculado['id']);
                self::establish($vinculado);
                return ['ok' => true, 'user' => $vinculado];
            }
        }

        return ['ok' => false, 'error' => self::CREDENCIAIS_INVALIDAS];
    }

    /**
     * A conta que um texto de login casa: por e-mail ou usuário, e numa
     * colisão (o e-mail de uma pessoa é o usuário de outra) vale o USUÁRIO —
     * não a linha que o otimizador devolver primeiro (L5).
     */
    private static function contaPeloLogin(string $login): ?array
    {
        return DB::queryOne(
            'SELECT * FROM users WHERE (email = ? OR username = ?) ORDER BY (username = ?) DESC, id LIMIT 1',
            [$login, $login, $login]
        );
    }

    /**
     * Encontra (ou cria) a conta local de quem o Moodle acabou de autenticar.
     *
     * Usuário ou e-mail iguais NÃO provam que é a mesma pessoa: casar por eles
     * entregava a conta local (com as permissões dela) a quem tivesse no
     * Moodle o mesmo "jsilva", ao "admin" do Moodle (na conta "admin" do
     * portal) ou a uma conta com o e-mail de alguém — e o nome e o e-mail da
     * vítima eram trocados pelos do Moodle, o que mandava a redefinição de
     * senha para o atacante. Por isso:
     *  - conta já vinculada (moodle_user_id) → entra;
     *  - sem vínculo, o vínculo AUTOMÁTICO só vale para conta local SEM senha
     *    própria, sem outro moodle_user_id e ativa; qualquer outra é recusada
     *    (null), com registro na auditoria — o administrador é quem vincula;
     *  - nenhuma conta com esse usuário/e-mail → cria, como sempre;
     *  - nome e e-mail só são atualizados pelo Moodle em conta SEM senha local.
     *
     * @return array|null a linha de users em que a pessoa entra; null = recusado
     */
    private static function provisionFromMoodle(array $mUser, ?array $existing): ?array
    {
        $moodleId = (int) $mUser['id'];
        $mUsername = (string) ($mUser['username'] ?? '');
        $mEmail = (string) ($mUser['email'] ?? '');

        $local = DB::queryOne('SELECT * FROM users WHERE moodle_user_id = ? LIMIT 1', [$moodleId]);
        if ($local === null) {
            $casouPor = 'login';
            $candidato = $existing;
            if ($candidato === null) {
                // Cruzado (usuário de um = e-mail de outro também casa), sem
                // texto vazio (o e-mail só vem com o token admin do Moodle).
                $chaves = array_values(array_unique(array_filter([$mUsername, $mEmail], static fn ($v) => $v !== '')));
                if ($chaves !== []) {
                    $ph = implode(', ', array_fill(0, count($chaves), '?'));
                    $candidato = DB::queryOne(
                        "SELECT * FROM users WHERE username IN ($ph) OR email IN ($ph)
                         ORDER BY (username = ?) DESC, id LIMIT 1",
                        [...$chaves, ...$chaves, $mUsername]
                    );
                    $casouPor = $candidato !== null && (string) $candidato['username'] === $mUsername ? 'usuario' : 'email';
                }
            }
            if ($candidato !== null) {
                $motivo = match (true) {
                    ($candidato['password_hash'] ?? null) !== null => 'conta_com_senha_local',
                    !empty($candidato['moodle_user_id'])           => 'conta_com_outro_vinculo',
                    !(int) $candidato['active']                     => 'conta_inativa',
                    default                                         => null,
                };
                if ($motivo !== null) {
                    // Sem senha, token ou e-mail no registro: só os números e o motivo.
                    Audit::log('user.moodle_link_refused', 'users', (string) $candidato['id'],
                        ['moodle_user_id' => $moodleId, 'motivo' => $motivo, 'casou_por' => $casouPor], null);
                    return null;
                }
                // Conta local sem senha, sem vínculo e ativa (pré-cadastrada
                // para o Moodle): vincula, agora com registro.
                Audit::log('user.moodle_link', 'users', (string) $candidato['id'],
                    ['moodle_user_id' => $moodleId, 'casou_por' => $casouPor], null);
            }
            $local = $candidato;
        }

        if ($local) {
            // Nome e e-mail vindos do Moodle só em conta sem senha local e
            // ativa. E-mail que já é o e-mail ou o usuário de OUTRA conta não
            // é copiado (colisão: o mesmo texto de login casaria com duas).
            $novoEmail = $mEmail;
            if ($novoEmail !== '' && DB::queryOne(
                'SELECT id FROM users WHERE (email = ? OR username = ?) AND id <> ? LIMIT 1',
                [$novoEmail, $novoEmail, $local['id']]
            )) {
                $novoEmail = '';
            }
            DB::execute(
                'UPDATE users SET moodle_user_id = ?, auth_source = "moodle",
                        name = COALESCE(NULLIF(?, ""), name), email = COALESCE(NULLIF(?, ""), email)
                 WHERE id = ? AND password_hash IS NULL AND active = 1',
                [$moodleId, (string) ($mUser['fullname'] ?? ''), $novoEmail, $local['id']]
            );
            return DB::queryOne('SELECT * FROM users WHERE id = ?', [$local['id']]);
        }

        // Sem e-mail do Moodle (sem token administrativo): o substituto
        // "<usuario>@moodle.local", livre como e-mail E como usuário.
        $email = $mEmail !== '' ? $mEmail : self::emailSubstituto($mUsername, '@moodle.local');
        DB::execute(
            'INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source, moodle_user_id)
             VALUES (?, ?, ?, NULL, 0, 1, "moodle", ?)',
            [($mUser['fullname'] ?? '') ?: $mUsername, $mUsername, $email, $moodleId]
        );
        $id = DB::lastId();

        // Acessos padrão para usuários vindos do Moodle
        foreach ((array) Config::get('moodle.default_access', []) as $module => $role) {
            Access::set($id, (string) $module, (string) $role, null);
        }

        Audit::log('user.provision_moodle', 'users', (string) $id, 'Usuário criado via Moodle', null);
        return DB::queryOne('SELECT * FROM users WHERE id = ?', [$id]);
    }

    /**
     * E-mail substituto para conta criada sem e-mail ("<cpf>@sem-email.local"
     * do RH, "<usuario>@moodle.local" do Moodle) que não seja o e-mail NEM o
     * usuário de outra conta: "<prefixo><dominio>", senão
     * "<prefixo>.2<dominio>", ".3"... Antes o texto ia sem conferência: se
     * fosse o usuário de outra conta, o mesmo login casava com duas (L5); se
     * fosse o e-mail de outra, o INSERT estourava o UNIQUE (HTTP 500).
     */
    public static function emailSubstituto(string $prefixo, string $dominio): string
    {
        for ($n = 1; $n <= 20; $n++) {
            $candidato = $prefixo . ($n === 1 ? '' : '.' . $n) . $dominio;
            if (!DB::queryOne('SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1', [$candidato, $candidato])) {
                return $candidato;
            }
        }
        return $prefixo . '.' . bin2hex(random_bytes(4)) . $dominio;
    }

    /** Define as variáveis de sessão da plataforma. */
    public static function establish(array $user): void
    {
        Session::regenerate();

        $_SESSION['user_id']         = (int) $user['id'];
        $_SESSION['user_name']       = (string) $user['name'];
        $_SESSION['user_email']      = (string) $user['email'];
        $_SESSION['user_avatar']     = $user['avatar'] ?? null;
        $_SESSION['is_global_admin'] = (bool) $user['is_admin'];
        $_SESSION['login_time']      = time();
        // Época da última troca de senha, no relógio do BANCO (UNIX_TIMESTAMP,
        // não strtotime), para não sofrer com o fuso da sessão. Auth::user()
        // compara a cada request e destrói a sessão se a senha mudou depois.
        $_SESSION['pwd_epoch']       = self::pwdEpoch((int) $user['id']);

        // Compatibilidade com módulos multi-tenant legados (hospital único)
        $_SESSION['hospital_id']   = (int) Settings::get('default_hospital_id', '1');
        $_SESSION['hospital_name'] = Branding::name();

        DB::execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [$user['id']]);
        Audit::log('login', 'users', (string) $user['id'], null, (int) $user['id']);
        self::$cachedUser = null;
    }

    public static function logout(): void
    {
        if (self::check()) {
            Audit::log('logout', 'users', (string) self::id(), null, self::id());
        }
        self::$cachedUser = null;
        Session::destroy();
    }

    /**
     * Com o Moodle ligado, a senha errada só é recusada depois da ida ao
     * Moodle (centenas de ms num Moodle remoto). As recusas que acontecem
     * antes dela (trava da conta de primeiro acesso; conta desativada com a
     * senha certa) fazem a mesma ida, com o resultado descartado: voltar
     * mais cedo dizia, pelo tempo, que o CPF é de primeiro acesso (L1) ou que
     * a senha da conta desativada é a certa (L2). O resultado nunca abre
     * sessão nem vincula conta. Recebe o usuário já como o Moodle o lê
     * (null = o Moodle não seria consultado: nada a igualar).
     */
    private static function igualarTempoDoMoodle(?string $loginMoodle, string $password): void
    {
        if ($loginMoodle !== null) {
            MoodleAuth::attempt($loginMoodle, $password);
        }
    }

    /**
     * Regrava com custo 12 o hash de quem acabou de entrar com a senha certa
     * quando ele foi gerado com outro custo ou formato (contas migradas dos
     * sistemas antigos: sql/legacy-migration copia o bcrypt deles, em geral
     * custo 10). Conferir um hash de custo 10 leva ~1/4 do tempo do de custo
     * 12 (o do hash descartável), e a diferença dizia, de fora, que a conta
     * existe (L10). Não mexe em password_changed_at: é a mesma senha, e as
     * outras sessões da pessoa continuam valendo. O WHERE com o hash antigo
     * evita sobrescrever uma troca de senha feita no meio do caminho.
     *
     * É oportunista: nunca derruba o login. Senha com byte NUL fica de fora
     * (o bcrypt do password_verify para no NUL e aceita "senha\0qualquer
     * coisa", mas o password_hash recusa NUL com ValueError — era HTTP 500),
     * e qualquer outra recusa do password_hash só deixa o hash como está.
     */
    private static function regravarHashSeAntigo(array $user, string $password): void
    {
        $antigo = (string) ($user['password_hash'] ?? '');
        if ($antigo === '' || str_contains($password, "\0")
            || !password_needs_rehash($antigo, PASSWORD_BCRYPT, ['cost' => 12])) {
            return;
        }
        try {
            $novo = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
        } catch (\ValueError) {
            return;
        }
        DB::execute(
            'UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?',
            [$novo, (int) $user['id'], $antigo]
        );
    }

    /**
     * Chave de login_attempts do texto digitado que não casa com conta
     * nenhuma: 'login:' + até 184 caracteres (identifier é VARCHAR(190)).
     *
     * O prefixo fixo é o que impede o texto de virar a chave de outra pessoa.
     * Recusar ':' não bastava: a collation de login_attempts
     * (utf8mb4_unicode_ci) iguala a ':' o dois-pontos de largura total
     * (U+FF1A) e o pequeno (U+FE55), e "conta：<id>", "2fa：<id>" ou
     * "senha：<id>" contavam nas chaves internas — travavam o login, o 2º
     * fator e a troca de senha de qualquer conta só pelo id. Com o prefixo, a
     * chave começa por "login:", que nenhuma comparação iguala a "conta:",
     * "2fa:", "senha:" ou a um IP. O corte em 184 evita o erro do banco
     * (1406, HTTP 500) com login longo. O app novo usa a mesma regra
     * (chaveDoTexto em webapp/apps/api/src/nucleo/limiteLogin.ts).
     */
    public static function chaveDoTexto(string $login): string
    {
        return 'login:' . mb_substr($login, 0, 184, 'UTF-8');
    }

    /**
     * Época (segundos, relógio do banco) da última troca de senha do usuário,
     * ou 0 se nunca registrada. Base da invalidação de sessões: gravada na
     * sessão no login, comparada em Auth::user() a cada request.
     */
    /**
     * A coluna users.password_changed_at existe? (migração 019 aplicada?)
     * O recurso de invalidar sessões ao trocar a senha depende dela; enquanto
     * a migração não roda, tudo aqui vira no-op para o sistema NUNCA quebrar
     * por causa de uma coluna ausente. Verificado uma vez por request.
     */
    public static function pwdEpochColumn(): bool
    {
        if (self::$pwdCol === null) {
            try {
                $row = DB::queryOne(
                    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
                       AND COLUMN_NAME = 'password_changed_at'"
                );
                self::$pwdCol = ((int) ($row['n'] ?? 0)) > 0;
            } catch (\Throwable) {
                self::$pwdCol = false;
            }
        }
        return self::$pwdCol;
    }

    public static function pwdEpoch(int $userId): int
    {
        if (!self::pwdEpochColumn()) {
            return 0;
        }
        $row = DB::queryOne(
            'SELECT COALESCE(UNIX_TIMESTAMP(password_changed_at), 0) AS e FROM users WHERE id = ?',
            [$userId]
        );
        return (int) ($row['e'] ?? 0);
    }

    /**
     * Registra a época da troca de senha (base da invalidação de sessões).
     * No-op se a coluna ainda não existe — assim toda troca/redefinição de
     * senha funciona mesmo antes de a migração 019 ser aplicada.
     */
    public static function stampPwdChange(int $userId): void
    {
        if ($userId > 0 && self::pwdEpochColumn()) {
            DB::execute('UPDATE users SET password_changed_at = NOW() WHERE id = ?', [$userId]);
        }
    }

    /**
     * Mantém a sessão ATUAL válida após o próprio usuário trocar a senha
     * (senão ele se auto-deslogaria na requisição seguinte). Deve ser chamada
     * logo após gravar a nova senha do usuário logado.
     */
    public static function refreshOwnPwdEpoch(int $userId): void
    {
        if (self::id() === $userId) {
            $_SESSION['pwd_epoch'] = self::pwdEpoch($userId);
            self::$cachedUser = null;
        }
    }

    public static function check(): bool
    {
        return !empty($_SESSION['user_id']);
    }

    public static function id(): ?int
    {
        return isset($_SESSION['user_id']) ? (int) $_SESSION['user_id'] : null;
    }

    /** Usuário completo (linha da tabela users), cacheado por request. */
    public static function user(): ?array
    {
        if (!self::check()) {
            return null;
        }
        // O cache é do usuário da sessão: se o user_id mudou no meio do
        // request (testes que trocam $_SESSION), a linha é relida.
        if (self::$cachedUser === null || (int) self::$cachedUser['id'] !== self::id()) {
            // Só consulta a época quando a coluna existe (migração 019). Sem
            // ela, um SELECT com UNIX_TIMESTAMP(password_changed_at) lançava
            // PDOException e derrubava TODA requisição autenticada com a tela
            // "sistema temporariamente indisponível".
            $temEpoca = self::pwdEpochColumn();
            self::$cachedUser = DB::queryOne(
                $temEpoca
                    ? 'SELECT *, COALESCE(UNIX_TIMESTAMP(password_changed_at), 0) AS pwd_epoch
                       FROM users WHERE id = ? AND active = 1'
                    : 'SELECT * FROM users WHERE id = ? AND active = 1',
                [self::id()]
            );
            if (self::$cachedUser === null) {
                Session::destroy(); // usuário removido/desativado
            } elseif ($temEpoca && isset($_SESSION['pwd_epoch'])
                      && (int) self::$cachedUser['pwd_epoch'] > (int) $_SESSION['pwd_epoch']) {
                // A senha foi trocada/redefinida DEPOIS que esta sessão nasceu:
                // uma sessão anterior (cookie furtado, dispositivo esquecido,
                // outro navegador) é justamente o que a troca de senha deve
                // revogar. Antes disso só a inatividade de 8h ou a desativação
                // do usuário derrubavam a sessão; trocar a senha não.
                self::$cachedUser = null;
                Session::destroy();
                return null;
            } else {
                // Mantém a cópia da sessão igual ao banco (para quem ainda a
                // lê); a decisão de acesso vem da linha relida (isGlobalAdmin).
                $_SESSION['is_global_admin'] = !empty(self::$cachedUser['is_admin']);
            }
        }
        return self::$cachedUser;
    }

    public static function isGlobalAdmin(): bool
    {
        // O papel vem da linha de users relida a cada requisição (user()), não
        // da cópia gravada na sessão no login: rebaixar um administrador tem
        // de valer na hora — antes ele continuava administrador (e podia se
        // promover de volta) até o próximo login (PM7). Promover também vale
        // na hora. O app novo (TS) já fazia assim.
        $u = self::user();
        return $u !== null && !empty($u['is_admin']);
    }

    public static function requireLogin(): void
    {
        if (!self::check() || self::user() === null) {
            $intended = $_SERVER['REQUEST_URI'] ?? '';
            $_SESSION['intended_url'] = $intended;
            core_redirect('index.php?m=auth&a=login');
        }
    }

    public static function requireGlobalAdmin(): void
    {
        self::requireLogin();
        if (!self::isGlobalAdmin()) {
            http_response_code(403);
            Layout::renderError(403, 'Acesso restrito aos administradores da plataforma.');
            exit;
        }
    }
}
