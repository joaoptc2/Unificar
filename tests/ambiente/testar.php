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
 *   catálogo cobre TODA coluna de texto de TODA tabela do esquema; a lista
 *   "revise à mão" cobre TODA coluna "manter" digitada; toda coluna de data
 *   das tabelas que ficam tem uma classe (DATAS ou, por padrão, neutra) e toda
 *   coluna com ON UPDATE é neutra; toda tabela com employee_id (menos o
 *   vínculo da conta), a Busca Fonada e a Minha Área saem inteiras; numa cópia
 *   do banco semeado com um valor MARCADO em TODAS as colunas de texto de
 *   TODAS as tabelas (uma linha nova por tabela, sem olhar o catálogo —
 *   inclusive denúncias, chat e auditoria), a prévia não grava nada nem
 *   mostra valor, e depois do --aplicar as colunas onde sobrou valor marcado
 *   são EXATAMENTE as da lista revisada e congelada aqui (MANTER_REVISADO);
 *   nem CPF, nome ou nascimento semeados sobram; cada coluna de data saiu como
 *   a classe manda (neutras com UM só valor em todas as tabelas, mesmo com a
 *   cópia "envelhecida" como a da produção: cadastro em lote, contas e
 *   concessões no passado); a ficha tem número interno novo, datas sorteadas
 *   e conselho coerente; o ATACANTE (tests/ambiente/atacante.php) lê só a
 *   cópia de um histórico fictício de três anos gravado no ritmo da produção
 *   e não recupera nenhuma data original nem fato de saúde por nenhum dos
 *   caminhos já demonstrados (turmas, ordem dos ids da agenda, calendário,
 *   escala, criação da conta, colunas de registro, nascimento e dependente
 *   tirados do id, tabela ligada, comparação por id, rastro dos atestados,
 *   papel pela escala e pelo conselho) — e o controle positivo (o
 *   deslocamento da versão reprovada) mostra que o atacante recupera quando
 *   há o que recuperar; o caminho TRABALHO (seis meses de chamados, limpezas
 *   e histórico de documentos de quem é o único no papel, com férias e
 *   atestado): nem pela conta, nem pelo papel, nem pelo número do chamado o
 *   atacante acha uma ausência, e as conversas diretas saíram — com o
 *   controle positivo no banco sem anonimizar; toda coluna de conta das
 *   tabelas que ficam está classificada (vira NULL ou diz só o papel), as do
 *   trabalho ficam vazias e as datas do trabalho ficam só com o mês;
 *   cargo/setor/conselho, gênero e contrato são
 *   embaralhados; configurações: só chaves exatas conhecidas; senhas = senha
 *   de teste; tabela nova com dado pessoal, coluna de texto nova, coluna de
 *   conta nova e tabela que fica com employee_id fazem recusar.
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

