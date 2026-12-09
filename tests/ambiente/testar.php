<?php
/**
 * Testes do ambiente de testes: scripts/ambiente-testes.php (banco com dados
 * fictícios) e scripts/anonimizar-copia.php (cópia da produção).
 *
 * Uso:
 *   php tests/ambiente/testar.php [--banco=PREFIXO] [--porta=N] [--manter]
 *                                 [--so=semeador,tela,anonimizador]
 *
 *   --banco   prefixo dos bancos criados e apagados aqui (padrão unificar_teste_ambiente;
 *             são criados <prefixo>_portal, _alheio, _vazio, _sem, _copia...)
 *   --porta   porta do php -S para os testes pela tela (padrão 18740)
 *   --manter  não apaga os bancos no fim (para inspecionar)
 *
 * Sai 0 quando tudo passa; 1 com a lista do que falhou.
 *
 * O que é conferido:
 *   SEMEADOR — recusa o banco do config.php (pelo valor com e sem a variável
 *   UNIFICAR_DB_NAME), recusa banco alheio mesmo com --recriar, recusa
 *   recriar sem --recriar, aceita banco vazio, --portal-de-testes só com a
 *   marca; semeia; --recriar dá o mesmo resultado (idempotente); os casos das
 *   correções saem como esperado pelas regras DO SISTEMA (vacinas, 29/02,
 *   revisão 31/08 + 6 meses, chamados nos dias 29 a 31, R68, R31); nenhum
 *   CPF fora do padrão 000.000.0XX-XX.
 *   TELA — com o PHP de verdade (php -S): cada perfil entra com a sua senha
 *   e percorre as páginas do menu de cada módulo sem erro de PHP; quem não
 *   pode, não entra (sem acesso, leitor da Intranet, conta do Moodle sem
 *   Moodle, conta desativada); a conta CPF + nascimento cai na troca de senha.
 *   ANONIMIZADOR — recusa o banco do portal e banco sem a marca de cópia; o
 *   catálogo cobre TODA coluna de texto de TODA tabela do esquema; numa cópia
 *   do banco semeado com um valor MARCADO em cada coluna de texto (uma linha
 *   nova por tabela), a prévia não grava nada nem mostra valor, e depois do
 *   --aplicar uma varredura em todas as colunas de texto de todas as tabelas
 *   não acha nenhum valor marcado, nem CPF, nome ou nascimento semeados;
 *   senhas = senha de teste; tabela nova com dado pessoal faz recusar.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}

$RAIZ = dirname(__DIR__, 2);
require $RAIZ . '/scripts/_ambiente.php';

$opt = getopt('', ['banco:', 'porta:', 'manter', 'so:']);
$P = (string) ($opt['banco'] ?? 'unificar_teste_ambiente');
$PORTA = (int) ($opt['porta'] ?? 18740);
$MANTER = isset($opt['manter']);
$SO = isset($opt['so']) ? explode(',', (string) $opt['so']) : ['semeador', 'tela', 'anonimizador'];
if (!preg_match('/^[a-z0-9_]{1,40}$/', $P)) {
    fwrite(STDERR, "--banco: prefixo inválido\n");
    exit(2);
}

$TMP = sys_get_temp_dir() . '/unificar-ambiente-' . getmypid();
@mkdir($TMP . '/storage/logs', 0700, true);

$falhas = [];
$passou = 0;
function ok(bool $cond, string $desc): bool
{
    global $falhas, $passou;
    if ($cond) {
        $passou++;
        echo "  ok    {$desc}\n";
    } else {
        $falhas[] = $desc;
        echo "  FALHA {$desc}\n";
    }
    return $cond;
}
function secao(string $t): void
{
    echo "\n== {$t}\n";
}

/** Config de teste: o "banco do portal" é <prefixo>_portal (ou UNIFICAR_DB_NAME). */
$CONFIG = $TMP . '/config.php';
file_put_contents($CONFIG, '<?php return [
    "app" => ["name" => "Portal de testes", "base_url" => null, "timezone" => "America/Sao_Paulo", "debug" => false,
              "key" => "chave-fixa-dos-testes-do-ambiente-nao-usar-em-producao"],
    "db" => ["host" => getenv("DB_HOST") ?: "localhost", "port" => (int) (getenv("DB_PORT") ?: 3306),
             "name" => getenv("UNIFICAR_DB_NAME") ?: ' . var_export($P . '_portal', true) . ',
             "user" => getenv("DB_USER") ?: "root", "pass" => getenv("DB_PASS") ?: "", "charset" => "utf8mb4", "timezone" => "app"],
    "mail" => ["enabled" => false], "moodle" => ["enabled" => false],
    "security" => ["login_max_attempts" => 50, "login_max_attempts_ip" => 1000],
    "paths" => ["storage" => ' . var_export($TMP . '/storage', true) . '],
];');

