<?php
/**
 * Testes do ambiente de testes: scripts/ambiente-testes.php (banco com dados
 * fictícios) e scripts/anonimizar-copia.php (cópia da produção).
 *
 * Uso:
 *   php tests/ambiente/testar.php [--banco=PREFIXO] [--porta=N] [--manter]
 *                                 [--so=semeador,tela,navegador,anonimizador]
 *
 *   --banco   prefixo dos bancos criados e apagados aqui (padrão unificar_teste_ambiente;
 *             são criados <prefixo>_portal, _alheio, _vazio, _sem, _int, _copia...)
 *   --porta   porta do php -S para os testes pela tela (padrão 18740; o Moodle
 *             falso usa a seguinte)
 *   --manter  não apaga os bancos no fim (para inspecionar)
 *
 * Sai 0 quando tudo passa; 1 com a lista do que falhou.
 *
 * O que é conferido:
 *   SEMEADOR — recusa o banco do config.php (pelo valor com e sem a variável
 *   UNIFICAR_DB_NAME) e o nome dele com outra caixa (UNIFICAR_... no Linux é
 *   outro banco e o esquema falhava no meio), recusa nome que difere de um
 *   banco existente só na caixa, recusa banco alheio mesmo com --recriar,
 *   recusa recriar sem --recriar, aceita banco vazio, --portal-de-testes só
 *   com a marca; um semeio MORTO no meio do esquema (o processo é derrubado de
 *   verdade) é reconhecido e zerado pelo --recriar; um semeio morto DEPOIS da
 *   marca "semeando" em settings (dados pela metade) é apontado como "parou
 *   no meio", também com --portal-de-testes; semeia; --recriar dá o
 *   mesmo resultado (idempotente); os casos das correções saem como esperado
 *   pelas regras DO SISTEMA (vacinas, 29/02, revisão 31/08 + 6 meses,
 *   chamados nos dias 29 a 31, R68, R31); férias coerentes (gozo depois do
 *   período aquisitivo e dentro do concessivo), também num semeio feito daqui
 *   a 200 dias (faketime, obrigatório); layouts e documentos com fonte e
 *   tamanho; nenhum CPF fora do padrão 000.000.0XX-XX.
 *   TELA — com o PHP de verdade (php -S): cada perfil entra com a sua senha
 *   e percorre as páginas do menu de cada módulo sem erro de PHP; quem não
 *   pode, não entra (sem acesso, leitor da Intranet, conta do Moodle sem
 *   Moodle, conta desativada); a conta CPF + nascimento cai na troca de senha;
 *   os roteiros do guia que dependem dos dados semeados (pedido de férias da
 *   Gabriela em 29/02/2032; o que o leitor da Intranet vê) funcionam como o
 *   guia diz.
 *   NAVEGADOR — no Chromium do Playwright do webapp, com o Quill 2.0.3 local
 *   (tests/ambiente/navegador.mjs): cada documento semeado da Intranet e do
 *   Documentos é aberto e salvo sem mexer, duas vezes — nenhuma versão nova
 *   (o que os testadores conferem no R31) —, e um documento novo nasce com a
 *   fonte e o tamanho do layout. Precisa do webapp instalado (pnpm install
 *   --frozen-lockfile --offline); sem ele, FALHA (para não passar sem rodar,
 *   tire "navegador" do --so de propósito).
 *   ANONIMIZADOR — recusa o banco do portal e banco sem a marca de cópia; o
 *   catálogo cobre TODA coluna de texto de TODA tabela do esquema; numa cópia
 *   do banco semeado com um valor MARCADO em TODAS as colunas de texto de
 *   TODAS as tabelas (uma linha nova por tabela, sem olhar o catálogo —
 *   inclusive denúncias, chat e auditoria), a prévia não grava nada nem
 *   mostra valor, e depois do --aplicar as colunas onde sobrou valor marcado
 *   são EXATAMENTE as da lista revisada e congelada aqui (MANTER_REVISADO);
 *   nem CPF, nome ou nascimento semeados sobram; as datas de cada funcionário
 *   andam todas o mesmo tanto (intervalos mantidos) e nenhuma fica igual —
 *   conferido em TODA coluna de data das tabelas com datas deslocadas, sem
 *   exceção: anda com a pessoa (e a hora vira 00:00:00), é de registro do
 *   sistema e vira o dia da anonimização, ou é o nascimento fictício, que não
 *   anda; com a cópia "envelhecida" como a da produção (cadastro em lote na
 *   implantação, dependentes, histórico de renovação), um ATACANTE que só tem
 *   a cópia e o script não recupera nenhuma data original pelos caminhos
 *   conhecidos (nascimento, nascimento do dependente, updated_at/ON UPDATE,
 *   colunas de registro, cadastro em lote, tabela ligada por chave estrangeira);
 *   cargo/setor, gênero e contrato são embaralhados; atestados, advertências,
 *   elogios, pontuações e salários saem; a Busca Fonada tem datas deslocadas
 *   e procedimento trocado; configurações: só chaves exatas conhecidas (uma
 *   chave desconhecida sob cada prefixo antigo sai); senhas = senha de teste;
 *   tabela nova com dado pessoal faz recusar.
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
$SO = isset($opt['so']) ? explode(',', (string) $opt['so']) : ['semeador', 'tela', 'navegador', 'anonimizador'];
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
$INT = $P . '_int';
registrar($P . '_portal', $P . '_alheio', $P . '_vazio', $SEM, $INT, $P . '_outro', $P . '_copia',
    strtoupper($P . '_portal'), strtoupper($P . '_vazio'));

/** A "situacao" da marca ambiente.testes em settings, lida aqui (sem depender do script testado), ou null. */
function situacao_semeado(string $b): ?string
{
    global $srv;
    try {
        $v = $srv->query("SELECT setting_value FROM `{$b}`.settings WHERE setting_key = 'ambiente.testes'")->fetchColumn();
    } catch (Throwable) {
        return null;
    }
    $d = is_string($v) ? json_decode($v, true) : null;
    return is_array($d) && is_string($d['situacao'] ?? null) ? $d['situacao'] : null;
}

/** Os bancos do servidor com exatamente este nome (sem a comparação sem maiúsculas do information_schema). */
function banco_existe_exato(string $b): bool
{
    global $srv;
    return in_array($b, $srv->query('SELECT schema_name FROM information_schema.schemata')->fetchAll(PDO::FETCH_COLUMN), true);
}