// As extensões que o VPS exige (deploy/vps/provisionar.sh; o OPcache só
// importa no PHP-FPM). Sem a dom, o Core\HtmlSanitizer cai para strip_tags
// sem avisar ninguém: o editor dos testadores perderia links e imagens, e a
// forma reserva desta conferência (--so sem "navegador") ainda daria PASSOU.
// Por isso ela recusa rodar antes de criar qualquer banco.
$faltam = array_values(array_filter(
    ['curl', 'dom', 'fileinfo', 'gd', 'intl', 'json', 'mbstring', 'openssl', 'pdo_mysql', 'sodium', 'zip', 'zlib'],
    fn (string $e) => !extension_loaded($e)
));
if ($faltam) {
    fwrite(STDERR, 'FALHOU antes de começar: faltam extensões do PHP: ' . implode(', ', $faltam)
        . ". No Ubuntu, a dom vem no pacote php8.x-xml e a zip no php8.x-zip"
        . " (guia do ambiente de testes, seção 3.2). Nada foi criado.\n");
    exit(1);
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

    // Semeado e depois coberto por um dump "da produção" (o passo do README
    // §7 importa as tabelas, não o comentário do banco): o --recriar apagava
    // o banco cheio de dados que não vieram do script (seguranca-lgpd-05).
    $HOSP = $P . '_hosp';
    registrar($HOSP);
    apagar_banco($HOSP);
    [$rcH] = rodar(['scripts/banco-local.php', $HOSP, '--recriar']);
    $srv->exec("CREATE TABLE `{$HOSP}`.legado_so_da_producao (v VARCHAR(40))");
    $srv->exec("INSERT INTO `{$HOSP}`.legado_so_da_producao VALUES ('MARCADOR PRODUCAO')");
    $srv->exec("INSERT INTO `{$HOSP}`.settings (setting_key, setting_value) VALUES ('sonda.producao', '1')");
    $dumpHosp = $TMP . '/hosp.sql';
    $cH = amb_conexao();
    $credH = ($cH['host'] !== '' ? '-h ' . escapeshellarg($cH['host']) . ' -P ' . escapeshellarg($cH['port']) . ' ' : '')
           . '-u ' . escapeshellarg($cH['user']) . ($cH['pass'] !== '' ? ' -p' . escapeshellarg($cH['pass']) : '');
    exec("mysqldump {$credH} --single-transaction --skip-dump-date {$HOSP} > " . escapeshellarg($dumpHosp), $o, $rcDH);
    [$rc] = semear($INT);
    $comentario = (string) $srv->query("SELECT schema_comment FROM information_schema.schemata WHERE schema_name = " . $srv->quote($INT))->fetchColumn();
    ok($rcH === 0 && $rcDH === 0 && $rc === 0 && $comentario === '', 'depois do semeio, o comentário do banco fica vazio (a marca em settings é a única prova de que o banco veio do script)'
        . ($comentario !== '' ? " — comentário: {$comentario}" : ''));
    exec("mysql {$credH} {$INT} < " . escapeshellarg($dumpHosp), $o, $rcImp);
    $legado = fn () => (int) $srv->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = " . $srv->quote($INT) . " AND table_name = 'legado_so_da_producao'")->fetchColumn();
    [$rc, , $err] = semear($INT, ['--recriar']);
    ok($rcImp === 0 && $rc === 1 && str_contains($err, 'não foi criado por este script') && $legado() === 1,
        'semeado e coberto por um dump da produção: --recriar recusa e não apaga nada' . ($rc !== 1 ? " — {$err}" : ''));
    [$rc, , $err] = semear($INT, ['--recriar', '--portal-de-testes'], ['UNIFICAR_DB_NAME' => $INT]);
    ok($rc === 1 && str_contains($err, 'NÃO foi criado por este script') && $legado() === 1,
        'o mesmo no banco do portal (--recriar --portal-de-testes): recusa e não apaga nada' . ($rc !== 1 ? " — {$err}" : ''));
    // Um banco semeado pela versão anterior (que não apagava o comentário) e depois coberto pelo dump: também recusa.
    $srv->exec("ALTER DATABASE `{$INT}` COMMENT " . $srv->quote(amb_comentario_semeado($INT)));
    [$rc, , $err] = semear($INT, ['--recriar']);
    ok($rc === 1 && $legado() === 1, 'com o comentário de semeio antigo e o dump por cima (settings com dados): recusa e não apaga nada' . ($rc !== 1 ? " — {$err}" : ''));
    apagar_banco($INT);
    apagar_banco($HOSP);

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

        // Canal de denúncias, anônimo por estrutura (seguranca-lgpd-06): a
        // resposta do denunciante e as notificações dela ficam com a hora
        // truncada, como a abertura; a sessão de quem acompanha logado não
        // guarda marca nenhuma do acompanhamento (nem do acerto, nem da
        // falha); a conversa segue a ordem das mensagens e o "aguardando
        // resposta" continua certo com a hora truncada.
        $c = new Cliente($base, $TMP);
        $c->entrar('000.000.002-72', AMB_SENHA_TESTE);
        $c->req('index.php?m=rh&page=my&tab=denuncias');
        // O POST segue o redirecionamento até o recibo, que mostra protocolo e chave UMA vez só.
        [, $recibo] = $c->req('index.php?m=rh&page=complaints&action=store', ['_csrf_token' => $c->csrf, 'category' => 'conduta',
            'subject' => 'Assunto fictício do teste do canal', 'body' => 'Relato fictício do teste do canal, com mais de vinte caracteres.', 'consent' => '1']);
        preg_match('/DEN-\d{4}-[A-Z0-9]{6}/', $recibo, $mp);
        preg_match('/\b[0-9a-f]{32}\b/', $recibo, $mk);
        $prot = $mp[0] ?? '';
        $chave = $mk[0] ?? '';
        $c->req('index.php?m=rh&page=my&tab=denuncias');
        $c->req('index.php?m=rh&page=complaint_track', ['_csrf_token' => $c->csrf, 'protocol' => $prot, 'key' => str_repeat('0', 32)]);   // uma falha, logado
        $c->req('index.php?m=rh&page=complaint_track', ['_csrf_token' => $c->csrf, 'protocol' => $prot, 'key' => $chave]);
        [, $resp1] = $c->req('index.php?m=rh&page=complaint_track', ['_csrf_token' => $c->csrf, 'protocol' => $prot, 'key' => $chave,
            'reply' => 'Primeira resposta fictícia do denunciante.']);
        $cid = (int) $srv->query("SELECT id FROM `{$SEM}`.rh_complaints WHERE protocol = " . $srv->quote($prot))->fetchColumn();
        $adm = new Cliente($base, $TMP);
        $adm->entrar('admin', AMB_SENHA_TESTE);
        $adm->req("index.php?m=rh&page=complaints&action=show&id={$cid}");
        $adm->req('index.php?m=rh&page=complaints&action=message', ['_csrf_token' => $adm->csrf, 'id' => $cid, 'body' => 'Mensagem fictícia da comissão.']);
        $c->req('index.php?m=rh&page=complaint_track', ['_csrf_token' => $c->csrf, 'protocol' => $prot, 'key' => $chave]);
        $c->req('index.php?m=rh&page=complaint_track', ['_csrf_token' => $c->csrf, 'protocol' => $prot, 'key' => $chave,
            'reply' => 'Segunda resposta fictícia do denunciante.']);
        $horas = $srv->query("SELECT DATE_FORMAT(created_at, '%i:%s') FROM `{$SEM}`.rh_complaint_messages WHERE complaint_id = {$cid} AND author = 'denunciante'")->fetchAll(PDO::FETCH_COLUMN);
        $notif = $srv->query("SELECT DATE_FORMAT(created_at, '%i:%s') FROM `{$SEM}`.notifications WHERE title = " . $srv->quote('Nova mensagem na denúncia ' . $prot))->fetchAll(PDO::FETCH_COLUMN);
        ok($prot !== '' && str_contains($resp1, 'Mensagem enviada à comissão') && count($horas) === 2 && array_unique($horas) === ['00:00']
            && count($notif) >= 2 && array_unique($notif) === ['00:00'],
            'denúncias: a resposta do denunciante e a notificação dela à comissão ficam com a hora truncada (minuto e segundo 00:00), como a abertura'
            . ' (respostas ' . implode(',', $horas) . '; notificações ' . implode(',', array_unique($notif)) . ')');
        $marcas = [];
        foreach (glob($TMP . '/sess_*') ?: [] as $arq) {
            if (str_contains((string) @file_get_contents($arq), '_complaint_track')) {
                $marcas[] = basename($arq);
            }
        }
        ok($marcas === [], 'denúncias: nenhuma sessão guarda marca do acompanhamento (nem do acerto, nem da falha de quem está logado)'
            . ($marcas ? ' — em ' . count($marcas) . ' sessão(ões)' : ''));
        [, $show] = $adm->req("index.php?m=rh&page=complaints&action=show&id={$cid}");
        $p1 = strpos($show, 'Primeira resposta fictícia');
        $p2 = strpos($show, 'Mensagem fictícia da comissão');
        $p3 = strpos($show, 'Segunda resposta fictícia');
        [, $lista] = $adm->req('index.php?m=rh&page=complaints');
        // A linha da tabela (o protocolo também aparece no sino das notificações, antes da tabela).
        $linhaLista = preg_match('/<code>' . preg_quote($prot, '/') . '<\/code>.*?<\/tr>/s', $lista, $ml) ? $ml[0] : '';
        ok($p1 !== false && $p2 !== false && $p3 !== false && $p1 < $p2 && $p2 < $p3 && str_contains($linhaLista, 'aguardando resposta da comissão'),
            'denúncias: a conversa sai na ordem das mensagens e a lista marca "aguardando resposta" depois da 2ª resposta, mesmo com a hora truncada');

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
    'doc_document_categories' => 'description icon name',
    'doc_document_history' => 'event from_status summary to_status',
    'doc_document_versions' => 'file_type font_family font_size mime_type',
    'doc_documents' => 'category document_code file_type font_family font_size issuing_body legal_basis mime_type title',
    'doc_hospitals' => 'address cnpj name phone',
    'doc_indicator_actions' => 'title',
    'doc_indicator_variables' => 'code label unit',
    'doc_indicators' => 'accreditation benchmark_source category description formula goal name template_slug unit variables',
    'doc_sectors' => 'code description name',
    'enf_procedimentos' => 'nome',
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
    'man_service_orders' => 'checklist_checked',
    'man_technicians' => 'specialty',
    'meu_formulario_campos' => 'ajuda opcoes rotulo',
    'meu_formularios' => 'titulo',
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
    'rh_departments' => 'description name',
    'rh_employees' => 'regional_council',
    'rh_job_positions' => 'description title',
    'rh_onboarding_template_items' => 'description responsible_role title',
    'rh_onboarding_templates' => 'name',
    'rh_recruitment_jobs' => 'description requirements title',
    'rh_recruitment_steps' => 'description name',
    'rh_rewards' => 'description name',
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
    // A lista "revise à mão" cobre TODA coluna "manter" digitada: o que não é
    // estrutura, código do sistema nem resumo (conferido aqui com os textos
    // dos três motivos, sem usar a função do script). As 10 colunas de texto
    // digitado que a verificação seguranca-lgpd-10 achou fora da lista têm de
    // estar nela.
    $motivosSistema = ['estrutura/configuração do sistema', 'código, situação ou rótulo gravado pelo sistema', 'resumo (hash) que não revela o conteúdo'];
    $digitadas = [];
    foreach ($cat['tabelas'] ?? [] as $t => $def) {
        foreach ($def['manter'] ?? [] as $col => $motivo) {
            if (!in_array($motivo, $motivosSistema, true)) {
                $digitadas[] = "{$t}.{$col}";
            }
        }
    }
    $foraDaLista = array_values(array_diff($digitadas, array_keys($cat['revisar_a_mao'] ?? [])));
    $achadas10 = ['plan_board_columns.name', 'chat_custom_emojis.name', 'chat_channel_categories.name', 'rh_job_positions.description',
        'rh_onboarding_template_items.responsible_role', 'man_cleaning_schedules.instructions', 'meu_formulario_campos.ajuda',
        'meu_formulario_campos.opcoes', 'rh_survey_questions.options', 'doc_indicators.description'];
    $faltam10 = array_values(array_diff($achadas10, array_keys($cat['revisar_a_mao'] ?? [])));
    ok($digitadas !== [] && $foraDaLista === [] && $faltam10 === [], 'a lista "revisar à mão" cobre TODA coluna "manter" digitada (' . count($digitadas) . ') e as 10 achadas fora dela'
        . ($foraDaLista ? ' — fora: ' . implode(', ', $foraDaLista) : '') . ($faltam10 ? ' — faltam: ' . implode(', ', $faltam10) : ''));

    // Datas: toda entrada de DATAS existe e tem classe válida; toda coluna com
    // ON UPDATE das tabelas que ficam é 'neutra' (o último UPDATE do script a
    // cita); o histórico pessoal (toda tabela com employee_id, menos o vínculo
    // da conta) sai inteiro.
    $classesValidas = array_keys($cat['classes_data'] ?? []);
    $datasRuins = [];
    foreach ($cat['datas'] ?? [] as $t => $cs) {
        foreach ($cs as $col => $classe) {
            if (!isset($todas[$t][$col]) || !in_array($todas[$t][$col]['d'], ['date', 'datetime', 'timestamp', 'time', 'year'], true)
                || !in_array($classe, $classesValidas, true) || isset($cat['tabelas'][$t]['apagar'])) {
                $datasRuins[] = "{$t}.{$col}={$classe}";
            }
        }
    }
    ok($classesValidas === ['ficha', 'nula', 'institucional', 'mes', 'neutra'] && $datasRuins === [],
        'toda coluna citada em DATAS existe, é de data, está numa tabela que fica e tem classe válida' . ($datasRuins ? ': ' . implode(', ', $datasRuins) : ''));
    $onUpdNaoNeutro = [];
    $nDatasFicam = 0;
    foreach ($todas as $t => $cc) {
        if (!isset($cat['tabelas'][$t]) || isset($cat['tabelas'][$t]['apagar'])) {
            continue;
        }
        foreach ($cc as $col => $i) {
            if (in_array($i['d'], ['date', 'datetime', 'timestamp', 'time', 'year'], true)) {
                $nDatasFicam++;
                if (stripos((string) $i['x'], 'on update') !== false && ($cat['datas'][$t][$col] ?? 'neutra') !== 'neutra') {
                    $onUpdNaoNeutro[] = "{$t}.{$col}";
                }
            }
        }
    }
    ok($nDatasFicam >= 100 && $onUpdNaoNeutro === [], "as {$nDatasFicam} colunas de data das tabelas que ficam têm classe (DATAS ou 'neutra'); toda coluna com ON UPDATE é neutra"
        . ($onUpdNaoNeutro ? ' — não: ' . implode(', ', $onUpdNaoNeutro) : ''));
    $historicoQueFica = [];
    foreach ($todas as $t => $cc) {
        if (isset($cc['employee_id']) && $t !== 'rh_user_profile' && !isset($cat['tabelas'][$t]['apagar'])) {
            $historicoQueFica[] = $t;
        }
    }
    foreach (['enf_cirurgias', 'enf_tentativas', 'meu_eventos', 'meu_notas', 'meu_tarefas', 'meu_solicitacoes', 'meu_formulario_respostas',
              'rh_candidates', 'rh_candidate_progress', 'rh_announcement_reads', 'doc_document_acknowledgments', 'rh_survey_responses',
              'rh_survey_participations', 'rh_expiration_history', 'rh_employee_dependents'] as $t) {
        if (!isset($cat['tabelas'][$t]['apagar'])) {
            $historicoQueFica[] = $t;
        }
    }
    ok($historicoQueFica === [], 'o histórico pessoal sai inteiro: toda tabela com employee_id (menos o vínculo da conta), a Busca Fonada, a Minha Área, candidatos, leituras, ciências e respostas'
        . ($historicoQueFica ? ' — ficam: ' . implode(', ', $historicoQueFica) : ''));

    // Contas (TRATAMENTOS trabalho): TODA coluna de conta das tabelas que ficam
    // (chave estrangeira para users/man_technicians ou nome de conta, achadas
    // aqui sem usar a função do script) está nas regras ou em
    // contas_que_ficam; as que ficam não dividem a linha com o dia de um
    // trabalho (classe 'mes') nem com data institucional, menos o dono do
    // plano e do quadro (datas planejadas; o quadro arquivado só com o mês).
    $fksSem = [];
    foreach ($srv->query("SELECT table_name, column_name, referenced_table_name FROM information_schema.key_column_usage
                           WHERE table_schema = '{$SEM}' AND referenced_table_name IS NOT NULL")->fetchAll() as $fk) {
        $fk = array_change_key_case($fk, CASE_LOWER);
        $fksSem[$fk['table_name']][$fk['column_name']] = $fk['referenced_table_name'];
    }
    $contasSemClasse = [];
    $contasDoTrabalho = [];
    foreach ($todas as $t => $cc) {
        if (!isset($cat['tabelas'][$t]) || isset($cat['tabelas'][$t]['apagar'])) {
            continue;
        }
        foreach ($cc as $col => $i) {
            $ehConta = in_array($i['d'], ['int', 'bigint', 'smallint', 'mediumint', 'tinyint'], true) && $col !== 'employee_id'
                && (in_array($fksSem[$t][$col] ?? '', ['users', 'man_technicians'], true) || preg_match('/(^|_)(user_id|user|by|by_user|assigned_to|assignee_id|owner_id|responsible_id|author_id|technician_id)$/', $col));
            if (!$ehConta) {
                continue;
            }
            if (($cat['tabelas'][$t]['regras'][$col] ?? null) === 'conta_do_trabalho') {
                $contasDoTrabalho[] = "{$t}.{$col}";
            } elseif (!isset($cat['tabelas'][$t]['regras'][$col]) && !isset($cat['contas_que_ficam']["{$t}.{$col}"])) {
                $contasSemClasse[] = "{$t}.{$col}";
            }
        }
    }
    $contaFicaRuim = [];
    foreach ($cat['contas_que_ficam'] ?? [] as $tc => $motivo) {
        [$t, $c] = explode('.', $tc) + [1 => ''];
        $classesDaTabela = array_values($cat['datas'][$t] ?? []);
        if (!isset($todas[$t][$c]) || isset($cat['tabelas'][$t]['apagar']) || isset($cat['tabelas'][$t]['regras'][$c])
            || (!in_array($tc, ['plan_plans.owner_id', 'plan_boards.created_by'], true) && array_intersect($classesDaTabela, ['mes', 'institucional']) !== [])) {
            $contaFicaRuim[] = $tc;
        }
    }
    foreach (['man_service_orders.assigned_to', 'man_os_history.user_id', 'man_cleaning_executions.executed_by_user', 'doc_document_history.user_id',
              'doc_documents.approved_by', 'man_inspection_executions.executed_by', 'man_os_attachments.uploaded_by', 'doc_indicator_data.recorded_by'] as $tc) {
        if (!in_array($tc, $contasDoTrabalho, true)) {
            $contaFicaRuim[] = "{$tc} (devia virar NULL)";
        }
    }
    ok(count($contasDoTrabalho) >= 20 && $contasSemClasse === [] && $contaFicaRuim === [],
        'toda coluna de conta das tabelas que ficam está classificada: ' . count($contasDoTrabalho) . ' do trabalho (viram NULL), '
        . count($cat['contas_que_ficam'] ?? []) . ' de papel ou acesso (sem o dia de um trabalho na linha)'
        . ($contasSemClasse ? ' — sem classe: ' . implode(', ', $contasSemClasse) : '') . ($contaFicaRuim ? ' — erradas: ' . implode(', ', $contaFicaRuim) : ''));
    $mesFaltando = array_values(array_filter(['man_service_orders.started_at', 'man_service_orders.created_at', 'man_os_history.created_at',
        'man_cleaning_executions.executed_at', 'doc_document_history.created_at', 'doc_documents.approved_at'], function (string $tc) use ($cat) {
            [$t, $c] = explode('.', $tc);
            return ($cat['datas'][$t][$c] ?? 'neutra') !== 'mes';
        }));
    ok($mesFaltando === [] && isset($cat['tabelas']['man_service_orders']['regras']['os_number']),
        'o dia do trabalho (chamado, histórico, limpeza, documento) fica só com o mês, e o número do chamado (OS-AAAAMMDD-XXXX) é trocado'
        . ($mesFaltando ? ' — não: ' . implode(', ', $mesFaltando) : ''));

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
    // todos), contas criadas e alteradas no passado com a mesma hora do dia
    // (como uma rodada do cron), concessões de módulo e grupos no dia em que a
    // conta nasceu, e documentos com datas de vida institucionais. updated_at
    // vai sempre citado: sem isso o ON UPDATE gravaria "agora".
    $IMPLANTACAO = '2023-03-01 14:22:05';
    $srv->exec("UPDATE `{$COPIA}`.rh_employees SET created_at = '{$IMPLANTACAO}', updated_at = TIMESTAMP(DATE('2024-05-10') + INTERVAL (id % 90) DAY, '10:11:12')");
    $srv->exec("UPDATE `{$COPIA}`.users SET created_at = TIMESTAMP(DATE('2023-03-01') + INTERVAL (id % 90) DAY, '08:00:00'),
                                           updated_at = TIMESTAMP(DATE('2024-06-01') + INTERVAL (id % 90) DAY, '09:30:00'),
                                           last_login_at = TIMESTAMP(DATE('2024-07-01') + INTERVAL (id % 90) DAY, '07:45:00')");
    $srv->exec("UPDATE `{$COPIA}`.user_module_access a JOIN `{$COPIA}`.users u ON u.id = a.user_id SET a.granted_at = u.created_at");
    $srv->exec("UPDATE `{$COPIA}`.user_group_members m JOIN `{$COPIA}`.users u ON u.id = m.user_id SET m.added_at = u.created_at");
    $srv->exec("UPDATE `{$COPIA}`.doc_documents SET created_at = TIMESTAMP(DATE('2022-01-10') + INTERVAL (id % 50) DAY, '11:00:00'),
                                                   updated_at = TIMESTAMP(DATE('2022-03-10') + INTERVAL (id % 50) DAY, '11:30:00')");
    ok((int) $srv->query("SELECT COUNT(DISTINCT created_at) FROM `{$COPIA}`.rh_employees")->fetchColumn() === 1
        && (int) $srv->query("SELECT COUNT(DISTINCT DATE(granted_at)) FROM `{$COPIA}`.user_module_access")->fetchColumn() >= 1,
        'cópia envelhecida como a da produção: cadastro em lote na implantação, contas e concessões no passado');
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
    $generosAntes = $multiconjunto("SELECT IFNULL(gender, '-') FROM `{$COPIA}`.rh_employees");
    $contratosAntes = $multiconjunto("SELECT IFNULL(contract_type, '-') FROM `{$COPIA}`.rh_employees");
    $vinculosAntes = $multiconjunto("SELECT employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL");
    $vinculoPorContaAntes = $srv->query("SELECT user_id, employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL")->fetchAll(PDO::FETCH_KEY_PAIR);
    // Tabelas que saem inteiras (o histórico pessoal e o que já saía): todas têm a linha marcada antes.
    $apagadas = array_keys(array_filter($cat['tabelas'] ?? [], fn ($d) => isset($d['apagar'])));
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
    ok(str_contains($out, 'continua sendo tratada como dado pessoal'), 'o resultado diz o limite: a cópia continua sendo tratada como dado pessoal');
    ok(str_contains($out, 'histórico pessoal') && str_contains($out, 'saiu inteiro'), 'o resultado diz que o histórico pessoal saiu inteiro');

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

    // A pessoa sai do trabalho (TRATAMENTOS trabalho): as contas do trabalho
    // vazias (o banco semeado tem chamados, histórico, documentos e cartões
    // com conta), as conversas diretas fora e o número do chamado sem o dia.
    $contaAntes = 0;
    $contaDepois = [];
    $colsDoOrig = colunas_texto($ORIG);
    foreach ($cat['tabelas'] as $t => $def) {
        foreach ($def['regras'] ?? [] as $col => $regra) {
            if ($regra !== 'conta_do_trabalho' || !isset($colsDoOrig[$t][$col])) {
                continue;
            }
            $contaAntes += (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.`{$t}` WHERE `{$col}` IS NOT NULL")->fetchColumn();
            $n = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` WHERE `{$col}` IS NOT NULL")->fetchColumn();
            if ($n > 0) {
                $contaDepois[] = "{$t}.{$col} {$n}";
            }
        }
    }
    ok($contaAntes >= 20 && $contaDepois === [], "a conta de quem fez o trabalho saiu de todos os registros de trabalho (antes: {$contaAntes} linha(s) com conta)"
        . ($contaDepois ? ' — sobrou: ' . implode(', ', $contaDepois) : ''));
    $diretasAntes = (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.chat_channels WHERE `type` = 'direct'")->fetchColumn();
    $diretasDepois = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.chat_channels WHERE `type` = 'direct'")->fetchColumn();
    $membrosDiretas = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.chat_channel_members m JOIN `{$ORIG}`.chat_channels c ON c.id = m.channel_id WHERE c.`type` = 'direct'")->fetchColumn()
        + (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.chat_channel_favorites f JOIN `{$ORIG}`.chat_channels c ON c.id = f.channel_id WHERE c.`type` = 'direct'")->fetchColumn();
    $membrosDiretasAntes = (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.chat_channel_members m JOIN `{$ORIG}`.chat_channels c ON c.id = m.channel_id WHERE c.`type` = 'direct'")->fetchColumn();
    ok($diretasAntes >= 1 && $membrosDiretasAntes >= 2 && $diretasDepois === 0 && $membrosDiretas === 0,
        "conversas diretas do chat apagadas com os membros e os favoritos (antes: {$diretasAntes} conversa(s), {$membrosDiretasAntes} membro(s); depois: {$diretasDepois}, {$membrosDiretas})");
    $osComDia = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.man_service_orders WHERE os_number NOT REGEXP '^OS-[0-9]{6}$'")->fetchColumn();
    $osAntes = (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.man_service_orders WHERE os_number REGEXP '^OS-[0-9]{8}-'")->fetchColumn();
    ok($osAntes >= 1 && $osComDia === 0, "número do chamado sem o dia (antes, {$osAntes} no formato OS-AAAAMMDD-XXXX)");

    secao('Anonimizador: toda coluna de data de toda tabela que fica tem uma classe');
    $anonEm = (string) $srv->query("SELECT setting_value FROM `{$COPIA}`.settings WHERE setting_key = 'ambiente.anonimizado_em'")->fetchColumn();
    $NEUTRO = $anonEm . ' 00:00:00';
    ok(preg_match('/^\d{4}-\d{2}-\d{2}$/', $anonEm) === 1, 'ambiente.anonimizado_em guarda só o dia, sem a hora');
    $colsCopia = colunas_texto($COPIA);
    $colsOrig = colunas_texto($ORIG);
    $porClasse = ['ficha' => 0, 'nula' => 0, 'institucional' => 0, 'mes' => 0, 'neutra' => 0];
    $erradas = [];
    $valoresNeutros = [];
    foreach ($colsCopia as $t => $cc) {
        if (!isset($cat['tabelas'][$t]) || isset($cat['tabelas'][$t]['apagar'])) {
            continue;
        }
        foreach ($cc as $col => $i) {
            if (!in_array($i['d'], ['date', 'datetime', 'timestamp', 'time', 'year'], true)) {
                continue;
            }
            $classe = $cat['datas'][$t][$col] ?? 'neutra';
            $porClasse[$classe]++;
            if ($classe === 'neutra') {
                $neu = $i['d'] === 'date' ? $anonEm : $NEUTRO;
                foreach ($srv->query("SELECT DISTINCT `{$col}` FROM `{$COPIA}`.`{$t}` WHERE `{$col}` IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN) as $v) {
                    $valoresNeutros[(string) $v] = true;
                    if ((string) $v !== $neu) {
                        $erradas[] = "{$t}.{$col} (neutra com outro valor)";
                    }
                }
                // NULL continua NULL, e só NULL vira NULL (conferido pela contagem das linhas originais que ficaram).
                $nulosC = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` WHERE `{$col}` IS NULL")->fetchColumn();
                $nulosO = (int) $srv->query("SELECT COUNT(*) FROM `{$ORIG}`.`{$t}` WHERE `{$col}` IS NULL")->fetchColumn();
                if ($t !== 'settings' && $t !== 'rh_employees' && $nulosC !== $nulosO) {
                    $erradas[] = "{$t}.{$col} (NULL: {$nulosO} antes, {$nulosC} depois)";
                }
            } elseif ($classe === 'nula') {
                if ((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` WHERE `{$col}` IS NOT NULL")->fetchColumn() > 0) {
                    $erradas[] = "{$t}.{$col} (devia ficar vazia)";
                }
            } elseif ($classe === 'mes' && isset($cc['id'], $colsOrig[$t]['id'])) {
                // O 1º dia do mês da data original (NULL continua NULL), e só isso.
                $fmt = $i['d'] === 'date' ? '%Y-%m-01' : '%Y-%m-01 00:00:00';
                $dif = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` c JOIN `{$ORIG}`.`{$t}` o ON o.id = c.id
                                          WHERE NOT (c.`{$col}` <=> IF(o.`{$col}` IS NULL, NULL, DATE_FORMAT(o.`{$col}`, '{$fmt}')))")->fetchColumn();
                if ($dif > 0) {
                    $erradas[] = "{$t}.{$col} (do mês: diferente do 1º dia do mês original em {$dif})";
                }
            } elseif ($classe === 'institucional' && isset($cc['id'], $colsOrig[$t]['id'])) {
                $dif = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}` c JOIN `{$ORIG}`.`{$t}` o ON o.id = c.id WHERE NOT (c.`{$col}` <=> o.`{$col}`)")->fetchColumn();
                if ($dif > 0) {
                    $erradas[] = "{$t}.{$col} (institucional mudou em {$dif})";
                }
            }
        }
    }
    ok($porClasse['neutra'] >= 80 && $porClasse['institucional'] >= 20 && $porClasse['mes'] >= 15 && $porClasse['ficha'] === 6 && $porClasse['nula'] === 2 && $erradas === [],
        "datas das tabelas que ficam: {$porClasse['neutra']} neutras (o dia da anonimização; NULL continua NULL), {$porClasse['institucional']} institucionais (iguais às originais), "
        . "{$porClasse['mes']} do trabalho feito (o 1º dia do mês original), "
        . "{$porClasse['ficha']} da ficha (sorteadas), {$porClasse['nula']} vazias" . ($erradas ? ' — fora disso: ' . implode(', ', array_slice($erradas, 0, 8)) : ''));
    ok(array_keys($valoresNeutros) === [$NEUTRO] || array_keys($valoresNeutros) === [$NEUTRO, $anonEm] || array_keys($valoresNeutros) === [$anonEm, $NEUTRO],
        'um só valor em TODAS as colunas neutras de TODAS as tabelas (nenhum cadastro em lote, conta ou ON UPDATE entrega outra data): ' . implode(', ', array_keys($valoresNeutros)));
    $vazias = array_filter($apagadas, fn ($t) => isset($colsCopia[$t]) && (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn() > 0);
    ok(count($apagadas) >= 60 && $vazias === [], count($apagadas) . ' tabela(s) que saem inteiras (histórico pessoal, Busca Fonada, Minha Área, auditoria, chat, denúncias...) estão vazias'
        . ($vazias ? ' — com linhas: ' . implode(', ', $vazias) : ''));

    // A ficha: número novo (1..N), CPF e nome do número novo, datas sorteadas e coerentes, ninguém afastado, conselho coerente.
    $fun = $srv->query("SELECT * FROM `{$COPIA}`.rh_employees ORDER BY id")->fetchAll();
    $nFun = count($fun);
    $idsOk = array_map(fn ($r) => (int) $r['id'], $fun) === range(1, $nFun);
    $ruins = [];
    foreach ($fun as $r) {
        $id = (int) $r['id'];
        $sigla = strtoupper(trim((string) $r['regional_council']));
        $temCons = !in_array($sigla, ['', 'N/A', 'NA', '-'], true);
        if ($r['cpf'] !== amb_cpf(100 + $id) || !str_ends_with((string) $r['full_name'], ' ' . $id)) {
            $ruins[] = "{$id}: CPF/nome";
        }
        if ($r['birth_date'] < '1960-01-01' || $r['birth_date'] > '2002-12-31' || $r['admission_date'] < date('Y-m-d', strtotime($r['birth_date'] . ' +18 years'))
            || $r['admission_date'] > date('Y-m-d', strtotime($anonEm . ' -30 days'))) {
            $ruins[] = "{$id}: nascimento/admissão";
        }
        if (($r['termination_date'] !== null && $r['termination_date'] <= $r['admission_date']) || ($r['aso_admissional_date'] !== null && $r['aso_admissional_date'] !== $r['admission_date'])) {
            $ruins[] = "{$id}: desligamento/ASO";
        }
        if ($r['status'] === 'afastado' || $r['leave_date'] !== null || $r['return_date'] !== null) {
            $ruins[] = "{$id}: afastamento";
        }
        if ($temCons !== ($r['council_number'] !== null) || $temCons !== ($r['council_expiry'] !== null)
            || ($temCons && $r['council_number'] !== 'REG-FICT-' . $id)) {
            $ruins[] = "{$id}: conselho";
        }
    }
    ok($nFun >= 10 && $idsOk && $ruins === [], "ficha de {$nFun} funcionário(s): número interno novo 1..{$nFun}, CPF e nome do número novo, datas sorteadas coerentes, ninguém afastado, "
        . 'número e validade do conselho só com sigla' . ($ruins ? ' — ' . implode('; ', array_slice($ruins, 0, 6)) : ''));
    $iguaisPorId = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_employees c JOIN `{$ORIG}`.rh_employees o ON o.id = c.id
                                       WHERE c.admission_date = o.admission_date OR c.birth_date = o.birth_date")->fetchColumn();
    ok($iguaisPorId <= 1, "pelo id (quem conhece o número de alguém na produção): admissão ou nascimento iguais ao original em {$iguaisPorId} ficha(s) (só coincidência de sorteio)");

    secao('Anonimizador: ATACANTE com a cópia (dados no ritmo da produção; todos os caminhos já demonstrados)');
    // Um banco com ~3 anos de operação fictícia do RH gravada em ordem
    // cronológica, com os efeitos que os controllers gravam (tests/ambiente/
    // atacante.php); uma cópia dele anonimizada pelo script; o atacante lê SÓ a
    // cópia e tenta os caminhos T, A, C, V, D, R, N, P, H e a comparação por
    // id. Controle positivo: o mesmo atacante contra uma cópia "deslocada" do
    // jeito da versão reprovada (datas de cada pessoa andam de 30 a 400 dias,
    // agenda sem funcionário parada, ids iguais) TEM de recuperar — senão o
    // atacante é que não funciona.
    require_once __DIR__ . '/atacante.php';
    $HIST = $P . '_hist';
    $HISTC = $P . '_histc';
    $CTRL = $P . '_histctrl';
    registrar($HIST, $HISTC, $CTRL);
    foreach ([$HIST, $HISTC, $CTRL] as $b) {
        apagar_banco($b);
        $srv->exec("CREATE DATABASE `{$b}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    }
    exec("mysqldump {$cred} --single-transaction {$SEM} | mysql {$cred} {$HIST}", $o, $rcH);
    $gerado = atq_gerar($srv, $HIST);
    ok($rcH === 0 && ($gerado['func'] ?? 0) === 40 && ($gerado['trein'] ?? 0) >= 40 && ($gerado['atestado'] ?? 0) === 25 && ($gerado['plantao'] ?? 0) >= 100,
        'histórico fictício gravado em ordem cronológica: ' . json_encode($gerado));
    $geradoT = atq_gerar_trabalho($srv, $HIST);
    ok(($geradoT['chamados'] ?? 0) >= 150 && ($geradoT['limpezas'] ?? 0) >= 200 && ($geradoT['historico_documentos'] ?? 0) >= 100,
        'seis meses de trabalho fictício no ritmo da produção (técnico e limpeza em 12x36, qualidade em dias úteis, com férias e atestado): ' . json_encode($geradoT));
    exec("mysqldump {$cred} --single-transaction {$HIST} | mysql {$cred} {$HISTC}", $o, $rcC1);
    exec("mysqldump {$cred} --single-transaction {$HIST} | mysql {$cred} {$CTRL}", $o, $rcC2);
    $srv->exec("INSERT INTO `{$HISTC}`.settings (setting_key, setting_value) VALUES ('ambiente.copia_anonimizavel', '{$HISTC}')");
    [$rc, , $err] = anonimizar($HISTC, ['--aplicar']);
    ok($rcC1 === 0 && $rcC2 === 0 && $rc === 0, 'cópia do histórico anonimizada pelo script' . ($rc ? " — {$err}" : ''));
    $nomesHist = $srv->query("SELECT full_name FROM `{$HIST}`.rh_employees WHERE full_name LIKE 'Pessoa Hist%'")->fetchAll(PDO::FETCH_COLUMN);

    // Controle positivo: o deslocamento da versão reprovada, feito aqui em SQL.
    $srv->exec("CREATE TABLE `{$CTRL}`.x_desloc (pessoa INT UNSIGNED PRIMARY KEY, d INT NOT NULL)");
    $srv->exec("INSERT INTO `{$CTRL}`.x_desloc SELECT id, 30 + FLOOR(RAND() * 371) FROM `{$CTRL}`.rh_employees");
    $srv->exec("UPDATE `{$CTRL}`.rh_employees e JOIN `{$CTRL}`.x_desloc x ON x.pessoa = e.id SET e.admission_date = e.admission_date - INTERVAL x.d DAY,
                  e.aso_admissional_date = e.aso_admissional_date - INTERVAL x.d DAY, e.leave_date = e.leave_date - INTERVAL x.d DAY, e.return_date = e.return_date - INTERVAL x.d DAY");
    foreach (['rh_employee_vaccines' => ['applied_at', 'valid_until'], 'rh_vacations' => ['start_date', 'end_date'], 'rh_training_records' => ['completed_at', 'expires_at'],
              'rh_shifts' => ['shift_date'], 'rh_schedules' => ['event_date'], 'rh_employee_records' => ['record_date'], 'rh_expirations' => ['expiry_date']] as $t => $cs) {
        $srv->exec("UPDATE `{$CTRL}`.`{$t}` t JOIN `{$CTRL}`.x_desloc x ON x.pessoa = t.employee_id SET "
            . implode(', ', array_map(fn ($c) => "t.`{$c}` = t.`{$c}` - INTERVAL x.d DAY", $cs)) . (isset(colunas_texto($CTRL)[$t]['updated_at']) ? ', t.updated_at = t.updated_at' : ''));
    }
    $srv->exec("DROP TABLE `{$CTRL}`.x_desloc");
    $pControle = atq_placar($srv, $HIST, atq_atacar($srv, $CTRL), $nomesHist);
    ok($pControle['admissoes_exatas'] >= 3 && $pControle['vacinas_no_mesmo_id'] >= 30 && $pControle['atestados_reconstruidos'] >= 20,
        'controle positivo (deslocamento da versão reprovada): o atacante recupera — ' . json_encode($pControle));

    // O caminho TRABALHO: o controle positivo é o próprio banco sem anonimizar.
    $pTrabCtrl = atq_placar_trabalho($srv, $HIST, atq_atacar_trabalho($srv, $HIST));
    ok($pTrabCtrl['ausencias'] === 6 && $pTrabCtrl['pela_conta'] === 6 && $pTrabCtrl['pelo_papel'] === 6 && $pTrabCtrl['pelo_numero_da_os'] === 2
        && $pTrabCtrl['conversas_diretas'] >= 1, 'controle positivo do caminho TRABALHO (banco sem anonimizar): o atacante acha as férias e os atestados — ' . json_encode($pTrabCtrl));
    $pTrab = atq_placar_trabalho($srv, $HIST, atq_atacar_trabalho($srv, $HISTC));
    ok($pTrab['ausencias'] === 6 && $pTrab['pela_conta'] === 0 && $pTrab['pelo_papel'] === 0 && $pTrab['pelo_numero_da_os'] === 0,
        "caminho TRABALHO na cópia: férias e atestados achados pela conta {$pTrab['pela_conta']}, pelo papel (o único técnico de equipamentos médicos, "
        . "a única limpeza do setor, a única qualidade do setor) {$pTrab['pelo_papel']}, pelo dia no número do chamado {$pTrab['pelo_numero_da_os']} (de {$pTrab['ausencias']})");
    ok($pTrab['conversas_diretas'] === 0, "conversas diretas (o par de contas) na cópia: {$pTrab['conversas_diretas']}");

    $ataque = atq_atacar($srv, $HISTC);
    $p = atq_placar($srv, $HIST, $ataque, $nomesHist);
    $caminhos = [];
    foreach ($ataque['palpites'] as $x) {
        foreach ($x['caminhos'] as $k => $n) {
            $caminhos[$k] = ($caminhos[$k] ?? 0) + 1;
        }
    }
    ksort($caminhos);
    echo '        caminhos com material na cópia (funcionários): ' . json_encode($caminhos) . "\n";
    ok($p['funcionarios_do_historico'] === 40 && $p['admissoes_exatas'] === 0, "datas originais recuperadas pelos caminhos T, A, C, V, D, R, N, P, H: {$p['admissoes_exatas']} de {$p['funcionarios_do_historico']} (palpites: {$p['palpites']})");
    ok($p['vacinas_no_mesmo_id'] === 0 && $p['afastamento_no_mesmo_id'] === 0, "comparação por id: vacinas da pessoa de verdade no mesmo id {$p['vacinas_no_mesmo_id']}, afastamento {$p['afastamento_no_mesmo_id']}");
    ok($p['atestados_reconstruidos'] === 0, "atestados reconstruídos pelo rastro (registro + agenda + ficha): {$p['atestados_reconstruidos']} (no histórico: 25)");
    ok($p['papel_certo'] === 0 && $ataque['papel'] === [], "papel pela escala 12x36 ou pelo número de conselho sem sigla: {$p['papel_certo']}");
    $sobra = [];
    foreach (['rh_schedules', 'rh_shifts', 'rh_training_records', 'rh_employee_vaccines', 'rh_vacations', 'rh_employee_records', 'rh_medical_certificates',
              'rh_employee_dependents', 'rh_expirations', 'rh_expiration_history'] as $t) {
        $n = (int) $srv->query("SELECT COUNT(*) FROM `{$HISTC}`.`{$t}`")->fetchColumn();
        if ($n > 0) {
            $sobra[] = "{$t} {$n}";
        }
    }
    $concessoes = (int) $srv->query("SELECT COUNT(DISTINCT x) FROM (SELECT granted_at x FROM `{$HISTC}`.user_module_access UNION SELECT added_at FROM `{$HISTC}`.user_group_members
                                      UNION SELECT created_at FROM `{$HISTC}`.doc_user_sectors UNION SELECT created_at FROM `{$HISTC}`.users) u")->fetchColumn();
    ok($sobra === [] && $concessoes === 1, 'na cópia do histórico: agenda, escalas, treinamentos, vacinas, férias, registros, atestados, dependentes e vencimentos vazios; '
        . "criação da conta, concessões, grupos e setores com um só valor ({$concessoes})" . ($sobra ? ' — sobrou: ' . implode(', ', $sobra) : ''));

    secao('Anonimizador: embaralhamentos');
    $tuplasDepois = $multiconjunto("SELECT CONCAT_WS('|', IFNULL(job_position_id, '-'), IFNULL(department_id, '-'), IFNULL(regional_council, '-')) FROM `{$COPIA}`.rh_employees");
    ok($tuplasDepois === $tuplasAntes, 'cargo + setor + sigla do conselho embaralhados entre os funcionários (os mesmos valores, redistribuídos com os números novos)');
    ok($multiconjunto("SELECT IFNULL(gender, '-') FROM `{$COPIA}`.rh_employees") === $generosAntes
        && $multiconjunto("SELECT IFNULL(contract_type, '-') FROM `{$COPIA}`.rh_employees") === $contratosAntes, 'gênero e contrato embaralhados (os mesmos valores, redistribuídos)');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.users WHERE job_title IS NOT NULL OR sector IS NOT NULL")->fetchColumn() === 0, 'cargo e setor digitados nas contas saíram');
    ok((int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_user_profile p JOIN `{$COPIA}`.rh_employees e ON e.id = p.employee_id WHERE NOT (p.department_id <=> e.department_id)")->fetchColumn() === 0,
        'o perfil da conta acompanha o setor da ficha ligada agora (não revela o setor original)');
    $vinculoPorContaDepois = $srv->query("SELECT user_id, employee_id FROM `{$COPIA}`.rh_user_profile WHERE employee_id IS NOT NULL")->fetchAll(PDO::FETCH_KEY_PAIR);
    $vinculoValido = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_user_profile p JOIN `{$COPIA}`.rh_employees e ON e.id = p.employee_id")->fetchColumn();
    ok(count($vinculoPorContaDepois) === count($vinculosAntes) && $vinculoValido === count($vinculosAntes) && $vinculoPorContaDepois !== $vinculoPorContaAntes,
        'vínculo conta ↔ funcionário embaralhado, com os números novos (as permissões de uma conta não levam mais à ficha original)');
    $quemFez = (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.rh_employees t LEFT JOIN `{$COPIA}`.rh_user_profile p ON p.employee_id = t.id
                                   WHERE t.created_by IS NOT NULL AND NOT (t.created_by <=> p.user_id)")->fetchColumn();
    ok($quemFez === 0, '"quem cadastrou" a ficha: só a conta ligada a ela agora, ou vazio');
    $depoisApagadas = array_map(fn ($t) => (int) $srv->query("SELECT COUNT(*) FROM `{$COPIA}`.`{$t}`")->fetchColumn(), $apagadas);
    ok(min($antesApagadas) >= 1 && max($depoisApagadas) === 0, 'todas as ' . count($apagadas) . ' tabelas "apagar" tinham linha antes e ficaram vazias (atestados, vacinas, férias, agenda, escalas, Busca Fonada...)');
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

    // Várias vezes seguidas: a numeração sorteada (dos médicos fictícios, antes;
    // dos funcionários, agora) não pode bater em chave única nenhuma.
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
    $srv->exec("ALTER TABLE `{$COPIA}`.users DROP COLUMN x_apelido");
    // Uma tabela que fica e passa a apontar para um funcionário (histórico pessoal novo): recusa.
    $srv->exec("ALTER TABLE `{$COPIA}`.man_parts ADD COLUMN employee_id INT UNSIGNED NULL");
    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 1 && str_contains($out, 'man_parts') && str_contains($err, 'apontam para um funcionário'), 'tabela que fica com employee_id (histórico pessoal novo): recusa até ser classificada como "apagar"');
    $srv->exec("ALTER TABLE `{$COPIA}`.man_parts DROP COLUMN employee_id");
    // Uma coluna de conta nova (quem conferiu a peça), fora das regras e de CONTAS_QUE_FICAM: recusa.
    $srv->exec("ALTER TABLE `{$COPIA}`.man_parts ADD COLUMN checked_by INT UNSIGNED NULL");
    [$rc, $out, $err] = anonimizar($COPIA, ['--aplicar']);
    ok($rc === 1 && str_contains($out, 'man_parts.checked_by') && str_contains($err, 'colunas de conta fora do catálogo'),
        'coluna de conta nova numa tabela que fica (quem fez o trabalho, com a data ao lado): recusa até ser classificada');
    $srv->exec("ALTER TABLE `{$COPIA}`.man_parts DROP COLUMN checked_by");

    if (in_array('tela', $SO, true)) {
        secao('Anonimizador: a cópia anonimizada funciona na tela');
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