/** Roda um script do repositório com a config de teste. @return array{0:int,1:string,2:string} */
function rodar(array $args, array $env = []): array
{
    global $RAIZ, $CONFIG;
    $base = getenv();
    unset($base['UNIFICAR_DB_NAME']);
    $base['UNIFICAR_CONFIG'] = $CONFIG;
    $p = proc_open(array_merge([PHP_BINARY], $args), [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $RAIZ, array_merge($base, $env));
    $out = stream_get_contents($pipes[1]);
    $err = stream_get_contents($pipes[2]);
    return [proc_close($p), (string) $out, (string) $err];
}
function semear(string $banco, array $extra = [], array $env = []): array
{
    return rodar(array_merge(['scripts/ambiente-testes.php', $banco], $extra), $env);
}
function anonimizar(string $banco, array $extra = [], array $env = []): array
{
    return rodar(array_merge(['scripts/anonimizar-copia.php', $banco], $extra), $env);
}

$srv = amb_pdo();
function apagar_banco(string $b): void
{
    global $srv;
    $srv->exec("DROP DATABASE IF EXISTS `{$b}`");
}
function banco_sentinela(string $b): void
{
    global $srv;
    apagar_banco($b);
    $srv->exec("CREATE DATABASE `{$b}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $srv->exec("CREATE TABLE `{$b}`.sentinela (id INT PRIMARY KEY, v VARCHAR(20))");
    $srv->exec("INSERT INTO `{$b}`.sentinela VALUES (1, 'intacto')");
}
function sentinela_intacta(string $b): bool
{
    global $srv;
    try {
        return $srv->query("SELECT v FROM `{$b}`.sentinela WHERE id = 1")->fetchColumn() === 'intacto';
    } catch (Throwable) {
        return false;
    }
}
/** Retrato do banco: linhas por tabela e as colunas que não dependem de hora/aleatório. */
function retrato(string $b): array
{
    global $srv;
    $r = [];
    foreach ($srv->query("SELECT table_name FROM information_schema.tables WHERE table_schema = '{$b}' AND table_type = 'BASE TABLE' ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN) as $t) {
        $r[$t] = (int) $srv->query("SELECT COUNT(*) FROM `{$b}`.`{$t}`")->fetchColumn();
    }
    $r['_usuarios'] = $srv->query("SELECT GROUP_CONCAT(CONCAT(username, ':', is_admin, ':', active, ':', force_password_change) ORDER BY id) FROM `{$b}`.users")->fetchColumn();
    $r['_grants'] = $srv->query("SELECT MD5(GROUP_CONCAT(CONCAT(subject_type, subject_id, module_slug, perm_key, allowed) ORDER BY id)) FROM `{$b}`.permission_grants")->fetchColumn();
    $r['_funcionarios'] = $srv->query("SELECT MD5(GROUP_CONCAT(CONCAT(full_name, cpf, birth_date, status) ORDER BY id)) FROM `{$b}`.rh_employees")->fetchColumn();
    $r['_vacinas'] = $srv->query("SELECT MD5(GROUP_CONCAT(CONCAT(employee_id, vaccine_id, kind, IFNULL(dose_number,''), applied_at, IFNULL(valid_until,''), verified) ORDER BY id)) FROM `{$b}`.rh_employee_vaccines")->fetchColumn();
    return $r;
}

$criados = [];
function registrar(string ...$bancos): void
{
    global $criados;
    foreach ($bancos as $b) {
        $criados[$b] = true;
    }
}

// ===========================================================================
// SEMEADOR
// ===========================================================================

$SEM = $P . '_sem';
registrar($P . '_portal', $P . '_alheio', $P . '_vazio', $SEM, $P . '_outro', $P . '_copia');

if (in_array('semeador', $SO, true) || in_array('tela', $SO, true) || in_array('anonimizador', $SO, true)) {
    secao('Semeador: recusas');

    banco_sentinela($P . '_portal');
    [$rc, , $err] = semear($P . '_portal', ['--recriar']);
    ok($rc === 1 && str_contains($err, 'configurado em config.php'), 'recusa o banco do config.php (mesmo com --recriar)');
    ok(sentinela_intacta($P . '_portal'), 'o banco do portal ficou intacto');

    [$rc, , $err] = semear($P . '_portal', ['--recriar'], ['UNIFICAR_DB_NAME' => $P . '_x']);
    ok($rc === 1 && sentinela_intacta($P . '_portal'), 'recusa o banco do config.php mesmo com UNIFICAR_DB_NAME apontando para outro');

    [$rc, , $err] = semear($P . '_outro', [], ['UNIFICAR_DB_NAME' => $P . '_outro']);
    ok($rc === 1 && str_contains($err, 'configurado em config.php'), 'recusa o banco que o config.php usa pela variável UNIFICAR_DB_NAME');
    ok(!amb_banco_existe($srv, $P . '_outro'), 'e não cria nada');

    [$rc, , $err] = semear($P . '_portal', ['--recriar', '--portal-de-testes']);
    ok($rc === 1 && sentinela_intacta($P . '_portal'), '--portal-de-testes não vale para banco do portal sem a marca do script');

    apagar_banco($P . '_portal');
    $srv->exec("CREATE DATABASE `{$P}_portal` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    [$rc, , $err] = semear($P . '_portal');
    ok($rc === 1 && amb_qtd_tabelas($srv, $P . '_portal') === 0, 'banco do portal vazio: sem --portal-de-testes, recusa');
    [$rc, , $err] = semear($P . '_portal', ['--portal-de-testes']);
    ok($rc === 0 && amb_marcado_como_semeado($srv, $P . '_portal'), 'banco do portal vazio (o do provisionar.sh no servidor de testes): com --portal-de-testes, semeia' . ($rc ? " — {$err}" : ''));

    banco_sentinela($P . '_alheio');
    [$rc, , $err] = semear($P . '_alheio');
    ok($rc === 1 && str_contains($err, 'não foi criado por este script'), 'recusa banco existente que não foi criado pelo script');
    [$rc, , $err] = semear($P . '_alheio', ['--recriar']);
    ok($rc === 1 && sentinela_intacta($P . '_alheio'), 'recusa banco alheio mesmo com --recriar (nada apagado)');

    [$rc, , $err] = semear('nome-invalido;');
    ok($rc === 2, 'recusa nome de banco inválido');

    apagar_banco($P . '_vazio');
    $srv->exec("CREATE DATABASE `{$P}_vazio` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    [$rc, $out, $err] = semear($P . '_vazio');
    ok($rc === 0, 'aceita banco que existe vazio (criado pela TI)' . ($rc ? " — {$err}" : ''));

    secao('Semeador: semear, recusar sem --recriar, recriar igual');
    apagar_banco($SEM);
    $t0 = microtime(true);
    [$rc, $out, $err] = semear($SEM);
    ok($rc === 0, sprintf('semeia %s (%.1f s)', $SEM, microtime(true) - $t0) . ($rc ? " — {$err}" : ''));
    ok(str_contains($out, 'Senha de teste: ' . AMB_SENHA_TESTE) && str_contains($out, 'teste.semacesso'), 'mostra a senha de teste e os logins');
    ok(amb_marcado_como_semeado($srv, $SEM), 'grava a marca ambiente.testes com o nome do banco');
    $r1 = retrato($SEM);

    [$rc, , $err] = semear($SEM);
    ok($rc === 1 && str_contains($err, '--recriar'), 'sem --recriar, recusa recriar um banco já semeado');

    [$rc, , $err] = semear($SEM, ['--recriar']);
    ok($rc === 0, 'com --recriar, recria' . ($rc ? " — {$err}" : ''));
    $r2 = retrato($SEM);
    $dif = [];
    foreach ($r1 + $r2 as $k => $_) {
        if (($r1[$k] ?? null) !== ($r2[$k] ?? null)) {
            $dif[] = $k;
        }
    }
    ok($dif === [], 'idempotente: o mesmo retrato depois de --recriar' . ($dif ? ' (difere: ' . implode(', ', $dif) . ')' : ''));

    // --portal-de-testes: o banco do portal É um ambiente semeado.
    [$rc, , $err] = semear($SEM, ['--recriar'], ['UNIFICAR_DB_NAME' => $SEM]);
    ok($rc === 1, 'banco do portal semeado: sem --portal-de-testes, recusa');
    [$rc, , $err] = semear($SEM, ['--recriar', '--portal-de-testes'], ['UNIFICAR_DB_NAME' => $SEM]);
    ok($rc === 0, 'banco do portal semeado: com --recriar --portal-de-testes, recria' . ($rc ? " — {$err}" : ''));

    secao('Semeador: os casos das correções, pelas regras do sistema');
    [$rc, $out, $err] = rodar(['tests/ambiente/apoio-conferir.php'], ['UNIFICAR_DB_NAME' => $SEM]);
    $c = json_decode($out, true);
    if (!ok($rc === 0 && is_array($c), 'conferência com o código do sistema rodou' . ($rc ? " — {$err}" : ''))) {
        $c = [];
    }
    $vac = $c['vacinas'] ?? [];
    $obrig = ['hepatite_b', 'dt_dtpa', 'triplice_viral', 'varicela', 'influenza', 'covid19', 'febre_amarela', 'hepatite_a'];
    $todasEmDia = fn (array $v) => array_reduce($obrig, fn ($a, $k) => $a && in_array($v[$k]['status'] ?? '', ['em_dia', 'nao_aplica'], true), true);
    ok(isset($vac['carla']) && $todasEmDia($vac['carla']), 'vacinas: Carla com tudo em dia');
    ok(($vac['diego']['influenza']['status'] ?? '') === 'vencida' && ($vac['diego']['dt_dtpa']['status'] ?? '') === 'vencida', 'vacinas: Diego com influenza e dT vencidas (atrasada)');
    ok(($vac['elisa']['hepatite_b']['status'] ?? '') === 'incompleta' && ($vac['elisa']['hepatite_b']['doses'] ?? 0) === 2, 'vacinas: Elisa com esquema incompleto de hepatite B (2 doses)');
    ok(($vac['fabio']['hepatite_b']['doses'] ?? 0) === 3 && ($vac['fabio']['hepatite_b']['status'] ?? '') !== 'em_dia'
        && !empty($vac['fabio']['hepatite_b']['serology_due']), 'vacinas (V7): Fábio com 3 doses de hepatite B e sem anti-HBs não fica "Em dia" e tem data de sorologia');
    ok(($vac['ana']['influenza']['unverified'] ?? 0) === 1 && ($vac['ana']['influenza']['status'] ?? '') !== 'em_dia', 'vacinas: comprovante da Ana aguardando validação não conta');
    ok(($c['ferias_29_02']['period_start'] ?? '') === '2027-02-28', 'férias com gozo em 29/02/2028: início do período aquisitivo em 28/02/2027');
    $rev = (string) ($c['doc_revisao']['next_review_date'] ?? '');
    ok(substr((string) ($c['doc_revisao']['expiration_date'] ?? ''), 5) === '08-31' && in_array(substr($rev, 5), ['02-28', '02-29'], true)
        && $rev === ($c['doc_revisao']['pela_regra'] ?? ''), "documento com validade 31/08 e revisão de 6 meses: próxima revisão {$rev} (fim de fevereiro, regra do sistema)");
    $treino = (string) ($c['treinamento_31_08'] ?? '');
    ok(in_array(substr($treino, 5), ['02-28', '02-29'], true), "treinamento concluído em 31/08 com validade de 6 meses vence em {$treino}");
    ok(($c['os_dias'][29] ?? 0) >= 3 && ($c['os_dias'][30] ?? 0) >= 3 && ($c['os_dias'][31] ?? 0) >= 2, 'chamados abertos nos dias 29, 30 e 31');
    ok(($c['os_meses'] ?? 0) === 6, 'chamados em 6 meses seguidos (painel "OS por mês")');
    ok(!empty($c['r68']), 'Intranet: documento com capa de layout com cabeçalho (R68)');
    ok(!empty($c['r31']), 'Intranet: trecho com cor e fundo no mesmo span (R31)');
    ok(($c['escalas_29_31'] ?? 0) > 0 && ($c['agenda'] ?? 0) > 0 && ($c['chat'] ?? 0) > 0 && ($c['plano'] ?? 0) > 0 && ($c['busca_fonada'] ?? 0) >= 5,
        'escalas (inclui 29 a 31), agenda, chat, planejamento e Busca Fonada semeados');
    ok(($c['busca_fonada_alerta'] ?? 0) >= 1, 'Busca Fonada: há caso com sinais de infecção (AVISAR CCIH)');
    ok(($c['cpfs_fora_do_padrao'] ?? -1) === 0 && ($c['cpfs_invalidos'] ?? -1) === 0, 'todos os CPFs no padrão 000.000.0XX-XX e com dígitos válidos');
    ok(($c['nomes_sem_marca'] ?? -1) === 0, 'todo nome de funcionário/paciente/usuário é claramente fictício');
    ok(($c['mail_enabled'] ?? '') === '0', 'e-mail desligado no banco (settings mail.enabled = 0)');
    ok(($c['grupos_por_perfil'] ?? 0) >= 9, 'perfis com permissões gravadas nos grupos (presets dos manifestos)');
}

// ===========================================================================
// TELA (PHP de verdade)
// ===========================================================================

$servidor = null;
function parar_servidor(): void
{
    global $servidor;
    if (is_resource($servidor)) {
        $st = proc_get_status($servidor);
        if ($st['running']) {
            posix_kill($st['pid'], SIGTERM);
        }
        proc_close($servidor);
    }
    $servidor = null;
}
function subir_servidor(string $banco, ?string $config = null): void
{
    global $servidor, $RAIZ, $CONFIG, $PORTA, $TMP;
    parar_servidor();
    $env = getenv();
    $env['UNIFICAR_CONFIG'] = $config ?? $CONFIG;
    $env['UNIFICAR_DB_NAME'] = $banco;
    $servidor = proc_open([PHP_BINARY, '-d', 'session.save_path=' . $TMP, '-S', "127.0.0.1:{$PORTA}", '-t', $RAIZ],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', $TMP . '/php-s.log', 'a'], 2 => ['file', $TMP . '/php-s.log', 'a']], $pipes, $RAIZ, $env);
    for ($i = 0; $i < 50; $i++) {
        $s = @fsockopen('127.0.0.1', $PORTA, $e1, $e2, 0.2);
        if ($s) {
            fclose($s);
            return;
        }
        usleep(100000);
    }
    throw new RuntimeException('php -S não subiu');
}

/** Cliente HTTP com cookie. */
final class Cliente
{
    private string $jar;
    public string $csrf = '';
    public function __construct(private string $base, string $dir)
    {
        $this->jar = tempnam($dir, 'cj');
    }
    /** @return array{0:int,1:string,2:string} status, corpo, url final */
    public function req(string $caminho, ?array $post = null, bool $seguir = true): array
    {
        $ch = curl_init($this->base . '/' . ltrim($caminho, '/'));
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEJAR => $this->jar, CURLOPT_COOKIEFILE => $this->jar,
            CURLOPT_FOLLOWLOCATION => $seguir, CURLOPT_MAXREDIRS => 5, CURLOPT_TIMEOUT => 60, CURLOPT_PROXY => '', CURLOPT_NOPROXY => '*']);
        if ($post !== null) {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($post));
        }
        $corpo = (string) curl_exec($ch);
        $st = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $url = (string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
        curl_close($ch);
        if (preg_match('/name="_csrf_token" value="([0-9a-f]+)"/', $corpo, $m)) {
            $this->csrf = $m[1];
        }
        return [$st, $corpo, $url];
    }
    public function entrar(string $login, string $senha): array
    {
        $this->req('index.php?m=auth&a=login');
        return $this->req('index.php?m=auth&a=do_login', ['_csrf_token' => $this->csrf, 'login' => $login, 'password' => $senha]);
    }
}

/** A página tem sinal de erro de PHP? */
function erro_php(string $corpo): ?string
{
    foreach (['Fatal error', 'Warning:', 'Notice:', 'Deprecated:', 'Uncaught', 'Parse error', 'Ocorreu um erro inesperado',
              'temporariamente indisponível'] as $s) {
        if (str_contains($corpo, $s)) {
            return $s;
        }
    }
    return null;
}

/** Links internos de módulo numa página (sem ações que mudam dado). @return list<string> */
function links(string $corpo, ?string $modulo = null): array
{
    preg_match_all('#href="(?:https?://[^/"]+)?/?(index\.php\?m=[^"\#]+)"#', $corpo, $m);
    $out = [];
    foreach ($m[1] as $h) {
        $h = html_entity_decode($h);
        if (preg_match('/(logout|delete|remove|excluir|apagar|export|download|csv|print|imprimir|pdf|label|etiqueta|qr|token=|a=do_|ack|revoke|toggle|read_all|mark)/i', $h)) {
            continue;
        }
        if ($modulo !== null && !str_starts_with($h, "index.php?m={$modulo}")) {
            continue;
        }
        $out[$h] = true;
    }
    return array_keys($out);
}

$PERFIS = [
    // login => [senha, módulos que TEM de ver no menu superior]
    'admin'                 => [AMB_SENHA_TESTE, ['rh', 'documentos', 'manutencao', 'intranet', 'planejamento', 'enfermagem', 'chat']],
    'teste.rh'              => [AMB_SENHA_TESTE, ['rh', 'chat', 'documentos']],
    'teste.ccih'            => [AMB_SENHA_TESTE, ['enfermagem', 'rh']],
    'teste.manutencao'      => [AMB_SENHA_TESTE, ['manutencao']],
    'teste.qualidade'       => [AMB_SENHA_TESTE, ['documentos']],
    'teste.intranet.editor' => [AMB_SENHA_TESTE, ['intranet']],
    'teste.intranet.leitor' => [AMB_SENHA_TESTE, ['intranet']],
    'teste.planejamento'    => [AMB_SENHA_TESTE, ['planejamento']],
    'teste.enfermagem'      => [AMB_SENHA_TESTE, ['enfermagem', 'rh']],
    '000.000.002-72'        => [AMB_SENHA_TESTE, ['rh', 'chat']],
];

if (in_array('tela', $SO, true) && amb_banco_existe($srv, $SEM)) {
    secao('Tela: cada perfil entra e percorre o menu (php -S na porta ' . $PORTA . ')');
    subir_servidor($SEM);
    $log = $TMP . '/storage/logs/php_errors.log';
    @file_put_contents($log, '');
    $base = "http://127.0.0.1:{$PORTA}";
    try {
        foreach ($PERFIS as $login => [$senha, $modulos]) {
            $c = new Cliente($base, $TMP);
            [$st, $corpo, $url] = $c->entrar($login, $senha);
            if (!ok($st === 200 && !str_contains($corpo, 'Credenciais inválidas') && !str_contains($url, 'a=login'), "{$login}: entra")) {
                continue;
            }
            [, $portal] = $c->req('index.php');
            $topo = links($portal);
            $faltam = array_filter($modulos, fn ($m) => !preg_grep('/^index\.php\?m=' . $m . '(&|$)/', $topo));
            ok($faltam === [], "{$login}: vê os módulos " . implode(', ', $modulos) . ($faltam ? ' (faltam: ' . implode(', ', $faltam) . ')' : ''));
            $visitadas = 0;
            $erros = [];
            // Em largura, dentro do módulo: o menu, as listas e as fichas/edições
            // que elas abrem (até 60 páginas por módulo).
            foreach (array_merge($modulos, $login === 'admin' ? ['admin'] : []) as $m) {
                $fila = ["index.php?m={$m}"];
                $vistas = [];
                while ($fila && count($vistas) < 60) {
                    $h = array_shift($fila);
                    if (isset($vistas[$h])) {
                        continue;
                    }
                    $vistas[$h] = true;
                    [$st, $pag] = $c->req($h);
                    $visitadas++;
                    $e = erro_php($pag);
                    if (!in_array($st, [200, 403], true) || $e !== null) {
                        $erros[] = "{$h} ({$st}" . ($e ? ", {$e}" : '') . ')';
                    }
                    foreach (links($pag, $m) as $novo) {
                        if (!isset($vistas[$novo])) {
                            $fila[] = $novo;
                        }
                    }
                }
            }
            ok($erros === [], "{$login}: {$visitadas} página(s) sem erro" . ($erros ? ': ' . implode('; ', array_slice($erros, 0, 6)) : ''));
        }

        // As telas dos casos desta versão abrem e mostram o caso.
        $c = new Cliente($base, $TMP);
        $c->entrar('admin', AMB_SENHA_TESTE);
        $fabio = (int) $srv->query("SELECT id FROM `{$SEM}`.rh_employees WHERE cpf = '" . amb_cpf(6) . "'")->fetchColumn();
        [$st, $pag] = $c->req("index.php?m=rh&page=employees&action=show&id={$fabio}");
        ok($st === 200 && erro_php($pag) === null && str_contains($pag, 'sorologia pendente (colher a partir de'), 'ficha do Fábio mostra "sorologia pendente (colher a partir de ...)" (V7)');
        $capa = (int) $srv->query("SELECT d.id FROM `{$SEM}`.intra_documents d WHERE d.cover_layout_id IS NOT NULL LIMIT 1")->fetchColumn();
        foreach (['view', 'print'] as $pg) {
            [$st, $pag] = $c->req("index.php?m=intranet&page={$pg}&id={$capa}");
            ok($st === 200 && erro_php($pag) === null && str_contains($pag, 'Manual de boas-vindas'), "Intranet: documento com capa abre em page={$pg} (R68)");
        }
        [$st, $pag] = $c->req('index.php?m=manutencao&page=dashboard');
        ok($st === 200 && erro_php($pag) === null, 'painel da Manutenção abre');
        [$st, $pag] = $c->req('index.php?m=rh&page=vaccines');
        ok($st === 200 && erro_php($pag) === null && str_contains($pag, 'Fábio'), 'painel de vacinas abre e lista os funcionários');

        // Quem não pode, não entra.
        $c = new Cliente($base, $TMP);
        $c->entrar('teste.semacesso', AMB_SENHA_TESTE);
        [, $portal] = $c->req('index.php');
        $mods = array_filter(links($portal), fn ($h) => preg_match('/^index\.php\?m=(rh|documentos|manutencao|intranet|planejamento|enfermagem|chat)(&|$)/', $h));
        ok($mods === [], 'teste.semacesso: nenhum módulo no menu');
        [$st] = $c->req('index.php?m=rh');
        ok($st === 403, 'teste.semacesso: o RH responde 403');

        $c = new Cliente($base, $TMP);
        $c->entrar('teste.intranet.leitor', AMB_SENHA_TESTE);
        [$st, $pag] = $c->req('index.php?m=intranet&page=editor');
        ok($st === 403 || str_contains($pag, 'permissão'), 'teste.intranet.leitor: não abre o editor da Intranet');
        $c = new Cliente($base, $TMP);
        $c->entrar('teste.intranet.editor', AMB_SENHA_TESTE);
        [$st, $pag] = $c->req('index.php?m=intranet&page=editor');
        ok($st === 200 && erro_php($pag) === null, 'teste.intranet.editor: abre o editor da Intranet');

        $c = new Cliente($base, $TMP);
        [$st, $corpo, $url] = $c->entrar('00000000191', '15031985');
        ok(str_contains($url, 'a=security') && str_contains($url, 'force=1'), 'funcionária com CPF + nascimento (troca obrigatória) cai na troca de senha');
        $c = new Cliente($base, $TMP);
        [$st, $corpo, $url] = $c->entrar('000.000.003-53', '29021992');
        ok(str_contains($url, 'a=security'), 'nascida em 29/02: CPF com pontuação + 29021992 entra (troca obrigatória)');

        $c = new Cliente($base, $TMP);
        [, $corpo] = $c->entrar('aluno.moodle', AMB_SENHA_TESTE);
        ok(str_contains($corpo, 'Credenciais inválidas'), 'conta do Moodle não entra com o Moodle desligado');
        $c = new Cliente($base, $TMP);
        [, $corpo] = $c->entrar('00000000949', '08081993');
        ok(str_contains($corpo, 'Credenciais inválidas') || str_contains($corpo, 'desativad'), 'conta desativada (funcionária desligada) não entra');

        // Login pelo Moodle com o Moodle FALSO (tests/ambiente/moodle-falso.php) — nunca o da produção.
        $cfgMoodle = $TMP . '/config-moodle.php';
        file_put_contents($cfgMoodle, '<?php $c = require ' . var_export($CONFIG, true) . '; $c["moodle"] = ["enabled" => true, '
            . '"url" => "http://127.0.0.1:' . ($PORTA + 1) . '", "service" => "moodle_mobile_app", "admin_token" => "token-falso-admin", '
            . '"default_access" => [], "link_label" => "Moodle"]; return $c;');
        $moodle = proc_open([PHP_BINARY, '-S', '127.0.0.1:' . ($PORTA + 1), $RAIZ . '/tests/ambiente/moodle-falso.php'],
            [0 => ['file', '/dev/null', 'r'], 1 => ['file', $TMP . '/moodle.log', 'a'], 2 => ['file', $TMP . '/moodle.log', 'a']], $pm, $RAIZ);
        usleep(400000);
        subir_servidor($SEM, $cfgMoodle);
        try {
            $c = new Cliente($base, $TMP);
            [, $corpo, $url] = $c->entrar('aluno.moodle', 'Moodle@2026');
            ok(!str_contains($url, 'a=login') && !str_contains($corpo, 'Credenciais inválidas'), 'Moodle falso ligado: aluno.moodle entra pelo Moodle (conta semeada, id 900001)');
            $c = new Cliente($base, $TMP);
            [, $corpo] = $c->entrar('aluno.moodle', 'Errada@0000');
            ok(str_contains($corpo, 'Credenciais inválidas'), 'Moodle falso ligado: senha errada não entra');
            $c = new Cliente($base, $TMP);
            [, $corpo, $url] = $c->entrar('novo.moodle', 'Moodle@2026');
            $novo = (int) $srv->query("SELECT COUNT(*) FROM `{$SEM}`.users WHERE moodle_user_id = 900002 AND auth_source = 'moodle'")->fetchColumn();
            ok(!str_contains($url, 'a=login') && $novo === 1, 'Moodle falso ligado: o primeiro login de novo.moodle cria a conta no portal');
        } finally {
            parar_servidor();
            $st = proc_get_status($moodle);
            if ($st['running']) {
                posix_kill($st['pid'], SIGTERM);
            }
            proc_close($moodle);
        }

        $logTxt = (string) @file_get_contents($log);
        ok(trim($logTxt) === '', 'nenhum erro no log do PHP durante a navegação' . (trim($logTxt) !== '' ? ': ' . substr(trim($logTxt), 0, 400) : ''));
    } finally {
        parar_servidor();
    }
}

// ===========================================================================
// ANONIMIZADOR
// ===========================================================================

/** Colunas de texto (nome => info) das tabelas de verdade de um banco. */
function colunas_texto(string $b): array
{
    global $srv;
    $st = $srv->prepare("SELECT c.table_name t, c.column_name c, c.data_type d, c.character_maximum_length l, c.is_nullable n, c.column_type ct, c.extra x
                           FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
                          WHERE c.table_schema = ? AND t.table_type = 'BASE TABLE' ORDER BY c.table_name, c.ordinal_position");
    $st->execute([$b]);
    $r = [];
    foreach ($st->fetchAll() as $x) {
        $x = array_change_key_case($x, CASE_LOWER);
        $r[$x['t']][$x['c']] = $x;
    }
    return $r;
}

if (in_array('anonimizador', $SO, true) && amb_banco_existe($srv, $SEM)) {
    secao('Anonimizador: catálogo x esquema');
    [$rc, $json] = rodar(['scripts/anonimizar-copia.php', '--catalogo']);
    $cat = json_decode($json, true);
    ok($rc === 0 && is_array($cat), '--catalogo devolve o catálogo');
    $tipos = $cat['tipos_texto'] ?? [];
    $todas = colunas_texto($SEM);
    $semCat = array_values(array_diff(array_keys($todas), array_keys($cat['tabelas'] ?? [])));
    ok($semCat === [], 'toda tabela do esquema está no catálogo' . ($semCat ? ' (faltam: ' . implode(', ', $semCat) . ')' : ''));
    $sobra = array_values(array_diff(array_keys($cat['tabelas'] ?? []), array_keys($todas)));
    ok($sobra === [], 'o catálogo não tem tabela que não existe' . ($sobra ? ' (' . implode(', ', $sobra) . ')' : ''));
    $naoClass = [];
    $colInexistente = [];
    foreach ($cat['tabelas'] ?? [] as $t => $def) {
        if (isset($def['apagar'])) {
            continue;
        }
        foreach ($todas[$t] ?? [] as $col => $i) {
            if (in_array($i['d'], $tipos, true) && !isset($def['regras'][$col]) && !isset($def['manter'][$col])) {
                $naoClass[] = "{$t}.{$col}";
            }
        }
        foreach (array_merge(array_keys($def['regras'] ?? []), array_keys($def['manter'] ?? [])) as $col) {
            if (!isset($todas[$t][$col])) {
                $colInexistente[] = "{$t}.{$col}";
            }
            if (isset($def['regras'][$col]) && !isset($cat['regras'][$def['regras'][$col]])) {
                $colInexistente[] = "{$t}.{$col} (regra desconhecida)";
            }
        }
    }
    ok($naoClass === [], 'toda coluna de texto está classificada (regra ou manter)' . ($naoClass ? ': ' . implode(', ', $naoClass) : ''));
    ok($colInexistente === [], 'o catálogo só cita colunas que existem' . ($colInexistente ? ': ' . implode(', ', $colInexistente) : ''));

    // "manter" com cara de dado pessoal só com justificativa explícita aqui.
    $pessoal = '/(^|_)(name|nome|full_name|cpf|e?mail|phone|telefone|celular|address|endereco|birth|nascimento|paciente|medico|doctor|ip|ip_address|token|secret|senha|password|resposta|answer|message|mensagem|content|conteudo|body|notes?|observ\w*|reason|motivo|witness\w*|responsible|responsavel\w*|user_name|executed_by\w*|contact\w*|usuario|details|detalhe)($|_)/';
    $permitidos = [
        'modules.name' => 'nome do módulo', 'user_groups.name' => 'nome do grupo', 'chat_channel_categories.name' => 'categoria',
        'chat_custom_emojis.name' => 'nome do emoji', 'doc_document_categories.name' => 'categoria', 'doc_hospitals.name' => 'hospital',
        'doc_hospitals.address' => 'hospital', 'doc_hospitals.phone' => 'hospital', 'doc_indicators.name' => 'indicador',
        'man_hospitals.name' => 'hospital', 'man_hospitals.address' => 'hospital', 'man_hospitals.phone' => 'hospital',
        'man_sectors.name' => 'setor', 'man_equipment_categories.name' => 'categoria', 'man_equipment.name' => 'equipamento',
        'man_parts.name' => 'peça', 'man_qr_locations.name' => 'local', 'plan_board_columns.name' => 'coluna', 'plan_boards.name' => 'quadro',
        'plan_templates.name' => 'modelo', 'rh_departments.name' => 'departamento', 'rh_recruitment_steps.name' => 'etapa',
        'rh_rewards.name' => 'brinde', 'rh_shift_templates.name' => 'modelo de escala', 'rh_vaccines.name' => 'vacina',
        'rh_vaccines.notes' => 'nota do catálogo', 'rh_onboarding_templates.name' => 'modelo', 'enf_procedimentos.nome' => 'procedimento',
        'intra_layouts.name' => 'layout', 'brand_themes.name' => 'tema', 'doc_sectors.name' => 'setor', 'schema_migrations.notes' => 'migração',
        'doc_document_history.summary' => 'resumo gerado', 'rh_vaccines.serology' => 'catálogo',
        'doc_documents.issuing_body' => 'órgão emissor', 'man_equipment_calibrations.responsible_body' => 'empresa calibradora',
        'rh_digital_signatures.content_hash' => 'hash do documento', 'rh_onboarding_template_items.responsible_role' => 'papel (RH, gestor...)',
    ];
    $suspeitos = [];
    foreach ($cat['tabelas'] ?? [] as $t => $def) {
        foreach (array_keys($def['manter'] ?? []) as $col) {
            if (preg_match($pessoal, $col) && !isset($permitidos["{$t}.{$col}"])) {
                $suspeitos[] = "{$t}.{$col}";
            }
        }
    }
    ok($suspeitos === [], '"manter" sem coluna com cara de dado pessoal fora da lista justificada' . ($suspeitos ? ': ' . implode(', ', $suspeitos) : ''));

    secao('Anonimizador: recusas');
    banco_sentinela($P . '_portal');
    $srv->exec("CREATE TABLE `{$P}_portal`.settings (setting_key VARCHAR(120) PRIMARY KEY, setting_value TEXT)");
    $srv->exec("INSERT INTO `{$P}_portal`.settings VALUES ('ambiente.copia_anonimizavel', '{$P}_portal')");
    [$rc, , $err] = anonimizar($P . '_portal', ['--aplicar']);
    ok($rc === 1 && str_contains($err, 'configurado em config.php') && sentinela_intacta($P . '_portal'), 'recusa o banco do config.php, mesmo marcado');
    [$rc, , $err] = anonimizar($SEM, ['--aplicar']);
    ok($rc === 1 && str_contains($err, 'não está marcado como cópia'), 'recusa banco sem a marca de cópia');

    // Cópia do banco semeado, como uma restauração de dump.
    $COPIA = $P . '_copia';
    apagar_banco($COPIA);
    $srv->exec("CREATE DATABASE `{$COPIA}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $c = amb_conexao();
    $cred = ($c['host'] !== '' ? '-h ' . escapeshellarg($c['host']) . ' -P ' . escapeshellarg($c['port']) . ' ' : '')
          . '-u ' . escapeshellarg($c['user']) . ($c['pass'] !== '' ? ' -p' . escapeshellarg($c['pass']) : '');
    exec("mysqldump {$cred} --single-transaction --routines --triggers {$SEM} | mysql {$cred} {$COPIA}", $o, $rcDump);
    ok($rcDump === 0, 'cópia do banco semeado restaurada em ' . $COPIA);

    $srv->exec("INSERT INTO `{$COPIA}`.settings (setting_key, setting_value) VALUES ('ambiente.copia_anonimizavel', 'outro_banco')");
    [$rc, , $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 1, 'recusa marca de cópia com o nome de outro banco (veio num dump)');
    $srv->exec("UPDATE `{$COPIA}`.settings SET setting_value = '{$COPIA}' WHERE setting_key = 'ambiente.copia_anonimizavel'");

    secao('Anonimizador: um valor marcado em cada coluna de texto');
    // Uma linha nova por tabela com um valor marcado em cada coluna de texto
    // que o catálogo manda trocar (e em todas, nas tabelas que ele apaga).
    $cols = colunas_texto($COPIA);
    $checks = [];
    foreach ($srv->query("SELECT table_name, constraint_name, check_clause FROM information_schema.check_constraints WHERE constraint_schema = '{$COPIA}'")->fetchAll() as $ck) {
        $ck = array_change_key_case($ck, CASE_LOWER);
        if (preg_match('/json_valid\(`?(\w+)`?\)/i', (string) $ck['check_clause'], $mm)) {
            $checks[$ck['table_name']][$mm[1]] = true;
        }
    }
    $marcas = [];       // [tabela, coluna, marca]
    $n = 0;
    $srv->exec('SET FOREIGN_KEY_CHECKS = 0');
    $srv->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES'");
    $falhouInserir = [];
    foreach ($cols as $t => $cc) {
        $def = $cat['tabelas'][$t] ?? null;
        if ($def === null) {
            continue;
        }
        $apaga = isset($def['apagar']);
        if (!$apaga && empty($def['regras'])) {
            continue;
        }
        $linha = [];
        foreach ($cc as $col => $i) {
            if (str_contains((string) $i['x'], 'auto_increment')) {
                continue;
            }
            $n++;
            $d = $i['d'];
            $marcar = in_array($d, $tipos, true) && ($apaga || isset($def['regras'][$col]));
            if ($marcar) {
                $len = (int) ($i['l'] ?? 0);
                $marca = 'QXZ' . sprintf('%05d', $n);
                if ($len > 0 && $len < 8) {
                    $marca = substr('QZ' . $n, 0, $len);
                }
                $valor = isset($checks[$t][$col]) ? json_encode(['m' => $marca]) : $marca;
                $marcas[] = [$t, $col, $marca];
                $linha[$col] = $valor;
                continue;
            }
            $linha[$col] = match (true) {
                $d === 'enum'                                     => trim(explode(',', substr($i['ct'], 5, -1))[0], "'"),
                $d === 'set'                                      => '',
                in_array($d, $tipos, true)                        => isset($checks[$t][$col]) ? '[]' : substr('n' . $n, 0, max(1, (int) ($i['l'] ?? 8))),
                $d === 'tinyint'                                  => 1,
                $d === 'smallint'                                 => 20000 + $n % 10000,
                in_array($d, ['int', 'mediumint', 'bigint'], true) => 800000 + $n,
                in_array($d, ['decimal', 'float', 'double'], true) => 1,
                $d === 'date'                                     => '2001-02-03',
                in_array($d, ['datetime', 'timestamp'], true)     => '2001-02-03 04:05:06',
                $d === 'time'                                     => '01:02:03',
                $d === 'year'                                     => 2001,
                default                                           => null,
            };
            // Data de nascimento e salário também são marcados (não são texto).
            if ($col === 'birth_date') {
                $linha[$col] = '1901-01-01';
            }
            if ($col === 'salary') {
                $linha[$col] = 98765.43;
            }
        }
        $sql = "INSERT INTO `{$COPIA}`.`{$t}` (`" . implode('`, `', array_keys($linha)) . '`) VALUES (' . implode(', ', array_fill(0, count($linha), '?')) . ')';
        try {
            $srv->prepare($sql)->execute(array_values($linha));
        } catch (Throwable $e) {
            $falhouInserir[] = "{$t}: " . $e->getMessage();
        }
    }
    $srv->exec('SET FOREIGN_KEY_CHECKS = 1');
    ok($falhouInserir === [], count($marcas) . ' valor(es) marcado(s) inseridos em ' . count(array_unique(array_column($marcas, 0))) . ' tabela(s)'
        . ($falhouInserir ? ' — falhou: ' . implode(' | ', array_slice($falhouInserir, 0, 4)) : ''));

    /** Onde as marcas aparecem (tabela.coluna), em TODAS as colunas de texto de TODAS as tabelas. */
    $varrer = function (string $b) use ($marcas, $tipos): array {
        global $srv;
        $achou = [];
        foreach (colunas_texto($b) as $t => $cc) {
            foreach ($cc as $col => $i) {
                if (!in_array($i['d'], $tipos, true)) {
                    continue;
                }
                $q = (int) $srv->query("SELECT COUNT(*) FROM `{$b}`.`{$t}` WHERE `{$col}` LIKE '%QXZ%'")->fetchColumn();
                if ($q > 0) {
                    $achou[] = "{$t}.{$col}";
                }
            }
        }
        foreach ($marcas as [$t, $col, $m]) {
            if (strlen($m) < 8) {
                $st = $srv->prepare("SELECT COUNT(*) FROM `{$b}`.`{$t}` WHERE `{$col}` = ?");
                $st->execute([$m]);
                if ((int) $st->fetchColumn() > 0) {
                    $achou[] = "{$t}.{$col} (marca curta)";
                }
            }
        }
        foreach (['rh_employees', 'rh_employee_dependents'] as $t) {
            if ((int) $srv->query("SELECT COUNT(*) FROM `{$b}`.`{$t}` WHERE birth_date = '1901-01-01'")->fetchColumn() > 0) {
                $achou[] = "{$t}.birth_date";
            }
        }
        if ((int) $srv->query("SELECT COUNT(*) FROM `{$b}`.rh_salary_history WHERE salary = 98765.43")->fetchColumn() > 0) {
            $achou[] = 'rh_salary_history.salary';
        }
        return array_values(array_unique($achou));
    };
    $antes = $varrer($COPIA);
    ok(count($antes) >= 100, 'a varredura acha as marcas ANTES de anonimizar (' . count($antes) . ' coluna(s)) — o teste enxerga o que procura');

    // Valores pessoais do banco semeado (fictícios) que também não podem sobrar.
    $sem = [];
    foreach ($srv->query("SELECT full_name, cpf, birth_date FROM `{$SEM}`.rh_employees")->fetchAll() as $e) {
        $sem[] = $e['full_name'];
        $sem[] = $e['cpf'];
        $sem[] = amb_cpf_formatado($e['cpf']);
    }
    foreach ($srv->query("SELECT paciente FROM `{$SEM}`.enf_cirurgias")->fetchAll(PDO::FETCH_COLUMN) as $pac) {
        $sem[] = $pac;
    }

    secao('Anonimizador: prévia e --aplicar');
    $r0 = retrato($COPIA);
    [$rc, $out, $err] = anonimizar($COPIA);
    ok($rc === 0 && str_contains($out, 'PRÉVIA'), 'prévia roda' . ($rc ? " — {$err}" : ''));
    ok(retrato($COPIA) === $r0 && count($varrer($COPIA)) === count($antes), 'prévia não grava nada');
    $vazou = array_filter(array_merge(array_column($marcas, 2), $sem), fn ($v) => strlen($v) >= 8 && str_contains($out . $err, $v));
    ok($vazou === [], 'prévia não mostra nenhum valor (só nomes de tabela/coluna e contagens)');

    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 0 && str_contains($out, 'Cópia anonimizada'), '--aplicar roda' . ($rc ? " — {$err}" : ''));
    $vazou = array_filter(array_merge(array_column($marcas, 2), $sem), fn ($v) => strlen($v) >= 8 && str_contains($out . $err, $v));
    ok($vazou === [], '--aplicar não mostra nenhum valor');

    $depois = $varrer($COPIA);
    ok($depois === [], 'varredura em todas as colunas de texto de todas as tabelas: nenhum valor marcado sobrou'
        . ($depois ? ' — sobrou em: ' . implode(', ', $depois) : ''));

    $restos = [];
    foreach (colunas_texto($COPIA) as $t => $cc) {
        foreach ($cc as $col => $i) {
            if (!in_array($i['d'], $tipos, true)) {
                continue;
            }
            foreach ($sem as $v) {
                $st = $srv->prepare("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` WHERE `{$col}` LIKE ?");
                $st->execute(['%' . $v . '%']);
                if ((int) $st->fetchColumn() > 0) {
                    $restos["{$t}.{$col}"] = true;
                }
            }
        }
    }
    ok($restos === [], 'nenhum nome, CPF ou paciente do banco semeado sobrou' . ($restos ? ' — em: ' . implode(', ', array_keys($restos)) : ''));
    $nascIguais = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_employees c JOIN `{$SEM}`.rh_employees s ON s.id = c.id WHERE c.birth_date = s.birth_date")->fetchColumn();
    ok($nascIguais === 0, 'nenhuma data de nascimento ficou igual');

    $hashes = $srv->query("SELECT password_hash FROM `{$COPIA}`.users WHERE password_hash IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN);
    $boas = array_filter($hashes, fn ($h) => password_verify(AMB_SENHA_TESTE, (string) $h));
    ok(count($hashes) > 0 && count($boas) === count($hashes), 'todas as senhas viraram a senha de teste (' . count($hashes) . ' conta(s))');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.users WHERE two_factor_secret IS NOT NULL OR two_factor_enabled = 1")->fetchColumn() === 0, 'nenhum segredo de 2FA ficou');
    $cfg = $srv->query("SELECT setting_key FROM `{$COPIA}`.settings")->fetchAll(PDO::FETCH_COLUMN);
    ok(!array_filter($cfg, fn ($k) => preg_match('/^(mail\.(?!enabled$|layout\.)|ia\.chave)/', $k)) && in_array('mail.enabled', $cfg, true), 'configurações de e-mail e chave do assistente saíram; e-mail desligado');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_complaints")->fetchColumn() === 0
        && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.audit_log")->fetchColumn() === 0
        && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.chat_messages")->fetchColumn() === 0, 'canal de denúncias, auditoria e mensagens do chat vazios');
    $logins = $srv->query("SELECT u.username, e.cpf FROM `{$COPIA}`.users u JOIN `{$COPIA}`.rh_user_profile p ON p.user_id = u.id JOIN `{$COPIA}`.rh_employees e ON e.id = p.employee_id WHERE u.id <= 20")->fetchAll();
    ok($logins !== [] && !array_filter($logins, fn ($l) => $l['username'] !== $l['cpf']), 'contas de funcionário: login = CPF fictício novo');
    ok(!array_filter($srv->query("SELECT cpf FROM `{$COPIA}`.rh_employees")->fetchAll(PDO::FETCH_COLUMN), fn ($c) => !preg_match('/^000\d{8}$/', (string) $c) || substr((string) $c, 9) !== amb_cpf_dv(substr((string) $c, 0, 9))),
        'CPFs fictícios da cópia começam com 000 e têm dígitos válidos');

    [$rc, , $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 0 && $varrer($COPIA) === [], 'rodar de novo não quebra (pode ser repetido)');

    secao('Anonimizador: tabela nova com dado pessoal');
    $srv->exec("CREATE TABLE `{$COPIA}`.x_tabela_nova (id INT PRIMARY KEY, nome_paciente VARCHAR(100))");
    $srv->exec("INSERT INTO `{$COPIA}`.x_tabela_nova VALUES (1, 'QXZ99999')");
    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 1 && str_contains($out, 'x_tabela_nova') && str_contains($err, 'fora do catálogo'), 'tabela fora do catálogo: --aplicar recusa e a prévia a lista');
    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar', '--esvaziar-desconhecidas']);
    ok($rc === 0 && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.x_tabela_nova")->fetchColumn() === 0, 'com --esvaziar-desconhecidas, as linhas dela saem');
    $srv->exec("ALTER TABLE `{$COPIA}`.users ADD COLUMN x_apelido VARCHAR(80) NULL");
    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar', '--esvaziar-desconhecidas']);
    ok($rc === 1 && str_contains($out, 'users.x_apelido'), 'coluna de texto nova numa tabela conhecida: recusa sempre');

    if (in_array('tela', $SO, true)) {
        secao('Anonimizador: a cópia anonimizada funciona na tela');
        $srv->exec("ALTER TABLE `{$COPIA}`.users DROP COLUMN x_apelido");
        subir_servidor($COPIA);
        try {
            $cl = new Cliente("http://127.0.0.1:{$PORTA}", $TMP);
            [$st, $pag, $url] = $cl->entrar('admin', AMB_SENHA_TESTE);
            ok($st === 200 && !str_contains($url, 'a=login') && erro_php($pag) === null, "admin entra na cópia com a senha de teste");
            $cpf = (string) $srv->query("SELECT u.username FROM `{$COPIA}`.users u JOIN `{$COPIA}`.rh_user_profile p ON p.user_id = u.id WHERE u.active = 1 AND u.force_password_change = 0 LIMIT 1")->fetchColumn();
            $cl = new Cliente("http://127.0.0.1:{$PORTA}", $TMP);
            [$st, $pag, $url] = $cl->entrar($cpf, AMB_SENHA_TESTE);
            ok($cpf !== '' && !str_contains($url, 'a=login'), 'funcionário entra com o CPF fictício novo e a senha de teste');
            [$st, $pag] = $cl->req('index.php?m=rh&page=my');
            ok($st === 200 && erro_php($pag) === null, 'Minha Área do funcionário abre sem erro');
        } finally {
            parar_servidor();
        }
    }
}

// ===========================================================================

if (!$MANTER) {
    foreach (array_keys($criados) as $b) {
        apagar_banco($b);
    }
}
exec('rm -rf ' . escapeshellarg($TMP));

echo "\n" . ($falhas ? 'FALHOU' : 'PASSOU') . ": {$passou} ok, " . count($falhas) . " falha(s)\n";
foreach ($falhas as $f) {
    echo "  - {$f}\n";
}
exit($falhas ? 1 : 0);