if (in_array('semeador', $SO, true) || in_array('tela', $SO, true) || in_array('navegador', $SO, true) || in_array('anonimizador', $SO, true)) {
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

    // O nome do portal em maiúsculas passava por "é o portal" (comparação sem
    // maiúsculas), mas no Linux é OUTRO banco: o esquema falhava no meio
    // (errno 121 nas chaves estrangeiras) e deixava um banco pela metade.
    $maiusc = strtoupper($P . '_portal');
    $tabelasPortal = amb_qtd_tabelas($srv, $P . '_portal');
    [$rc, , $err] = semear($maiusc, ['--recriar', '--portal-de-testes']);
    ok($rc === 1 && str_contains($err, 'só nas maiúsculas') && !banco_existe_exato($maiusc)
        && amb_qtd_tabelas($srv, $P . '_portal') === $tabelasPortal && amb_marcado_como_semeado($srv, $P . '_portal'),
        'nome do portal em MAIÚSCULAS com --portal-de-testes: recusa, não cria banco nenhum e o portal fica intacto' . ($rc !== 1 ? " — rc {$rc}: {$err}" : ''));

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
    [$rc, , $err] = semear(strtoupper($P . '_vazio'));
    ok($rc === 1 && str_contains($err, 'só nas maiúsculas') && !banco_existe_exato(strtoupper($P . '_vazio')),
        'nome que difere de um banco existente (o recém-semeado) só na caixa: recusa e não cria nada');

    secao('Semeador: semeio que para no meio');
    // O semeador roda num grupo de processos próprio (setsid) e é derrubado,
    // junto com o banco-local.php, quando o esquema já tem algumas tabelas —
    // como uma queda de energia ou um Ctrl+C no meio.
    apagar_banco($INT);
    $envInt = getenv();
    unset($envInt['UNIFICAR_DB_NAME']);
    $envInt['UNIFICAR_CONFIG'] = $CONFIG;
    $pInt = proc_open(['setsid', PHP_BINARY, 'scripts/ambiente-testes.php', $INT],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipesInt, $RAIZ, $envInt);
    $pidInt = (int) proc_get_status($pInt)['pid'];
    $derrubou = false;
    for ($i = 0; $i < 3000; $i++) {
        if (banco_existe_exato($INT) && amb_qtd_tabelas($srv, $INT) >= 3) {
            posix_kill(-$pidInt, SIGKILL);
            $derrubou = true;
            break;
        }
        if (!proc_get_status($pInt)['running']) {
            break;
        }
        usleep(5000);
    }
    proc_close($pInt);
    $tInt = banco_existe_exato($INT) ? amb_qtd_tabelas($srv, $INT) : 0;
    ok($derrubou && $tInt > 0 && !amb_marcado_como_semeado($srv, $INT),
        "semeio derrubado no meio do esquema: o banco ficou pela metade ({$tInt} tabela(s), sem a marca em settings)");
    [$rc, , $err] = semear($INT);
    ok($rc === 1 && str_contains($err, 'parou no meio') && str_contains($err, '--recriar'),
        'banco pela metade, sem --recriar: recusa e diz para rodar com --recriar' . ($rc !== 1 || !str_contains($err, 'parou no meio') ? " — {$err}" : ''));
    [$rc, , $err] = semear($INT, ['--recriar']);
    ok($rc === 0 && amb_marcado_como_semeado($srv, $INT), 'banco pela metade, com --recriar: zera e semeia' . ($rc ? " — {$err}" : ''));
    apagar_banco($INT);
    banco_sentinela($INT);
    // A mesma marca que o semeador grava no comentário, mas com o nome de outro banco (veio de outro lugar).
    $srv->exec("ALTER DATABASE `{$INT}` COMMENT " . $srv->quote(json_encode(['marca' => 'ambiente.testes', 'banco' => $P . '_outro_nome',
        'script' => 'scripts/ambiente-testes.php'], JSON_UNESCAPED_SLASHES)));
    [$rc, , $err] = semear($INT, ['--recriar']);
    ok($rc === 1 && sentinela_intacta($INT), 'a marca do comentário com o nome de OUTRO banco não vale (banco alheio fica intacto)');
    apagar_banco($INT);

    // Derrubado DEPOIS da marca em settings ("situacao": "semeando"), já com
    // parte dos dados: rodar de novo dizia só "já existe (criado por este
    // script)", sem avisar que o ambiente estava pela metade — e o portal abria.
    $pInt = proc_open(['setsid', PHP_BINARY, 'scripts/ambiente-testes.php', $INT],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipesInt, $RAIZ, $envInt);
    $pidInt = (int) proc_get_status($pInt)['pid'];
    $derrubou = false;
    for ($i = 0; $i < 6000; $i++) {
        try {
            $comDados = banco_existe_exato($INT) && situacao_semeado($INT) === 'semeando'
                && (int) $srv->query("SELECT COUNT(*) FROM `{$INT}`.rh_employees")->fetchColumn() > 0;
        } catch (Throwable) {
            $comDados = false;
        }
        if ($comDados) {
            posix_kill(-$pidInt, SIGKILL);
            $derrubou = true;
            break;
        }
        if (!proc_get_status($pInt)['running']) {
            break;
        }
        usleep(5000);
    }
    proc_close($pInt);
    ok($derrubou && amb_marcado_como_semeado($srv, $INT) && situacao_semeado($INT) === 'semeando',
        'semeio derrubado depois da marca "semeando" em settings: o banco ficou com dados pela metade');
    [$rc, , $err] = semear($INT);
    ok($rc === 1 && str_contains($err, 'parou no meio') && str_contains($err, '--recriar'),
        'marca "semeando", sem --recriar: recusa dizendo que o semeio PAROU NO MEIO (não só "já existe")' . ($rc !== 1 || !str_contains($err, 'parou no meio') ? " — {$err}" : ''));
    [$rc, , $err] = semear($INT, ['--portal-de-testes'], ['UNIFICAR_DB_NAME' => $INT]);
    ok($rc === 1 && str_contains($err, 'parou no meio') && str_contains($err, '--recriar --portal-de-testes'),
        'o mesmo no banco do portal (--portal-de-testes): diz que parou no meio e como zerar' . ($rc !== 1 || !str_contains($err, 'parou no meio') ? " — {$err}" : ''));
    [$rc, , $err] = semear($INT, ['--recriar']);
    ok($rc === 0 && situacao_semeado($INT) === 'pronto', 'marca "semeando", com --recriar: zera e semeia até "pronto"' . ($rc ? " — {$err}" : ''));
    [$rc, , $err] = semear($INT);
    ok($rc === 1 && !str_contains($err, 'parou no meio') && str_contains($err, 'semeio completo'), 'semeio completo, sem --recriar: recusa sem falar em "parou no meio"');
    apagar_banco($INT);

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
    // Férias coerentes: um gozo antes do próprio período aquisitivo (as do João
    // começavam em 29/02/2024 com período de 15/09/2024 a 14/09/2025) parece
    // defeito do sistema para quem testa o RH; um período fixo fica, com o
    // tempo, fora do concessivo (os 12 meses seguintes a ele).
    $feriasCoerentes = function (string $b): array {
        global $srv;
        $r = $srv->query("SELECT COUNT(*) n, SUM(period_start < period_end AND start_date >= period_end AND start_date <= period_end + INTERVAL 12 MONTH) boas
                            FROM `{$b}`.rh_vacations")->fetch();
        return [(int) $r['n'], (int) $r['boas']];
    };
    [$nF, $boasF] = $feriasCoerentes($SEM);
    ok($nF >= 3 && $boasF === $nF, "férias: todo gozo começa depois do período aquisitivo e dentro do concessivo ({$boasF} de {$nF})");
    // O mesmo num semeio feito daqui a 200 dias (o ambiente é zerado de tempos em tempos).
    $FUT = $P . '_fut';
    registrar($FUT);
    apagar_banco($FUT);
    exec('command -v faketime', $saidaFt, $rcFt);
    if (ok($rcFt === 0, 'faketime instalado (apt install faketime) para semear num dia futuro')) {
        $dataFut = date('Y-m-d', strtotime('+200 days')) . ' 10:00:00';
        $envFut = getenv();
        unset($envFut['UNIFICAR_DB_NAME']);
        $envFut['UNIFICAR_CONFIG'] = $CONFIG;
        $pFut = proc_open(['faketime', $dataFut, PHP_BINARY, 'scripts/ambiente-testes.php', $FUT], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipesFut, $RAIZ, $envFut);
        stream_get_contents($pipesFut[1]);
        $errFut = (string) stream_get_contents($pipesFut[2]);
        $rcFut = proc_close($pFut);
        [$nF, $boasF] = $rcFut === 0 ? $feriasCoerentes($FUT) : [0, 0];
        ok($rcFut === 0 && $nF >= 3 && $boasF === $nF, "semeado em {$dataFut} (faketime): férias coerentes ({$boasF} de {$nF})" . ($rcFut ? " — {$errFut}" : ''));
        apagar_banco($FUT);
    }
    $rev = (string) ($c['doc_revisao']['next_review_date'] ?? '');
    ok(substr((string) ($c['doc_revisao']['expiration_date'] ?? ''), 5) === '08-31' && in_array(substr($rev, 5), ['02-28', '02-29'], true)
        && $rev === ($c['doc_revisao']['pela_regra'] ?? ''), "documento com validade 31/08 e revisão de 6 meses: próxima revisão {$rev} (fim de fevereiro, regra do sistema)");
    $treino = (string) ($c['treinamento_31_08'] ?? '');
    ok(in_array(substr($treino, 5), ['02-28', '02-29'], true), "treinamento concluído em 31/08 com validade de 6 meses vence em {$treino}");
    ok(($c['os_dias'][29] ?? 0) >= 3 && ($c['os_dias'][30] ?? 0) >= 3 && ($c['os_dias'][31] ?? 0) >= 2, 'chamados abertos nos dias 29, 30 e 31');
    ok(($c['os_meses'] ?? 0) === 6, 'chamados em 6 meses seguidos (painel "OS por mês")');
    ok(!empty($c['r68']), 'Intranet: documento com capa de layout com cabeçalho (R68)');
    ok(!empty($c['r31']), 'Intranet: trecho com cor e fundo no mesmo span (R31)');
    ok(($c['sem_fonte'] ?? -1) === 0 && !empty($c['capa_vazia_nula']),
        'layouts, documentos e versões com fonte e tamanho; capa sem conteúdo próprio gravada como o editor grava (NULL)');
    ok(($c['versoes_diferentes'] ?? 0) >= 2, 'Intranet: o documento com histórico tem versões com conteúdos diferentes (há o que comparar e restaurar)');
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

        // Guia, seção 5: "para testar o pedido de novo, entre como Gabriela e
        // peça férias começando em 29/02/2032". O pedido de 29/02/2028 já
        // está semeado: pedir o mesmo período de novo é recusado.
        $gab = (int) $srv->query("SELECT id FROM `{$SEM}`.rh_employees WHERE cpf = '" . amb_cpf(7) . "'")->fetchColumn();
        $c = new Cliente($base, $TMP);
        [, , $url] = $c->entrar('000.000.007-87', '31121991');
        $c->req('index.php?m=auth&a=security&force=1');
        [, $pag] = $c->req('index.php?m=auth&a=password_save', ['_csrf_token' => $c->csrf, 'new_password' => 'Gabi@Teste26', 'confirm_password' => 'Gabi@Teste26']);
        $c->req('index.php?m=rh&page=my');
        [, $pag] = $c->req('index.php?m=rh&page=vacations&action=request',
            ['_csrf_token' => $c->csrf, 'start_date' => '2028-02-29', 'end_date' => '2028-03-14', 'sold_days' => 0, 'notes' => 'Teste do guia']);
        ok(str_contains($pag, 'já possui férias'), 'Gabriela: pedir de novo as férias de 29/02/2028 (já semeadas) é recusado — o guia não pode mandar pedir essa data');
        $c->req('index.php?m=rh&page=my');
        [, $pag] = $c->req('index.php?m=rh&page=vacations&action=request',
            ['_csrf_token' => $c->csrf, 'start_date' => '2032-02-29', 'end_date' => '2032-03-14', 'sold_days' => 0, 'notes' => 'Teste do guia']);
        $per = $srv->query("SELECT period_start FROM `{$SEM}`.rh_vacations WHERE employee_id = {$gab} AND start_date = '2032-02-29'")->fetchColumn();
        ok(str_contains($pag, 'enviada para aprovação') && $per === '2031-02-28',
            'guia, seção 5: Gabriela pede férias começando em 29/02/2032 e o período aquisitivo gravado começa em 28/02/2031' . ($per !== '2031-02-28' ? " (gravou: " . var_export($per, true) . ')' : ''));

        // Guia, seção 4: o leitor da Intranet lê e exporta TAMBÉM os rascunhos
        // (o módulo mostra todos a quem tem documents.view); não abre editor nem histórico.
        $rasc = (int) $srv->query("SELECT id FROM `{$SEM}`.intra_documents WHERE status = 'draft' LIMIT 1")->fetchColumn();
        $c = new Cliente($base, $TMP);
        $c->entrar('teste.intranet.leitor', AMB_SENHA_TESTE);
        [, $lista] = $c->req('index.php?m=intranet&page=documents');
        $st = [];
        foreach (['view', 'print', 'editor', 'history'] as $pg) {
            [$st[$pg], $corpoPg] = $c->req("index.php?m=intranet&page={$pg}&id={$rasc}");
            $temTexto[$pg] = str_contains($corpoPg, 'Este trecho tem cor de texto');
        }
        ok(str_contains($lista, 'Cor e fundo no mesmo trecho') && $st['view'] === 200 && $temTexto['view'] && $st['print'] === 200
            && $st['editor'] === 403 && $st['history'] === 403,
            'guia, seção 4: o leitor da Intranet vê o rascunho na lista e o abre em ver/imprimir; editor e histórico dão 403 ('
            . implode(', ', array_map(fn ($k, $v) => "{$k} {$v}", array_keys($st), $st)) . ')');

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
// NAVEGADOR (abrir e salvar sem mexer, com o editor de verdade)
// ===========================================================================

/** Roda tests/ambiente/navegador.mjs. @return array<string,mixed> o JSON dele, ou ['erro' => ...] */
function navegador(array $pedido): array
{
    global $RAIZ, $PORTA;
    $p = @proc_open(['node', $RAIZ . '/tests/ambiente/navegador.mjs', "http://127.0.0.1:{$PORTA}", json_encode($pedido)],
        [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $RAIZ);
    if (!is_resource($p)) {
        return ['erro' => 'node não encontrado'];
    }
    $out = (string) stream_get_contents($pipes[1]);
    $err = (string) stream_get_contents($pipes[2]);
    $rc = proc_close($p);
    $linhas = array_values(array_filter(explode("\n", trim($out))));
    $j = json_decode((string) end($linhas), true);
    if (!is_array($j)) {
        return ['erro' => "navegador.mjs saiu com {$rc}: " . substr(trim($err . ' ' . $out), 0, 400)];
    }
    return $j;
}

if (in_array('navegador', $SO, true) && amb_banco_existe($srv, $SEM)) {
    secao('Navegador: abrir e salvar cada documento semeado sem mexer (Chromium + Quill 2.0.3 do webapp)');
    $versoes = fn () => $srv->query("SELECT CONCAT(
            (SELECT GROUP_CONCAT(CONCAT(id, ':', current_version) ORDER BY id) FROM `{$SEM}`.intra_documents), '|',
            (SELECT COUNT(*) FROM `{$SEM}`.intra_document_versions), '|',
            (SELECT GROUP_CONCAT(CONCAT(id, ':', current_version) ORDER BY id) FROM `{$SEM}`.doc_documents), '|',
            (SELECT COUNT(*) FROM `{$SEM}`.doc_document_versions))")->fetchColumn();
    $intra = array_map('intval', $srv->query("SELECT id FROM `{$SEM}`.intra_documents ORDER BY id")->fetchAll(PDO::FETCH_COLUMN));
    $docs = array_map('intval', $srv->query("SELECT id FROM `{$SEM}`.doc_documents WHERE source = 'editor' ORDER BY id")->fetchAll(PDO::FETCH_COLUMN));
    $layout = $srv->query("SELECT default_font, default_font_size FROM `{$SEM}`.intra_layouts WHERE is_default = 1 ORDER BY id LIMIT 1")->fetch();
    $antes = $versoes();
    subir_servidor($SEM);
    try {
        $rI = navegador(['login' => 'teste.intranet.editor', 'senha' => AMB_SENHA_TESTE, 'novo_intranet' => true,
            'alvos' => array_map(fn ($id) => ['modulo' => 'intranet', 'id' => $id, 'vezes' => 2], $intra)]);
        $rD = navegador(['login' => 'teste.qualidade', 'senha' => AMB_SENHA_TESTE,
            'alvos' => array_map(fn ($id) => ['modulo' => 'documentos', 'id' => $id, 'vezes' => 2], $docs)]);
    } finally {
        parar_servidor();
    }
    $erro = $rI['erro'] ?? $rD['erro'] ?? null;
    if (ok($erro === null, 'o navegador rodou' . ($erro !== null ? " — {$erro}" : ''))) {
        $res = array_merge($rI['resultados'] ?? [], $rD['resultados'] ?? []);
        $semQuill = array_filter($res, fn ($r) => empty($r['quill']));
        ok($res !== [] && $semQuill === [], count($res) . ' abertura(s), todas com o editor Quill carregado (não o campo de texto de reserva)');
        $mudou = array_filter($res, fn ($r) => $r['modulo'] === 'intranet'
            ? !str_contains((string) $r['aviso'], 'sem alterações')
            : (!str_contains((string) $r['aviso'], 'atualizado com sucesso') || str_contains((string) $r['aviso'], 'Nova versão')));
        ok($mudou === [], 'abrir e salvar sem mexer: nenhum documento da Intranet (' . count($intra) . ') nem do Documentos (' . count($docs)
            . ') registra versão nova, nem na 1ª nem na 2ª vez' . ($mudou ? ' — ' . implode('; ', array_map(fn ($r) => "{$r['modulo']} {$r['id']} abertura {$r['abertura']}: {$r['aviso']}", $mudou)) : ''));
        ok($versoes() === $antes, 'o banco não ganhou versão nenhuma (contagem e versão atual de cada documento iguais)');
        $fora = array_filter($res, fn ($r) => $r['fonte'] !== $layout['default_font'] || $r['tamanho'] !== $layout['default_font_size']);
        ok($fora === [], "cada documento abre com a fonte e o tamanho do layout ({$layout['default_font']} {$layout['default_font_size']})");
        $novo = $rI['novo'] ?? [];
        ok(($novo['fonte'] ?? null) === $layout['default_font'] && ($novo['tamanho'] ?? null) === $layout['default_font_size'],
            'documento novo da Intranet nasce com a fonte e o tamanho padrão do layout (' . ($novo['fonte'] ?? '?') . ' ' . ($novo['tamanho'] ?? '?') . ')');
        $errosPag = array_merge($rI['erros_da_pagina'] ?? [], $rD['erros_da_pagina'] ?? []);
        ok($errosPag === [], 'nenhum erro de JavaScript nas páginas' . ($errosPag ? ': ' . implode(' | ', array_slice($errosPag, 0, 3)) : ''));
    }
}

// ===========================================================================
// ANONIMIZADOR
// ===========================================================================

/**
 * As colunas de texto em que um valor marcado PODE sobrar depois do --aplicar
 * — a lista revisada à mão e congelada aqui, de propósito fora do catálogo do
 * script: estrutura do sistema e dado institucional (nomes de setores,
 * equipamentos, layouts, catálogos, títulos de documentos...). As que levam
 * texto livre digitado também estão em REVISAR_A_MAO, no script, para a TI
 * revisar à mão antes de liberar a cópia. Mudou o catálogo? Reveja esta lista
 * coluna a coluna; nunca a copie do catálogo.
 */
const MANTER_REVISADO = [
    'brand_themes' => 'description name values_json',
    'chat_channel_categories' => 'name',
    'chat_custom_emojis' => 'name',
    'chat_teams' => 'color',
    'doc_document_acknowledgments' => 'document_status',
    'doc_document_categories' => 'description icon name',
    'doc_document_history' => 'event from_status summary to_status',
    'doc_document_versions' => 'file_type font_family font_size mime_type',
    'doc_documents' => 'category document_code file_type font_family font_size issuing_body legal_basis mime_type title',
    'doc_hospitals' => 'address cnpj name phone',
    'doc_indicator_actions' => 'title',
    'doc_indicator_variables' => 'code label unit',
    'doc_indicators' => 'accreditation benchmark_source category description formula goal name template_slug unit variables',
    'doc_sectors' => 'code description name',
    'enf_cirurgias' => 'contato60_resultado contato90_resultado contato_resultado',
    'enf_procedimentos' => 'nome',
    'enf_tentativas' => 'resultado',
    'intra_document_versions' => 'font_family font_size title',
    'intra_documents' => 'font_family font_size title',
    'intra_layouts' => 'background_path cover_background_path cover_html custom_css default_font default_font_size description font_sizes fonts footer_html header_html logo_path name page_size',
    'man_cleaning_executions' => 'checked_items',
    'man_cleaning_schedules' => 'checklist_items instructions title',
    'man_equipment' => 'asset_code code description manufacturer model name serial_number',
    'man_equipment_calibrations' => 'responsible_body',
    'man_equipment_categories' => 'description name',
    'man_hospitals' => 'address city cnpj name phone state',
    'man_inspection_routes' => 'description locations title',
    'man_maintenance_plans' => 'description title',
    'man_os_attachments' => 'type',
    'man_os_checklists' => 'items title',
    'man_os_history' => 'action',
    'man_parts' => 'code description location name supplier unit',
    'man_qr_locations' => 'description name',
    'man_sectors' => 'description name',
    'man_service_orders' => 'checklist_checked os_number',
    'man_technicians' => 'specialty',
    'meu_eventos' => 'cor',
    'meu_formulario_campos' => 'ajuda opcoes rotulo',
    'meu_formularios' => 'titulo',
    'meu_notas' => 'cor',
    'meu_tarefas' => 'origem',
    'modules' => 'custom_icon icon label name slug',
    'permission_grants' => 'module_slug perm_key',
    'plan_board_cards' => 'color labels',
    'plan_board_columns' => 'color name',
    'plan_boards' => 'labels name',
    'plan_diagram_versions' => 'title',
    'plan_diagrams' => 'title',
    'plan_plan_items' => 'indicator title where_text',
    'plan_plans' => 'sector title',
    'plan_templates' => 'data description icon name',
    'rh_candidates' => 'area',
    'rh_departments' => 'description name',
    'rh_employee_vaccines' => 'dose_label manufacturer result',
    'rh_employees' => 'regional_council',
    'rh_job_positions' => 'description title',
    'rh_onboarding_template_items' => 'description responsible_role title',
    'rh_onboarding_templates' => 'name',
    'rh_recruitment_jobs' => 'description requirements title',
    'rh_recruitment_steps' => 'description name',
    'rh_rewards' => 'description name',
    'rh_schedules' => 'color',
    'rh_shift_templates' => 'color name',
    'rh_survey_questions' => 'help_text options question',
    'rh_surveys' => 'description title',
    'rh_training_catalog' => 'category description title',
    'rh_vaccines' => 'dose_min_from_first_days dose_min_gap_days dose_schedule_days key name notes schedule serology sources target validity_rule',
    'schema_migrations' => 'filename notes',
    'user_groups' => 'description name',
    'user_module_access' => 'module_slug role',
];

/** Colunas de texto (nome => info) das tabelas de verdade de um banco. */
function colunas_texto(string $b): array
{
    global $srv;
    $st = $srv->prepare("SELECT c.table_name t, c.column_name c, c.data_type d, c.character_maximum_length l, c.is_nullable n, c.column_type ct, c.extra x, c.column_key k,
                                c.column_default dflt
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
    $revisarErrado = array_values(array_filter(array_keys($cat['revisar_a_mao'] ?? []), function (string $tc) use ($cat) {
        [$t, $c] = explode('.', $tc) + [1 => ''];
        return !isset($cat['tabelas'][$t]['manter'][$c]);
    }));
    ok(($cat['revisar_a_mao'] ?? []) !== [] && $revisarErrado === [], 'a lista "revisar à mão" só cita colunas que ficam (manter)'
        . ($revisarErrado ? ': ' . implode(', ', $revisarErrado) : ''));
    $chavesCfg = $cat['config_manter']['settings']['chaves'] ?? [];
    $prefixoNaLista = array_filter($chavesCfg, fn ($k) => str_ends_with((string) $k, '.') || str_ends_with((string) $k, '_'));
    ok($chavesCfg !== [] && $prefixoNaLista === [], 'configurações que ficam: só chaves exatas (nenhum prefixo)' . ($prefixoNaLista ? ': ' . implode(', ', $prefixoNaLista) : ''));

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

    // Configurações: chaves desconhecidas sob cada prefixo que a versão
    // anterior mantinha inteiro (têm de sair) e chaves exatas conhecidas (ficam).
    $cfgDesconhecidas = ['backup.destino_senha', 'security.token_api', 'enf.email_ccih', 'chat.webhook_url', 'mail.layout.assinatura',
        'rh.birthdays.intro_html', 'brand.login_message', 'brand.custom_css', 'brand.unit.1.login_message', 'cleanup.x_extra',
        'cron.x_extra', 'notifications.poll_x', 'seguranca.x_extra', 'ambiente.x_extra', 'ia.chave', 'mail.pass'];
    $cfgConhecidas = ['brand.primary' => '#123456', 'backup.keep_daily' => '9', 'security.session_epoch' => '1234567890',
        'brand.unit.2.name' => 'Unidade 2 (teste)', 'enf.resultados_encerram' => '1'];
    $insCfg = $srv->prepare("INSERT INTO `{$COPIA}`.settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
    foreach ($cfgDesconhecidas as $i => $k) {
        $insCfg->execute([$k, 'QXZ9' . sprintf('%04d', $i)]);
    }
    foreach ($cfgConhecidas as $k => $v) {
        $insCfg->execute([$k, $v]);
    }

    secao('Anonimizador: um valor marcado em TODAS as colunas de texto de TODAS as tabelas');
    // Uma linha nova por tabela, com um valor marcado em CADA coluna de texto,
    // sem olhar o catálogo do script (inclusive denúncias, chat e auditoria):
    // se uma coluna ou tabela sensível for reclassificada como "manter", a
    // marca sobra e a comparação com a lista revisada (MANTER_REVISADO, no fim
    // deste arquivo) falha. Chaves estrangeiras apontam para linhas que
    // existem (ou ficam vazias), e as linhas marcadas saem depois da
    // conferência, para a cópia continuar abrindo na tela.
    $cols = colunas_texto($COPIA);
    $checks = [];
    foreach ($srv->query("SELECT table_name, constraint_name, check_clause FROM information_schema.check_constraints WHERE constraint_schema = '{$COPIA}'")->fetchAll() as $ck) {
        $ck = array_change_key_case($ck, CASE_LOWER);
        if (preg_match('/json_valid\(`?(\w+)`?\)/i', (string) $ck['check_clause'], $mm)) {
            $checks[$ck['table_name']][$mm[1]] = true;
        }
    }
    $fks = [];
    foreach ($srv->query("SELECT table_name, column_name, referenced_table_name, referenced_column_name FROM information_schema.key_column_usage
                           WHERE table_schema = '{$COPIA}' AND referenced_table_name IS NOT NULL")->fetchAll() as $fk) {
        $fk = array_change_key_case($fk, CASE_LOWER);
        $fks[$fk['table_name']][$fk['column_name']] = [$fk['referenced_table_name'], $fk['referenced_column_name']];
    }
    $marcas = [];       // [tabela, coluna, marca]
    $inseridos = [];    // [tabela, [coluna da chave primária => valor]]
    $n = 0;
    $srv->exec('SET FOREIGN_KEY_CHECKS = 0');
    $srv->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES'");
    $falhouInserir = [];
    foreach ($cols as $t => $cc) {
        $linha = [];
        $marcasLinha = [];
        foreach ($cc as $col => $i) {
            if (str_contains((string) $i['x'], 'auto_increment')) {
                continue;
            }
            $n++;
            $d = $i['d'];
            if (in_array($d, $tipos, true)) {
                $len = (int) ($i['l'] ?? 0);
                $marca = 'QXZ' . sprintf('%05d', $n);
                if ($len > 0 && $len < 8) {
                    $marca = substr('QZ' . $n, 0, $len);
                }
                $linha[$col] = isset($checks[$t][$col]) ? json_encode(['m' => $marca]) : $marca;
                $marcasLinha[] = [$t, $col, $marca];
                continue;
            }
            if (isset($fks[$t][$col])) {
                [$rt, $rcol] = $fks[$t][$col];
                $existente = $srv->query("SELECT MIN(`{$rcol}`) FROM `{$COPIA}`.`{$rt}`")->fetchColumn();
                $linha[$col] = $i['n'] === 'YES' ? null : ($existente !== null && $existente !== false ? $existente : 800000 + $n);
                continue;
            }
            $linha[$col] = match (true) {
                $d === 'enum'                                     => trim(explode(',', substr($i['ct'], 5, -1))[0], "'"),
                $d === 'set'                                      => '',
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
            try {
                $srv->prepare($sql)->execute(array_values($linha));
            } catch (PDOException $e) {
                // Chave única com as chaves estrangeiras (ex.: canal + membro já existe): ids que não existem.
                if ((int) ($e->errorInfo[1] ?? 0) !== 1062) {
                    throw $e;
                }
                foreach (array_keys($fks[$t] ?? []) as $col) {
                    if ($linha[$col] !== null) {
                        $linha[$col] = 800000 + (++$n);
                    }
                }
                $srv->prepare($sql)->execute(array_values($linha));
            }
            $pk = [];
            foreach ($cc as $col => $i) {
                if ($i['k'] === 'PRI') {
                    $pk[$col] = str_contains((string) $i['x'], 'auto_increment') ? $srv->lastInsertId() : $linha[$col];
                }
            }
            $inseridos[] = [$t, $pk];
            array_push($marcas, ...$marcasLinha);
        } catch (Throwable $e) {
            $falhouInserir[] = "{$t}: " . $e->getMessage();
        }
    }
    $srv->exec('SET FOREIGN_KEY_CHECKS = 1');
    ok($falhouInserir === [] && count(array_unique(array_column($inseridos, 0))) === count($cols),
        count($marcas) . ' valor(es) marcado(s) em ' . count(array_unique(array_column($marcas, 0))) . ' tabela(s); uma linha em cada uma das ' . count($cols) . ' tabelas'
        . ($falhouInserir ? ' — falhou: ' . implode(' | ', array_slice($falhouInserir, 0, 4)) : ''));
    // O procedimento marcado do catálogo fica inativo: o anonimizador sorteia o
    // procedimento das cirurgias do catálogo ATIVO, e um nome marcado ali
    // "sobraria" nas cirurgias por sorteio, não por falha.
    $srv->exec("UPDATE `{$COPIA}`.enf_procedimentos SET ativo = 0 WHERE nome LIKE 'QXZ%'");

    // A cópia "envelhecida" como uma da produção (o semeado tem tudo "agora"):
    // funcionários cadastrados em LOTE na implantação (o mesmo instante para
    // todos), contas e linhas das tabelas do funcionário criadas e alteradas no
    // passado com a mesma hora do dia (como uma rodada do cron), dependentes e
    // o histórico de renovação de cada vencimento (a validade nova é a atual).
    // updated_at vai sempre citado: sem isso o ON UPDATE gravaria "agora".
    $IMPLANTACAO = '2023-03-01 14:22:05';
    $srv->exec("UPDATE `{$COPIA}`.rh_employees SET created_at = '{$IMPLANTACAO}', updated_at = TIMESTAMP(DATE('2024-05-10') + INTERVAL (id % 90) DAY, '10:11:12')");
    $srv->exec("UPDATE `{$COPIA}`.users SET created_at = TIMESTAMP(DATE('2023-03-01') + INTERVAL (id % 90) DAY, '08:00:00'),
                                           updated_at = TIMESTAMP(DATE('2024-06-01') + INTERVAL (id % 90) DAY, '09:30:00')");
    $srv->exec("UPDATE `{$COPIA}`.enf_cirurgias SET created_at = TIMESTAMP(data_cirurgia + INTERVAL 1 DAY, '08:05:00'),
                                                   updated_at = TIMESTAMP(data_cirurgia + INTERVAL 2 DAY, '16:00:00')");
    $insDep = $srv->prepare("INSERT INTO `{$COPIA}`.rh_employee_dependents (employee_id, full_name, birth_date, relationship) VALUES (?, ?, ?, 'filho')");
    foreach ($srv->query("SELECT id FROM `{$COPIA}`.rh_employees ORDER BY id LIMIT 3")->fetchAll(PDO::FETCH_COLUMN) as $k => $eid) {
        $insDep->execute([$eid, 'Dependente Fictício ' . ($k + 1), date('Y-m-d', strtotime('2012-06-01 +' . (40 * $k) . ' days'))]);
    }
    $srv->exec("INSERT INTO `{$COPIA}`.rh_expiration_history (expiration_id, old_expiry_date, new_expiry_date, notes, created_at)
                SELECT id, expiry_date - INTERVAL 12 MONTH, expiry_date, 'Renovação fictícia', TIMESTAMP(expiry_date - INTERVAL 12 MONTH, '15:00:00')
                  FROM `{$COPIA}`.rh_expirations WHERE employee_id IS NOT NULL");
    foreach (colunas_texto($COPIA) as $t => $cc) {
        if ($t === 'rh_employees' || !isset($cc['employee_id'], $cc['id'])) {
            continue;
        }
        $setsEnv = [];
        if (isset($cc['created_at'])) {
            $setsEnv[] = "created_at = TIMESTAMP(DATE('2024-01-15') + INTERVAL (id % 30) DAY, '07:00:03')";
        }
        if (isset($cc['updated_at'])) {
            $setsEnv[] = "updated_at = TIMESTAMP(DATE('2024-02-20') + INTERVAL (id % 30) DAY, '07:00:04')";
        }
        if ($setsEnv) {
            $srv->exec("UPDATE `{$COPIA}`.`{$t}` SET " . implode(', ', $setsEnv));
        }
    }
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_employee_dependents WHERE full_name LIKE 'Dependente Fictício %'")->fetchColumn() === 3
        && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_expiration_history WHERE notes = 'Renovação fictícia'")->fetchColumn() >= 3
        && (int) $srv->query("SELECT COUNT(DISTINCT created_at) FROM `{$COPIA}`.rh_employees")->fetchColumn() === 1,
        'cópia envelhecida como a da produção: cadastro em lote na implantação, 3 dependentes, histórico de renovação dos vencimentos');
    $sensiveis = ['rh_complaints', 'rh_complaint_messages', 'chat_messages', 'audit_log'];
    $antesSens = array_map(fn ($t) => (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn(), $sensiveis);
    ok(min($antesSens) >= 1, 'antes: denúncias, mensagens das denúncias, chat e auditoria TÊM linhas marcadas (a conferência de "vazios" não passa vazia)');

    /** Onde as marcas aparecem (tabela.coluna), em TODAS as colunas de texto de TODAS as tabelas. */
    $varrer = function (string $b) use (&$marcas, $tipos): array {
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
                    $achou[] = "{$t}.{$col}";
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
        $achou = array_values(array_unique($achou));
        sort($achou);
        return $achou;
    };
    $antes = $varrer($COPIA);
    ok(count($antes) >= 400, 'a varredura acha as marcas ANTES de anonimizar (' . count($antes) . ' coluna(s)) — o teste enxerga o que procura');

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
    // Retrato dos quase-identificadores ANTES (com a linha marcada), para conferir os embaralhamentos.
    $multiconjunto = function (string $sql): array {
        global $srv;
        $v = $srv->query($sql)->fetchAll(PDO::FETCH_COLUMN);
        sort($v);
        return $v;
    };
    $tuplasAntes = $multiconjunto("SELECT CONCAT_WS('|', IFNULL(job_position_id, '-'), IFNULL(department_id, '-'), IFNULL(regional_council, '-')) FROM `{$COPIA}`.rh_employees");
    $tuplaPorIdAntes = $srv->query("SELECT id, CONCAT_WS('|', IFNULL(job_position_id, '-'), IFNULL(department_id, '-')) FROM `{$COPIA}`.rh_employees")->fetchAll(PDO::FETCH_KEY_PAIR);
    $generosAntes = $multiconjunto("SELECT IFNULL(gender, '-') FROM `{$COPIA}`.rh_employees");
    $contratosAntes = $multiconjunto("SELECT IFNULL(contract_type, '-') FROM `{$COPIA}`.rh_employees");
    $vinculosAntes = $multiconjunto("SELECT employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL");
    $vinculoPorContaAntes = $srv->query("SELECT user_id, employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL")->fetchAll(PDO::FETCH_KEY_PAIR);
    $apagadas = ['rh_medical_certificates', 'rh_warnings', 'rh_employee_compliments', 'rh_employee_scores', 'rh_salary_history',
                 'rh_reward_redemptions', 'rh_digital_signatures'];
    $antesApagadas = array_map(fn ($t) => (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn(), $apagadas);

    secao('Anonimizador: prévia e --aplicar');
    $r0 = retrato($COPIA);
    [$rc, $out, $err] = anonimizar($COPIA);
    ok($rc === 0 && str_contains($out, 'PRÉVIA'), 'prévia roda' . ($rc ? " — {$err}" : ''));
    ok(retrato($COPIA) === $r0 && $varrer($COPIA) === $antes, 'prévia não grava nada');
    $vazou = array_filter(array_merge(array_column($marcas, 2), $sem), fn ($v) => strlen($v) >= 8 && str_contains($out . $err, $v));
    ok($vazou === [], 'prévia não mostra nenhum valor (só nomes de tabela/coluna e contagens)');
    $revisarNaPrevia = array_filter(array_keys($cat['revisar_a_mao'] ?? []), fn ($tc) => !str_contains($out, $tc));
    ok(str_contains($out, 'revise à mão') && $revisarNaPrevia === [], 'a prévia lista as colunas de texto livre que ficam, para revisar à mão'
        . ($revisarNaPrevia ? ' (faltam: ' . implode(', ', $revisarNaPrevia) . ')' : ''));

    // O retrato da cópia logo antes do --aplicar: só para CONFERIR o que o
    // atacante recupera (ele não tem este banco) e quanto cada data andou.
    $ORIG = $P . '_copia_orig';
    registrar($ORIG);
    apagar_banco($ORIG);
    $srv->exec("CREATE DATABASE `{$ORIG}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    exec("mysqldump {$cred} --single-transaction {$COPIA} | mysql {$cred} {$ORIG}", $o, $rcOrig);
    ok($rcOrig === 0, "retrato da cópia antes do --aplicar em {$ORIG} (só para conferir)");

    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 0 && str_contains($out, 'Cópia anonimizada'), '--aplicar roda' . ($rc ? " — {$err}" : ''));
    $vazou = array_filter(array_merge(array_column($marcas, 2), $sem), fn ($v) => strlen($v) >= 8 && str_contains($out . $err, $v));
    ok($vazou === [], '--aplicar não mostra nenhum valor');
    ok(str_contains($out, 'CPFs da cópia são fictícios') && str_contains($out, 'fora do padrão 000.000.0XX'),
        'o resultado avisa que os CPFs da cópia são fictícios, embora fora do padrão 000.000.0XX do banco fictício');
    ok(str_contains($out, 'continua sendo dado pessoal'), 'o resultado diz o limite: a cópia continua sendo dado pessoal');

    $depois = $varrer($COPIA);
    $revisado = [];
    foreach (MANTER_REVISADO as $t => $cs) {
        foreach (preg_split('/\s+/', trim($cs)) as $c) {
            $revisado[] = "{$t}.{$c}";
        }
    }
    $aMais = array_values(array_diff($depois, $revisado));
    $aMenos = array_values(array_diff($revisado, $depois));
    ok($aMais === [], 'depois do --aplicar, valor marcado só sobra nas ' . count($revisado) . ' colunas da lista revisada (MANTER_REVISADO)'
        . ($aMais ? ' — sobrou TAMBÉM em: ' . implode(', ', $aMais) : ''));
    ok($aMenos === [], 'a lista revisada confere com o que o script mantém (se o script passou a trocar uma delas, tire-a da lista)'
        . ($aMenos ? ': ' . implode(', ', $aMenos) : ''));
    $depoisSens = array_map(fn ($t) => (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn(), $sensiveis);
    ok(max($depoisSens) === 0, 'canal de denúncias (e mensagens), auditoria e mensagens do chat vazios (antes: ' . implode(', ', $antesSens) . ' linha(s))');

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

    secao('Anonimizador: quase-identificadores (os colegas não reconhecem a pessoa)');
    $off = $srv->query("SELECT c.id, DATEDIFF(c.admission_date, o.admission_date) FROM `{$COPIA}`.rh_employees c JOIN `{$ORIG}`.rh_employees o ON o.id = c.id")->fetchAll(PDO::FETCH_KEY_PAIR);
    $foraFaixa = array_filter($off, fn ($d) => $d > -30 || $d < -400);
    $nOrig = (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.rh_employees")->fetchColumn();
    ok(count($off) === $nOrig && $foraFaixa === [], "admissão de cada um dos {$nOrig} funcionário(s) andou de 30 a 400 dias para trás (nenhuma igual à original)");
    ok(count(array_unique($off)) > 1, 'o deslocamento é sorteado por pessoa (não é o mesmo para todos)');
    $srv->exec("DROP TEMPORARY TABLE IF EXISTS `{$ORIG}`.teste_desloc");
    $srv->exec("CREATE TEMPORARY TABLE `{$ORIG}`.teste_desloc (id INT UNSIGNED PRIMARY KEY, d INT NOT NULL)");
    foreach ($off as $id => $d) {
        $srv->exec("INSERT INTO `{$ORIG}`.teste_desloc VALUES (" . (int) $id . ', ' . (int) $d . ')');
    }
    $anonEm = (string) $srv->query("SELECT setting_value FROM `{$COPIA}`.settings WHERE setting_key = 'ambiente.anonimizado_em'")->fetchColumn();
    $NEUTRO = $anonEm . ' 00:00:00';
    // Como chegar ao funcionário de cada tabela com datas deslocadas: a ficha,
    // as tabelas com employee_id e as SEM employee_id ligadas por chave
    // estrangeira a uma delas (a pessoa da linha referenciada).
    $colsCopia = colunas_texto($COPIA);
    $caminho = [];   // tabela => [junção extra, expressão do id do funcionário]
    foreach ($colsCopia as $t => $cc) {
        if ($t === 'rh_employees') {
            $caminho[$t] = ['', 'c.`id`'];
        } elseif (isset($cc['employee_id']) && $t !== 'rh_user_profile' && !isset($cat['tabelas'][$t]['apagar'])) {
            $caminho[$t] = ['', 'c.`employee_id`'];
        }
    }
    foreach ($srv->query("SELECT table_name t, column_name c, referenced_table_name r, referenced_column_name rc FROM information_schema.key_column_usage
                           WHERE table_schema = '{$COPIA}' AND referenced_table_name IS NOT NULL ORDER BY 1, 2")->fetchAll() as $fk) {
        $fk = array_change_key_case($fk, CASE_LOWER);
        if (!isset($caminho[$fk['t']]) && isset($caminho[$fk['r']]) && !isset($cat['tabelas'][$fk['t']]['apagar'])
            && !in_array($fk['t'], ['users', 'enf_cirurgias', 'enf_tentativas', 'rh_user_profile'], true) && isset($colsCopia[$fk['t']]['id'])) {
            $caminho[$fk['t']] = ["JOIN `{$COPIA}`.`{$fk['r']}` ref ON ref.`{$fk['rc']}` = c.`{$fk['c']}`",
                $fk['r'] === 'rh_employees' ? 'ref.`id`' : 'ref.`employee_id`'];
        }
    }
    $formulaNasc = ['nascimento_adulto' => "DATE_ADD('1970-01-01', INTERVAL (c.id * 97) % 11680 DAY)",
                    'nascimento_dependente' => "DATE_ADD('2005-01-01', INTERVAL (c.id * 53) % 5840 DAY)"];
    $ehRegistro = fn (array $i) => stripos((string) ($i['dflt'] ?? ''), 'current_timestamp') === 0 || stripos((string) $i['x'], 'on update') !== false;
    // TODA coluna de data dessas tabelas (sem exceção) cai num dos três casos:
    //   1. anda o deslocamento da pessoa (os intervalos ficam) e, com hora, fica em 00:00:00;
    //   2. é de registro do sistema (created_at, updated_at...): o dia da anonimização, igual em todas as linhas;
    //   3. é o nascimento fictício: o da regra, só do id, sem andar com a pessoa.
    $conferidas = 0;
    $erradas = [];
    $porTipo = ['anda' => 0, 'registro' => 0, 'nascimento' => 0];
    foreach ($caminho as $t => [$junta, $func]) {
        foreach ($colsCopia[$t] as $col => $i) {
            if (!in_array($i['d'], ['date', 'datetime', 'timestamp'], true)) {
                continue;
            }
            $regra = $cat['tabelas'][$t]['regras'][$col] ?? null;
            if ($ehRegistro($i)) {
                $porTipo['registro']++;
                $r = $srv->query("SELECT COUNT(*) total, SUM(NOT (c.`{$col}` <=> " . $srv->quote($NEUTRO) . ")) erradas FROM `{$COPIA}`.`{$t}` c")->fetch();
            } elseif ($regra !== null && isset($formulaNasc[$regra])) {
                $porTipo['nascimento']++;
                $r = $srv->query("SELECT COUNT(*) total, SUM(c.`{$col}` <> {$formulaNasc[$regra]}) erradas FROM `{$COPIA}`.`{$t}` c WHERE c.`{$col}` IS NOT NULL")->fetch();
            } else {
                $porTipo['anda']++;
                $hora = $i['d'] === 'date' ? '0' : "TIME(c.`{$col}`) <> '00:00:00'";
                $r = $srv->query("SELECT COUNT(*) total, SUM(DATEDIFF(c.`{$col}`, o.`{$col}`) <> x.d OR {$hora}) erradas
                                    FROM `{$COPIA}`.`{$t}` c {$junta} JOIN `{$ORIG}`.`{$t}` o ON o.id = c.id JOIN `{$ORIG}`.teste_desloc x ON x.id = {$func}
                                   WHERE c.`{$col}` IS NOT NULL AND o.`{$col}` IS NOT NULL")->fetch();
            }
            $conferidas += (int) $r['total'];
            if ((int) $r['erradas'] > 0) {
                $erradas[] = "{$t}.{$col} ({$r['erradas']} de {$r['total']})";
            }
        }
    }
    ok($conferidas >= 400 && $porTipo['registro'] >= 20 && $porTipo['nascimento'] >= 2 && isset($caminho['rh_expiration_history']) && $erradas === [],
        "{$conferidas} data(s) em " . count($caminho) . " tabela(s) do funcionário (inclusive as ligadas por chave estrangeira), sem exceção de coluna: "
        . "{$porTipo['anda']} coluna(s) andam o mesmo tanto que a admissão (hora 00:00:00), {$porTipo['registro']} de registro no dia da anonimização, "
        . "{$porTipo['nascimento']} de nascimento só do id" . ($erradas ? ' — fora disso: ' . implode(', ', $erradas) : ''));
    $regContas = $srv->query("SELECT COUNT(*) total, SUM(NOT (created_at <=> " . $srv->quote($NEUTRO) . ") OR NOT (updated_at <=> " . $srv->quote($NEUTRO) . ")
                                     OR NOT (password_changed_at <=> " . $srv->quote($NEUTRO) . ")) erradas FROM `{$COPIA}`.users")->fetch();
    $ultAcesso = $srv->query("SELECT COUNT(*) total, SUM(DATEDIFF(c.last_login_at, o.last_login_at) NOT BETWEEN -400 AND -30 OR TIME(c.last_login_at) <> '00:00:00') erradas
                                FROM `{$COPIA}`.users c JOIN `{$ORIG}`.users o ON o.id = c.id WHERE o.last_login_at IS NOT NULL")->fetch();
    $regCir = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.enf_cirurgias WHERE NOT (created_at <=> " . $srv->quote($NEUTRO) . ") OR NOT (updated_at <=> " . $srv->quote($NEUTRO) . ")")->fetchColumn()
             + (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.enf_tentativas WHERE NOT (created_at <=> " . $srv->quote($NEUTRO) . ")")->fetchColumn();
    ok((int) $regContas['erradas'] === 0 && (int) $ultAcesso['total'] >= 1 && (int) $ultAcesso['erradas'] === 0 && $regCir === 0,
        "contas: criação, alteração e troca de senha no dia da anonimização; último acesso 30 a 400 dias para trás, hora 00:00:00; cirurgias e tentativas com o registro no dia da anonimização");

    secao('Anonimizador: o deslocamento não se recalcula a partir da cópia (atacante com a cópia e o script)');
    // Cada caminho usa SÓ a cópia e o que o script publica (as fórmulas do
    // catálogo, a marca ambiente.anonimizado_em) — mais a data da implantação,
    // que todo mundo no hospital conhece. O retrato de antes ($ORIG) só CONTA
    // quantas datas originais saíram exatas: tem de ser zero em todos.
    ok(preg_match('/^\d{4}-\d{2}-\d{2}$/', $anonEm) === 1, 'ambiente.anonimizado_em guarda só o dia, sem a hora');
    $recupera = function (string $nome, string $sql) use ($srv): void {
        $r = $srv->query($sql)->fetch();
        ok((int) $r['n'] > 0 && (int) $r['rec'] === 0, "{$nome}: {$r['rec']} de {$r['n']} data(s) original(is) recuperada(s)");
    };
    $A = $srv->quote($anonEm);
    $recupera('pelo nascimento (data da regra − nascimento na cópia)',
        "SELECT COUNT(*) n, SUM(DATE_ADD(c.admission_date, INTERVAL DATEDIFF({$formulaNasc['nascimento_adulto']}, c.birth_date) DAY) = o.admission_date) rec
           FROM `{$COPIA}`.rh_employees c JOIN `{$ORIG}`.rh_employees o ON o.id = c.id");
    $recupera('pelo nascimento do dependente (o deslocamento do funcionário)',
        "SELECT COUNT(*) n, SUM(DATE_ADD(e.admission_date, INTERVAL DATEDIFF({$formulaNasc['nascimento_dependente']}, c.birth_date) DAY) = o.admission_date) rec
           FROM `{$COPIA}`.rh_employee_dependents c JOIN `{$COPIA}`.rh_employees e ON e.id = c.employee_id JOIN `{$ORIG}`.rh_employees o ON o.id = e.id
          WHERE c.birth_date IS NOT NULL");
    $recupera('pelo cadastro em lote (data da implantação − criação na cópia)',
        "SELECT COUNT(*) n, SUM(DATE_ADD(c.admission_date, INTERVAL DATEDIFF('{$IMPLANTACAO}', c.created_at) DAY) = o.admission_date) rec
           FROM `{$COPIA}`.rh_employees c JOIN `{$ORIG}`.rh_employees o ON o.id = c.id");
    $partes = [];
    foreach ($caminho as $t => [$junta, $func]) {
        foreach ($colsCopia[$t] as $col => $i) {
            if (in_array($i['d'], ['datetime', 'timestamp'], true) && $ehRegistro($i)) {
                $partes[] = "SELECT DATE_ADD(e.admission_date, INTERVAL DATEDIFF({$A}, c.`{$col}`) DAY) = o.admission_date AS rec
                               FROM `{$COPIA}`.`{$t}` c {$junta} JOIN `{$COPIA}`.rh_employees e ON e.id = {$func} JOIN `{$ORIG}`.rh_employees o ON o.id = e.id";
            }
        }
    }
    $recupera('pelas colunas de registro e o ON UPDATE (anonimizado_em − updated_at/created_at, em ' . count($partes) . ' colunas)',
        'SELECT COUNT(*) n, SUM(rec) rec FROM (' . implode(' UNION ALL ', $partes) . ') x');
    $recupera('pelas contas (anonimizado_em − updated_at da conta)',
        "SELECT COUNT(*) n, SUM(DATE(DATE_ADD(c.created_at, INTERVAL DATEDIFF({$A}, c.updated_at) DAY)) = DATE(o.created_at)) rec
           FROM `{$COPIA}`.users c JOIN `{$ORIG}`.users o ON o.id = c.id");
    $recupera('pela Busca Fonada (anonimizado_em − updated_at da cirurgia)',
        "SELECT COUNT(*) n, SUM(DATE_ADD(c.data_cirurgia, INTERVAL DATEDIFF({$A}, c.updated_at) DAY) = o.data_cirurgia) rec
           FROM `{$COPIA}`.enf_cirurgias c JOIN `{$ORIG}`.enf_cirurgias o ON o.id = c.id");
    $recupera('pela tabela ligada (validade nova da renovação − validade do vencimento)',
        "SELECT COUNT(*) n, SUM(DATE_ADD(e.admission_date, INTERVAL DATEDIFF(h.new_expiry_date, v.expiry_date) DAY) = o.admission_date) rec
           FROM `{$COPIA}`.rh_expiration_history h JOIN `{$COPIA}`.rh_expirations v ON v.id = h.expiration_id
           JOIN `{$COPIA}`.rh_employees e ON e.id = v.employee_id JOIN `{$ORIG}`.rh_employees o ON o.id = e.id");
    secao('Anonimizador: embaralhamentos');
    $combo = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_employees c JOIN `{$ORIG}`.rh_employees o ON o.id = c.id
                                 WHERE c.admission_date = o.admission_date AND c.department_id <=> o.department_id AND c.job_position_id <=> o.job_position_id AND c.gender <=> o.gender")->fetchColumn();
    ok($combo === 0, 'nenhum funcionário ficou com a combinação original (admissão, setor, cargo, gênero)');
    $tuplasDepois = $multiconjunto("SELECT CONCAT_WS('|', IFNULL(job_position_id, '-'), IFNULL(department_id, '-'), IFNULL(regional_council, '-')) FROM `{$COPIA}`.rh_employees");
    $tuplaPorIdDepois = $srv->query("SELECT id, CONCAT_WS('|', IFNULL(job_position_id, '-'), IFNULL(department_id, '-')) FROM `{$COPIA}`.rh_employees")->fetchAll(PDO::FETCH_KEY_PAIR);
    $mudaram = count(array_filter(array_keys($tuplaPorIdAntes), fn ($id) => ($tuplaPorIdDepois[$id] ?? null) !== $tuplaPorIdAntes[$id]));
    ok($tuplasDepois === $tuplasAntes && $mudaram > 0, "cargo + setor + conselho embaralhados entre os funcionários (os mesmos valores, {$mudaram} funcionário(s) com outro)");
    ok($multiconjunto("SELECT IFNULL(gender, '-') FROM `{$COPIA}`.rh_employees") === $generosAntes
        && $multiconjunto("SELECT IFNULL(contract_type, '-') FROM `{$COPIA}`.rh_employees") === $contratosAntes, 'gênero e contrato embaralhados (os mesmos valores, redistribuídos)');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.users WHERE job_title IS NOT NULL OR sector IS NOT NULL")->fetchColumn() === 0, 'cargo e setor digitados nas contas saíram');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_shifts s JOIN `{$COPIA}`.rh_employees e ON e.id = s.employee_id WHERE NOT (s.department_id <=> e.department_id)")->fetchColumn() === 0
        && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_user_profile p JOIN `{$COPIA}`.rh_employees e ON e.id = p.employee_id WHERE NOT (p.department_id <=> e.department_id)")->fetchColumn() === 0,
        'escalas e perfil da conta acompanham o setor novo do funcionário (não revelam o setor original)');
    $vinculoPorContaDepois = $srv->query("SELECT user_id, employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL")->fetchAll(PDO::FETCH_KEY_PAIR);
    ok($multiconjunto("SELECT employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL") === $vinculosAntes
        && $vinculoPorContaDepois !== $vinculoPorContaAntes, 'vínculo conta ↔ funcionário embaralhado (as permissões de uma conta não levam mais à ficha original)');
    $quemFezErrado = [];
    foreach (colunas_texto($COPIA) as $t => $cc) {
        $chave = $t === 'rh_employees' ? 'id' : (isset($cc['employee_id']) && $t !== 'rh_user_profile' ? 'employee_id' : null);
        if ($chave === null) {
            continue;
        }
        foreach ($cc as $col => $i) {
            if (preg_match('/_by$/', $col) && in_array($i['d'], ['int', 'bigint', 'mediumint', 'smallint'], true)) {
                $q = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` t LEFT JOIN `{$COPIA}`.rh_user_profile p ON p.employee_id = t.`{$chave}`
                                         WHERE t.`{$col}` IS NOT NULL AND NOT (t.`{$col}` <=> p.user_id)")->fetchColumn();
                if ($q > 0) {
                    $quemFezErrado[] = "{$t}.{$col} ({$q})";
                }
            }
        }
    }
    ok($quemFezErrado === [], '"quem fez" nas tabelas do funcionário: só a conta ligada a ele agora, ou vazio' . ($quemFezErrado ? ' — fora disso: ' . implode(', ', $quemFezErrado) : ''));
    $depoisApagadas = array_map(fn ($t) => (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn(), $apagadas);
    ok(min($antesApagadas) >= 1 && max($depoisApagadas) === 0, 'atestados, advertências, elogios, pontuações (e resgates), histórico salarial e assinaturas apagados');
    $cir = $srv->query("SELECT c.id, DATEDIFF(c.data_cirurgia, o.data_cirurgia) d, DATEDIFF(c.contato_data, c.data_cirurgia) <=> DATEDIFF(o.contato_data, o.data_cirurgia) intervalo,
                               c.procedimento IN (SELECT nome FROM `{$COPIA}`.enf_procedimentos) no_catalogo
                          FROM `{$COPIA}`.enf_cirurgias c JOIN `{$SEM}`.enf_cirurgias o ON o.id = c.id")->fetchAll();
    $cirRuim = array_filter($cir, fn ($r) => (int) $r['d'] > -15 || (int) $r['d'] < -120 || !(int) $r['intervalo'] || !(int) $r['no_catalogo']);
    $tentRuim = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.enf_tentativas tc JOIN `{$SEM}`.enf_tentativas tor ON tor.id = tc.id
                                     JOIN `{$COPIA}`.enf_cirurgias cc ON cc.id = tc.cirurgia_id JOIN `{$SEM}`.enf_cirurgias co ON co.id = tc.cirurgia_id
                                    WHERE DATEDIFF(tc.data, tor.data) <> DATEDIFF(cc.data_cirurgia, co.data_cirurgia)")->fetchColumn();
    ok(count($cir) >= 5 && $cirRuim === [] && $tentRuim === 0, 'Busca Fonada: datas de cada cirurgia andaram juntas 15 a 120 dias para trás (contatos e tentativas no mesmo intervalo) e o procedimento é do catálogo');
    $cfgFicou = $srv->query("SELECT setting_key, setting_value FROM `{$COPIA}`.settings")->fetchAll(PDO::FETCH_KEY_PAIR);
    $desconhecidaFicou = array_values(array_intersect($cfgDesconhecidas, array_keys($cfgFicou)));
    $conhecidaSumiu = array_keys(array_filter($cfgConhecidas, fn ($v, $k) => ($cfgFicou[$k] ?? null) !== $v, ARRAY_FILTER_USE_BOTH));
    ok($desconhecidaFicou === [] && $conhecidaSumiu === [], 'configurações: chave desconhecida sob cada prefixo antigo sai (backup., security., chat., enf., mail.layout., rh.birthdays., brand.*...); chave exata conhecida fica'
        . ($desconhecidaFicou ? ' — ficaram: ' . implode(', ', $desconhecidaFicou) : '') . ($conhecidaSumiu ? ' — sumiram: ' . implode(', ', $conhecidaSumiu) : ''));

    $hashes = $srv->query("SELECT password_hash FROM `{$COPIA}`.users WHERE password_hash IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN);
    $boas = array_filter($hashes, fn ($h) => password_verify(AMB_SENHA_TESTE, (string) $h));
    ok(count($hashes) > 0 && count($boas) === count($hashes), 'todas as senhas viraram a senha de teste (' . count($hashes) . ' conta(s))');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.users WHERE two_factor_secret IS NOT NULL OR two_factor_enabled = 1")->fetchColumn() === 0, 'nenhum segredo de 2FA ficou');
    $cfg = array_keys($cfgFicou);
    ok(!array_filter($cfg, fn ($k) => preg_match('/^(mail\.(?!enabled$)|ia\.chave)/', $k)) && ($cfgFicou['mail.enabled'] ?? null) === '0', 'configurações de e-mail e chave do assistente saíram; e-mail desligado');
    $logins = $srv->query("SELECT u.username, e.cpf FROM `{$COPIA}`.users u JOIN `{$COPIA}`.rh_user_profile p ON p.user_id = u.id JOIN `{$COPIA}`.rh_employees e ON e.id = p.employee_id WHERE u.id <= 20 AND e.id <= 20")->fetchAll();
    ok($logins !== [] && !array_filter($logins, fn ($l) => preg_match('/^\d{11}$/', (string) $l['username']) && $l['username'] !== $l['cpf']),
        'contas de funcionário com login = CPF: o CPF fictício novo do funcionário ligado agora');
    ok(!array_filter($srv->query("SELECT cpf FROM `{$COPIA}`.rh_employees")->fetchAll(PDO::FETCH_COLUMN), fn ($c) => !preg_match('/^000\d{8}$/', (string) $c) || substr((string) $c, 9) !== amb_cpf_dv(substr((string) $c, 0, 9))),
        'CPFs fictícios da cópia começam com 000 e têm dígitos válidos');

    // As linhas marcadas saem (pela chave primária): o resto do teste usa a cópia como a TI usaria.
    $srv->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($inseridos as [$t, $pk]) {
        if ($pk !== []) {
            $srv->prepare("DELETE FROM `{$COPIA}`.`{$t}` WHERE " . implode(' AND ', array_map(fn ($c) => "`{$c}` <=> ?", array_keys($pk))))->execute(array_values($pk));
        }
    }
    $srv->exec('SET FOREIGN_KEY_CHECKS = 1');

    // Várias vezes seguidas: a numeração sorteada dos médicos fictícios trocava
    // dois nomes de lugar e batia na chave única de enf_medicos.nome.
    $rcs = [];
    for ($i = 0; $i < 4; $i++) {
        [$rcs[], , $err] = anonimizar($COPIA, ['--aplicar']);
    }
    ok($rcs === [0, 0, 0, 0], 'rodar de novo (4 vezes seguidas) não quebra (pode ser repetido)' . (array_sum($rcs) ? ' — rc ' . implode(',', $rcs) . ": {$err}" : ''));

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
