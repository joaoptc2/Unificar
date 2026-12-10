<?php
/**
 * Ambiente de testes com dados FICTÍCIOS — para os testadores do hospital.
 *
 * Cria um banco novo (pelo scripts/banco-local.php: schema, módulos e
 * migrações marcadas) e semeia dados inventados e coerentes para todos os
 * módulos: um usuário de teste por perfil, funcionários com CPF fictício
 * (000.000.0XX-XX) e nomes claramente inventados, e os casos que exercitam as
 * correções desta versão (vacinas, férias em 29/02, revisão de documento em
 * fim de mês, chamados nos dias 29 a 31, capa com cabeçalho e cor + fundo na
 * Intranet, escalas, agenda, chat, planejamento e Busca Fonada da CCIH).
 * Nenhum dado real; nada sai do banco criado.
 *
 * Uso (linha de comando):
 *   php scripts/ambiente-testes.php <banco> [--recriar] [--portal-de-testes]
 *
 *   <banco>              nome do banco a criar (letras, números e _)
 *   --recriar            zera e recria um banco que ESTE script criou antes
 *                        (é assim que se "zera o ambiente"; o resultado é
 *                        sempre o mesmo, com as datas relativas ao dia de hoje)
 *   --portal-de-testes   só no servidor de testes: permite semear o banco que
 *                        o config.php do próprio portal usa, DESDE QUE ele
 *                        esteja vazio (o banco recém-criado pelo provisionar.sh)
 *                        ou já tenha a marca deste script. Nunca vale para um
 *                        banco com tabelas que não foi criado aqui — a produção
 *                        não tem a marca e não está vazia.
 *
 * Recusas (nada é criado nem apagado):
 *   - o banco é o do config.php (o do portal), sem --portal-de-testes;
 *   - o nome difere do banco do portal, ou de um banco que já existe no
 *     servidor, só nas maiúsculas/minúsculas (no Linux seria OUTRO banco e o
 *     esquema falharia no meio, errno 121): escreva o nome como está;
 *   - o banco existe, tem tabelas e não tem a marca deste script;
 *   - o banco existe com a marca e faltou --recriar (se o semeio anterior
 *     parou no meio, a recusa diz isso: o ambiente está incompleto).
 *   Um banco que existe VAZIO (criado pela TI, sem tabelas) é aceito.
 *
 * As marcas: (1) o comentário do banco (CREATE/ALTER DATABASE ... COMMENT),
 * gravado logo ao criá-lo, ANTES do esquema — se o semeio parar no meio, o
 * banco pela metade ainda é reconhecido e o --recriar o zera; (2) depois do
 * esquema, settings.setting_key = 'ambiente.testes', com o nome do banco no
 * valor (JSON) e "situacao": "semeando" até o fim dos dados, quando vira
 * "pronto" — outra situação é semeio interrompido. As duas valem só com o
 * nome do próprio banco.
 * A senha de teste é AMB_SENHA_TESTE (scripts/_ambiente.php) —
 * só vale aqui. E-mail fica desligado no banco (settings mail.enabled = 0,
 * que vale sobre o config.php, a menos que ele tenha mail.lock).
 *
 * Conexão: DB_HOST (padrão: socket local), DB_PORT, DB_USER (padrão root),
 * DB_PASS — as mesmas do banco-local.php.
 */

declare(strict_types=1);

use Core\DB;

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require __DIR__ . '/_ambiente.php';

// Erro aparece na tela de quem rodou (o bootstrap manda para o log do portal).
ini_set('display_errors', 'stderr');
ini_set('log_errors', '0');

// ---------------------------------------------------------------------------
// Argumentos e recusas
// ---------------------------------------------------------------------------

$banco = '';
$recriar = false;
$portalDeTestes = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--recriar') {
        $recriar = true;
    } elseif ($a === '--portal-de-testes') {
        $portalDeTestes = true;
    } elseif (str_starts_with($a, '--')) {
        fwrite(STDERR, "Opção desconhecida: {$a}\n");
        exit(2);
    } elseif ($banco === '') {
        $banco = $a;
    } else {
        fwrite(STDERR, "Só um banco por vez.\n");
        exit(2);
    }
}
if ($banco === '' || !amb_nome_valido($banco)) {
    fwrite(STDERR, "Uso: php scripts/ambiente-testes.php <banco> [--recriar] [--portal-de-testes]\n"
        . "  <banco>: letras, números e _ (até 64).\n");
    exit(2);
}

function recusar(string $msg): never
{
    fwrite(STDERR, "Recusado, nada foi criado nem apagado: {$msg}\n");
    exit(1);
}

$srv = amb_pdo();

// O nome do portal com outra caixa (UNIFICAR_TESTES para unificar_testes)
// passava por "é o portal" (comparação sem maiúsculas) mas, no Linux, é outro
// banco; e qualquer nome que difere de um banco existente só na caixa faz o
// esquema falhar no meio (errno 121 nas chaves estrangeiras).
if (($portal = amb_portal_com_outra_caixa($banco)) !== null) {
    recusar("'{$banco}' difere do banco do portal ('{$portal}') só nas maiúsculas/minúsculas. Escreva o nome exatamente\n"
        . "  como está no config.php ('{$portal}', com --portal-de-testes no servidor de testes) ou escolha outro nome.");
}
if ($parecidos = amb_variacoes_de_caixa($srv, $banco)) {
    recusar("já existe o banco '" . implode("', '", $parecidos) . "', que difere de '{$banco}' só nas maiúsculas/minúsculas.\n"
        . "  Escreva o nome exatamente como está no servidor ou escolha outro nome.");
}

$existe = amb_banco_existe($srv, $banco);
$tabelas = $existe ? amb_qtd_tabelas($srv, $banco) : 0;
$marcado = $existe && $tabelas > 0 && amb_marcado_como_semeado($srv, $banco);
$pronto = $marcado && amb_situacao_semeado($srv, $banco) === 'pronto';
// Semeio que parou no meio: a marca em settings ainda em "semeando" (ela é
// gravada logo depois do esquema, antes dos dados, e só vira "pronto" no
// fim), ou só a marca no comentário (gravada ao criar o banco, antes do
// esquema) com a tabela settings ausente ou VAZIA. O comentário sozinho não
// basta: ele sobrevive à importação de um dump (que troca as tabelas, não o
// comentário), e um banco semeado e depois coberto pelo dump da produção
// passaria por "semeio interrompido" e seria apagado pelo --recriar. Por
// isso o comentário também é apagado assim que a marca em settings existe.
$interrompido = $existe && $tabelas > 0 && !$pronto
    && ($marcado || (amb_comentario_marca_semeado($srv, $banco) && amb_settings_vazia($srv, $banco)));
$doScript = $pronto || $interrompido;
$portalDeTestesTxt = amb_e_banco_do_portal($banco) ? ' --portal-de-testes' : '';

if (amb_e_banco_do_portal($banco)) {
    if (!$portalDeTestes) {
        recusar("'{$banco}' é o banco configurado em config.php (o do portal). Escolha outro nome.\n"
            . "  No servidor de TESTES, para semear o banco do próprio portal, use --portal-de-testes (e --recriar\n"
            . "  para zerá-lo); só funciona com o banco vazio ou já criado por este script.");
    }
    if (!$doScript && $tabelas > 0) {
        recusar("'{$banco}' é o banco do portal, tem {$tabelas} tabela(s) e NÃO foi criado por este script; --portal-de-testes não vale para ele.");
    }
}
if ($existe && $tabelas > 0 && !$doScript) {
    recusar("o banco '{$banco}' já existe, tem {$tabelas} tabela(s) e não foi criado por este script.");
}
if ($interrompido && !$recriar) {
    recusar("o banco '{$banco}' foi criado por este script, mas o semeio anterior parou no meio ({$tabelas} tabela(s),\n"
        . "  dados incompletos): não use este ambiente para testar. Para zerá-lo e semear de novo: --recriar{$portalDeTestesTxt}.");
}
if ($pronto && !$recriar) {
    recusar("o banco '{$banco}' já existe (criado por este script, semeio completo). Para zerá-lo: --recriar{$portalDeTestesTxt}.");
}

amb_avisos_do_config();

// ---------------------------------------------------------------------------
// Banco: criado (ou zerado) aqui, já com a marca no comentário; o
// banco-local.php aplica schema, módulos e migrações no banco vazio.
// ---------------------------------------------------------------------------

$comentario = $srv->quote(amb_comentario_semeado($banco));
if ($doScript && $recriar) {
    $srv->exec("DROP DATABASE `{$banco}`");
    $existe = false;
}
if (!$existe) {
    $srv->exec("CREATE DATABASE `{$banco}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT {$comentario}");
} else {
    // Existe vazio (criado pela TI ou pelo provisionar.sh): só ganha a marca.
    $srv->exec("ALTER DATABASE `{$banco}` COMMENT {$comentario}");
}

$cmd = [PHP_BINARY, __DIR__ . '/banco-local.php', $banco, '--admin-usuario=admin', '--admin-senha=' . AMB_SENHA_TESTE];
$proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
$saida = stream_get_contents($pipes[1]);
$erro = stream_get_contents($pipes[2]);
$rc = proc_close($proc);
if ($rc !== 0) {
    fwrite(STDERR, "banco-local.php falhou (código {$rc}):\n{$erro}{$saida}"
        . "\nO banco '{$banco}' ficou pela metade, com a marca deste script: corrija a causa e rode de novo com --recriar.\n");
    exit(1);
}

// Daqui em diante o núcleo (Core\DB e as classes dos módulos) fala com o
// banco NOVO: as regras de verdade do sistema (acesso padrão do funcionário,
// presets de permissão, validade de vacina, meses de calendário) semeiam os
// dados, em vez de uma cópia delas aqui.
$c = amb_conexao();
Core\Config::load(array_replace_recursive(Core\Config::all(), [
    'db'     => ['host' => $c['host'] !== '' ? $c['host'] : 'localhost', 'port' => (int) $c['port'],
                 'name' => $banco, 'user' => $c['user'], 'pass' => $c['pass']],
    'mail'   => ['enabled' => false],
    'moodle' => ['enabled' => false],
]));
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

// A marca em settings vem antes dos dados (a do comentário do banco veio
// antes do esquema): um semeio interrompido ainda pode ser zerado com --recriar.
DB::execute('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
    [AMB_MARCA_SEMEADO, json_encode(['banco' => $banco, 'script' => 'scripts/ambiente-testes.php',
        'criado_em' => date('Y-m-d H:i:s'), 'situacao' => 'semeando'], JSON_UNESCAPED_SLASHES)]);
// Daqui em diante, a marca em settings é a ÚNICA prova de que o banco veio
// deste script: o comentário sai. Senão, um dump importado por cima (que
// troca as tabelas e não o comentário) deixaria o banco com cara de "semeio
// interrompido", e o --recriar apagaria os dados do dump.
$srv->exec("ALTER DATABASE `{$banco}` COMMENT ''");

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------

/** INSERT de uma linha; devolve o id gerado (0 quando a tabela não tem auto_increment). */
function ins(string $tabela, array $linha): int
{
    $cols = array_keys($linha);
    DB::execute(
        'INSERT INTO `' . $tabela . '` (`' . implode('`, `', $cols) . '`) VALUES ('
        . implode(', ', array_fill(0, count($cols), '?')) . ')',
        array_values($linha)
    );
    return DB::lastId();
}

/** Data relativa a hoje ('+10 days', '-3 months'...). */
function dia(string $rel): string
{
    return date('Y-m-d', strtotime($rel));
}

/** Meses de calendário (a regra do sistema: 31/08 + 6 = 28 ou 29/02). */
function meses(string $data, int $n): string
{
    return (string) Core\Datas::somarMeses($data, $n);
}

$HASH_TESTE = password_hash(AMB_SENHA_TESTE, PASSWORD_BCRYPT, ['cost' => 12]);
$hoje = date('Y-m-d');

DB::execute("SET time_zone = '-03:00'");

// ---------------------------------------------------------------------------
// Identidade do ambiente e segurança do envio
// ---------------------------------------------------------------------------

$adminId = (int) DB::queryOne("SELECT id FROM users WHERE username = 'admin'")['id'];
DB::execute("UPDATE users SET name = 'Administrador de Testes', email = 'admin@teste.invalid', force_password_change = 0 WHERE id = ?", [$adminId]);
Core\Auth::stampPwdChange($adminId);

foreach ([
    'org_name'     => 'Hospital Fictício — AMBIENTE DE TESTES',
    'mail.enabled' => '0',   // vale sobre o config.php: nenhum e-mail sai do ambiente de testes
    'ia.ativo'     => '0',
] as $k => $v) {
    DB::execute('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [$k, $v]);
}

// ---------------------------------------------------------------------------
// Departamentos, cargos e setores
// ---------------------------------------------------------------------------

$dep = [];
foreach (['Enfermagem', 'Recursos Humanos', 'Manutenção', 'Qualidade', 'CCIH/SESMT', 'Tecnologia da Informação'] as $nome) {
    $dep[$nome] = ins('rh_departments', ['name' => $nome, 'description' => 'Departamento fictício do ambiente de testes']);
}
$cargo = [];
foreach ([
    ['Técnico(a) de enfermagem', 'Enfermagem'], ['Enfermeiro(a)', 'Enfermagem'],
    ['Analista de RH', 'Recursos Humanos'], ['Técnico(a) de manutenção', 'Manutenção'],
    ['Analista da qualidade', 'Qualidade'], ['Enfermeiro(a) da CCIH', 'CCIH/SESMT'],
    ['Analista de sistemas', 'Tecnologia da Informação'],
] as [$t, $d]) {
    $cargo[$t] = ins('rh_job_positions', ['title' => $t, 'department_id' => $dep[$d], 'description' => 'Cargo fictício']);
}

$setor = ['Geral' => 1];
foreach (['Qualidade', 'Enfermagem', 'Manutenção', 'CCIH'] as $s) {
    $setor[$s] = ins('doc_sectors', ['hospital_id' => 1, 'name' => $s, 'code' => strtoupper(substr($s, 0, 3)),
        'description' => 'Setor fictício do ambiente de testes', 'is_active' => 1]);
}

// ---------------------------------------------------------------------------
// Grupos com as permissões reais dos manifestos (presets)
// ---------------------------------------------------------------------------

/** Chaves de um preset do manifesto, expandidas contra o catálogo do módulo. */
function preset(string $modulo, string $preset): array
{
    $m = Core\Modules::manifest($modulo);
    return Core\Perms::expand($modulo, (array) ($m['presets'][$preset]['keys'] ?? []));
}

$grupos = [
    'Colaboradores (teste)' => [
        'descricao' => 'Todos os usuários de teste: chat e leitura/ciência de documentos',
        'chat'       => preset('chat', 'member'),
        'documentos' => ['dashboard.view', 'documents.view', 'documents.acknowledge'],
    ],
    'Teste: RH' => [
        'descricao' => 'Preset RH do módulo RH',
        'rh' => preset('rh', 'rh'),
    ],
    'Teste: CCIH/SESMT' => [
        'descricao' => 'Busca Fonada completa (preset CCIH) e vacinas dos funcionários',
        'enfermagem' => preset('enfermagem', 'ccih'),
        'rh'         => ['employees.view', 'vaccines.view', 'vaccines.edit', 'vaccines.config', 'certificates.view'],
    ],
    'Teste: Manutenção' => [
        'descricao' => 'Preset Gestor da Manutenção',
        'manutencao' => preset('manutencao', 'manager'),
    ],
    'Teste: Qualidade/Documentos' => [
        'descricao' => 'Preset Gestor de Documentos e cadastro de layouts',
        'documentos' => array_merge(preset('documentos', 'gestor'), Core\Perms::expand('documentos', ['layouts.*'])),
    ],
    'Teste: Intranet (editor)' => [
        'descricao' => 'Preset Editor da Intranet',
        'intranet' => preset('intranet', 'editor'),
    ],
    'Teste: Intranet (leitor)' => [
        'descricao' => 'Preset Leitor da Intranet',
        'intranet' => preset('intranet', 'leitor'),
    ],
    'Teste: Planejamento' => [
        'descricao' => 'Preset Gestor do Planejamento',
        'planejamento' => preset('planejamento', 'gestor'),
    ],
    'Teste: Enfermagem' => [
        'descricao' => 'Operador da Busca Fonada e escalas/agenda do RH (consulta)',
        'enfermagem' => preset('enfermagem', 'operador'),
        'rh'         => ['shifts.view', 'schedules.view'],
    ],
];
$grupoId = [];
foreach ($grupos as $nome => $def) {
    $grupoId[$nome] = ins('user_groups', ['name' => $nome, 'description' => $def['descricao']]);
    foreach ($def as $modulo => $chaves) {
        if ($modulo !== 'descricao') {
            Core\Perms::setGroupGrants($grupoId[$nome], $modulo, $chaves, $adminId);
        }
    }
}

// ---------------------------------------------------------------------------
// Usuários de teste por perfil (senha de teste, sem troca obrigatória)
// ---------------------------------------------------------------------------

$usr = ['admin' => $adminId];
function usuario(string $login, string $nome, array $gruposDoUsuario, string $cargoTexto, string $setorTexto): int
{
    global $HASH_TESTE, $grupoId, $usr;
    $id = ins('users', [
        'name' => $nome, 'username' => $login, 'email' => $login . '@teste.invalid', 'password_hash' => $HASH_TESTE,
        'is_admin' => 0, 'active' => 1, 'auth_source' => 'local', 'job_title' => $cargoTexto, 'sector' => $setorTexto,
        'force_password_change' => 0,
    ]);
    Core\Auth::stampPwdChange($id);
    foreach ($gruposDoUsuario as $g) {
        DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (?, ?)', [$grupoId[$g], $id]);
    }
    return $usr[$login] = $id;
}

$base = 'Colaboradores (teste)';
usuario('teste.rh', 'Teste RH (perfil fictício)', [$base, 'Teste: RH'], 'Analista de RH', 'Recursos Humanos');
usuario('teste.ccih', 'Teste CCIH/SESMT (perfil fictício)', [$base, 'Teste: CCIH/SESMT'], 'Enfermeiro(a) da CCIH', 'CCIH/SESMT');
usuario('teste.manutencao', 'Teste Manutenção (perfil fictício)', [$base, 'Teste: Manutenção'], 'Técnico(a) de manutenção', 'Manutenção');
usuario('teste.qualidade', 'Teste Qualidade (perfil fictício)', [$base, 'Teste: Qualidade/Documentos'], 'Analista da qualidade', 'Qualidade');
usuario('teste.intranet.editor', 'Teste Intranet Editor (perfil fictício)', [$base, 'Teste: Intranet (editor)'], 'Comunicação', 'Qualidade');
usuario('teste.intranet.leitor', 'Teste Intranet Leitor (perfil fictício)', [$base, 'Teste: Intranet (leitor)'], 'Recepção', 'Geral');
usuario('teste.planejamento', 'Teste Planejamento (perfil fictício)', [$base, 'Teste: Planejamento'], 'Gestão', 'Qualidade');
usuario('teste.enfermagem', 'Teste Enfermagem (perfil fictício)', [$base, 'Teste: Enfermagem'], 'Enfermeiro(a)', 'Enfermagem');
usuario('teste.semacesso', 'Teste Sem Acesso (perfil fictício)', [], 'Visitante', 'Geral');

// Conta "do Moodle": como o login pelo Moodle a cria (sem senha do portal,
// vinculada a um id do Moodle). Só entra com um Moodle DE TESTES ligado no
// config.php; serve para conferir como ela aparece e a regra do L6.
$usr['aluno.moodle'] = ins('users', [
    'name' => 'Aluno Moodle (conta fictícia)', 'username' => 'aluno.moodle', 'email' => 'aluno.moodle@moodle.local',
    'password_hash' => null, 'is_admin' => 0, 'active' => 1, 'auth_source' => 'moodle', 'moodle_user_id' => 900001,
]);
DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (?, ?)', [$grupoId[$base], $usr['aluno.moodle']]);

// Setores dos documentos (quem enxerga o quê; a Qualidade vê todos por sectors.view_all).
foreach ([
    'teste.rh' => ['Geral'], 'teste.ccih' => ['CCIH', 'Enfermagem', 'Geral'], 'teste.manutencao' => ['Manutenção', 'Geral'],
    'teste.intranet.editor' => ['Geral'], 'teste.intranet.leitor' => ['Geral'], 'teste.planejamento' => ['Geral', 'Qualidade'],
    'teste.enfermagem' => ['Enfermagem', 'Geral'], 'aluno.moodle' => ['Geral'],
] as $login => $setores) {
    foreach ($setores as $s) {
        DB::execute('INSERT IGNORE INTO doc_user_sectors (user_id, sector_id) VALUES (?, ?)', [$usr[$login], $setor[$s]]);
    }
}

// ---------------------------------------------------------------------------
// Funcionários (CPF fictício 000.000.0XX-XX, nomes claramente inventados)
// ---------------------------------------------------------------------------

$func = [];
$emp = [];
/**
 * @param array{conta?: 'pendente'|'ativa'|'desativada'} $opc
 */
function funcionario(string $chave, int $n, string $nome, string $nasc, string $genero, string $depto, string $cargoT,
                     string $status, string $admissao, string $email = '', array $opc = []): int
{
    global $dep, $cargo, $func, $emp, $usr, $adminId, $HASH_TESTE, $grupoId, $base, $setor;
    $cpf = amb_cpf($n);
    $id = ins('rh_employees', [
        'full_name' => $nome, 'cpf' => $cpf, 'birth_date' => $nasc, 'gender' => $genero,
        'phone' => sprintf('(00) 90000-%04d', $n), 'email' => $email ?: null,
        'address_street' => 'Rua Fictícia', 'address_number' => (string) (100 + $n), 'address_neighborhood' => 'Bairro de Testes',
        'address_city' => 'Cidade Fictícia', 'address_state' => 'SP', 'address_zip' => '00000-000',
        'job_position_id' => $cargo[$cargoT], 'department_id' => $dep[$depto], 'admission_date' => $admissao,
        'contract_type' => 'CLT', 'status' => $status,
        'termination_date' => $status === 'desligado' ? dia('-2 months') : null,
        'leave_date' => $status === 'afastado' ? dia('-20 days') : null,
        'return_date' => $status === 'afastado' ? dia('+40 days') : null,
        'aso_admissional_date' => $admissao, 'aso_next_date' => meses($admissao, 12 * (int) ceil((time() - strtotime($admissao)) / (365 * 86400))),
        'notes' => 'Funcionário fictício do ambiente de testes.', 'created_by' => $adminId,
    ]);
    $emp[$chave] = $id;
    $func[$chave] = ['id' => $id, 'cpf' => $cpf, 'nasc' => $nasc, 'nome' => $nome, 'admissao' => $admissao];
    if (isset($opc['conta'])) {
        $row = DB::queryOne('SELECT * FROM rh_employees WHERE id = ?', [$id]);
        $r = EmployeeAccess::ensure($row, $adminId);
        if ($r['status'] !== 'created') {
            throw new RuntimeException("acesso do funcionário fictício {$chave} não foi criado: {$r['status']}");
        }
        EmployeeAccess::grantPreset((int) $r['user_id'], $adminId);
        DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (?, ?)', [$grupoId[$base], $r['user_id']]);
        $setorDoc = $depto === 'Enfermagem' ? 'Enfermagem' : ($depto === 'Manutenção' ? 'Manutenção' : 'Geral');
        DB::execute('INSERT IGNORE INTO doc_user_sectors (user_id, sector_id) VALUES (?, ?)', [$r['user_id'], $setor[$setorDoc]]);
        if ($opc['conta'] === 'ativa') {
            DB::execute('UPDATE users SET password_hash = ?, force_password_change = 0, last_login_at = ? WHERE id = ?',
                [$HASH_TESTE, date('Y-m-d H:i:s', strtotime('-2 days')), $r['user_id']]);
            Core\Auth::stampPwdChange((int) $r['user_id']);
        } elseif ($opc['conta'] === 'desativada') {
            EmployeeAccess::setLinkedUserActive($id, false, $adminId);
        }
        $usr[$chave] = (int) $r['user_id'];
        $func[$chave]['user_id'] = (int) $r['user_id'];
        $func[$chave]['conta'] = $opc['conta'];
    }
    return $id;
}

funcionario('ana', 1, 'Ana Teste da Silva', '1985-03-15', 'F', 'Enfermagem', 'Técnico(a) de enfermagem', 'ativo', '2019-04-01', '', ['conta' => 'pendente']);
funcionario('bruno', 2, 'Bruno Fictício Souza', '1990-07-10', 'M', 'Manutenção', 'Técnico(a) de manutenção', 'ativo', '2020-02-03', 'bruno.ficticio@teste.invalid', ['conta' => 'ativa']);
funcionario('carla', 3, 'Carla Exemplo Lima', '1992-02-29', 'F', 'Enfermagem', 'Enfermeiro(a)', 'ativo', '2018-08-31', '', ['conta' => 'pendente']);
funcionario('diego', 4, 'Diego Modelo Costa', '1988-11-30', 'M', 'Recursos Humanos', 'Analista de RH', 'ativo', '2017-01-31', 'diego.modelo@teste.invalid');
funcionario('elisa', 5, 'Elisa Amostra Rocha', '1995-05-20', 'F', 'Enfermagem', 'Técnico(a) de enfermagem', 'ativo', dia('-4 months'));
funcionario('fabio', 6, 'Fábio Teste Nunes', '1983-09-12', 'M', 'CCIH/SESMT', 'Enfermeiro(a) da CCIH', 'ativo', '2016-06-01');
funcionario('gabriela', 7, 'Gabriela Demo Alves', '1991-12-31', 'F', 'Qualidade', 'Analista da qualidade', 'ativo', '2021-03-01', '', ['conta' => 'pendente']);
funcionario('hugo', 8, 'Hugo Ficção Martins', '1979-04-04', 'M', 'Enfermagem', 'Enfermeiro(a)', 'afastado', '2015-10-01', '', ['conta' => 'pendente']);
funcionario('iris', 9, 'Íris Simulada Barros', '1993-08-08', 'F', 'Tecnologia da Informação', 'Analista de sistemas', 'desligado', '2022-05-02', '', ['conta' => 'desativada']);
funcionario('joao', 10, 'João Protótipo Dias', '1987-01-25', 'M', 'Enfermagem', 'Técnico(a) de enfermagem', 'ativo', '2014-09-15');

// ---------------------------------------------------------------------------
// Vacinas: em dia, atrasada, esquema incompleto, o caso do V7 e um comprovante
// aguardando validação. Validade pela regra do sistema (Vaccine::computeDates).
// ---------------------------------------------------------------------------

$vac = [];
foreach (DB::query('SELECT * FROM rh_vaccines') as $v) {
    $vac[$v['key']] = $v;
}
function dose(string $func, string $vacina, int $n, string $data, array $extra = []): void
{
    global $emp, $vac, $adminId;
    [$validade] = Vaccine::computeDates($vac[$vacina], $n, $data);
    ins('rh_employee_vaccines', array_merge([
        'employee_id' => $emp[$func], 'vaccine_id' => $vac[$vacina]['id'], 'kind' => 'dose', 'dose_number' => $n,
        'applied_at' => $data, 'valid_until' => $validade, 'batch' => 'LOTE-TESTE-' . $n, 'manufacturer' => 'Fabricante fictício',
        'verified' => 1, 'verified_by' => $adminId, 'created_by' => $adminId,
    ], $extra));
}
function registro(string $func, string $vacina, string $tipo, string $data, array $extra = []): void
{
    global $emp, $vac, $adminId;
    ins('rh_employee_vaccines', array_merge([
        'employee_id' => $emp[$func], 'vaccine_id' => $vac[$vacina]['id'], 'kind' => $tipo, 'applied_at' => $data,
        'verified' => 1, 'verified_by' => $adminId, 'created_by' => $adminId,
    ], $extra));
}
/** As vacinas obrigatórias "de base", em dia (as que não são o assunto do caso). */
function vacinas_em_dia(string $f, array $exceto = []): void
{
    if (!in_array('hepatite_b', $exceto, true)) {
        dose($f, 'hepatite_b', 1, '2015-03-02'); dose($f, 'hepatite_b', 2, '2015-04-06'); dose($f, 'hepatite_b', 3, '2015-09-08');
        registro($f, 'hepatite_b', 'sorologia', '2015-11-10', ['result' => 'reagente', 'notes' => 'Anti-HBs reagente (fictício)']);
    }
    if (!in_array('dt_dtpa', $exceto, true)) {
        registro($f, 'dt_dtpa', 'esquema_previo', '2000-01-01', ['dose_label' => Vaccine::PRIOR_SCHEME_LABEL]);
        dose($f, 'dt_dtpa', 1, dia('-3 years'));
    }
    if (!in_array('triplice_viral', $exceto, true)) {
        dose($f, 'triplice_viral', 1, '2001-05-10'); dose($f, 'triplice_viral', 2, '2001-06-12');
    }
    if (!in_array('varicela', $exceto, true)) {
        registro($f, 'varicela', 'dispensa', '2010-01-01', ['reason' => 'Já teve a doença (história clínica, fictício)']);
    }
    if (!in_array('influenza', $exceto, true)) {
        dose($f, 'influenza', 1, dia('-5 months'));
    }
    if (!in_array('covid19', $exceto, true)) {
        dose($f, 'covid19', 1, dia('-7 months'));
    }
    if (!in_array('febre_amarela', $exceto, true)) {
        dose($f, 'febre_amarela', 1, '2018-02-28');
    }
    if (!in_array('hepatite_a', $exceto, true)) {
        dose($f, 'hepatite_a', 1, '2012-07-02'); dose($f, 'hepatite_a', 2, '2013-01-08');
    }
}

// Carla: tudo em dia.
vacinas_em_dia('carla');
// Diego: atrasada (influenza de mais de um ano e reforço da dT vencido).
vacinas_em_dia('diego', ['influenza', 'dt_dtpa']);
dose('diego', 'influenza', 1, dia('-14 months'));
registro('diego', 'dt_dtpa', 'esquema_previo', '1999-01-01', ['dose_label' => Vaccine::PRIOR_SCHEME_LABEL]);
dose('diego', 'dt_dtpa', 1, dia('-11 years'));
// Elisa: hepatite B com 2 doses (esquema incompleto; a 3ª pelo calendário 0-30-180).
vacinas_em_dia('elisa', ['hepatite_b']);
dose('elisa', 'hepatite_b', 1, dia('-70 days'));
dose('elisa', 'hepatite_b', 2, dia('-40 days'));
// Fábio (o caso do V7): hepatite B com 3 doses e sem anti-HBs — não fica
// "Em dia": "sorologia pendente (colher a partir de dd/mm)".
vacinas_em_dia('fabio', ['hepatite_b']);
dose('fabio', 'hepatite_b', 1, dia('-200 days'));
dose('fabio', 'hepatite_b', 2, dia('-170 days'));
dose('fabio', 'hepatite_b', 3, dia('-15 days'));
// Ana: comprovante de influenza enviado pelo portal, aguardando validação do RH/SESMT.
vacinas_em_dia('ana', ['influenza']);
registro('ana', 'influenza', 'dose', dia('-3 days'), ['dose_number' => 1, 'verified' => 0, 'verified_by' => null,
    'submitted_by_employee' => 1, 'notes' => 'Comprovante enviado pelo portal (fictício)',
    'valid_until' => Vaccine::computeDates($vac['influenza'], 1, dia('-3 days'))[0]]);
// João: em dia; Gabriela, Bruno e Hugo: só parte (aparecem como pendentes no painel).
vacinas_em_dia('joao');
vacinas_em_dia('gabriela', ['covid19', 'hepatite_a']);
dose('bruno', 'influenza', 1, dia('-2 months'));

// ---------------------------------------------------------------------------
// Férias (29/02), escalas, agenda, vencimentos e treinamentos
// ---------------------------------------------------------------------------

// Gabriela pediu férias começando em 29/02/2028, sem informar o período
// aquisitivo: o início do período é 28/02/2027 (regra corrigida), como a tela grava.
$inicio = '2028-02-29';
$vacG = ins('rh_vacations', [
    'employee_id' => $emp['gabriela'], 'period_start' => meses($inicio, -12), 'period_end' => $inicio,
    'start_date' => $inicio, 'end_date' => '2028-03-14', 'days' => 15, 'sold_days' => 0, 'installment' => 1,
    'status' => 'solicitada', 'notes' => 'Pedido fictício pelo portal (gozo começando em 29/02)', 'created_by' => $usr['gabriela'],
]);
ins('rh_requests', [
    'employee_id' => $emp['gabriela'], 'type' => 'ferias', 'vacation_id' => $vacG,
    'subject' => 'Férias: 29/02/2028 a 14/03/2028 (15 dias)',
    'body' => "Solicitação de férias enviada pelo portal.\nPeríodo de gozo: 29/02/2028 a 14/03/2028 (15 dias)\nAbono pecuniário (dias vendidos): 0",
    'requested_by' => $usr['gabriela'], 'status' => 'pendente',
]);
/**
 * O último período aquisitivo COMPLETO antes do gozo (de aniversário a
 * aniversário da admissão, em meses de calendário). O gozo cai no período
 * concessivo dele (os 12 meses seguintes), qualquer que seja o dia em que o
 * ambiente é semeado — um período fixo ficava, com o tempo, fora do
 * concessivo, e um período posterior ao gozo parecia defeito do sistema.
 * @return array{0:string,1:string} [início, fim]
 */
function periodo_aquisitivo_anterior(string $admissao, string $gozo): array
{
    $ultimo = null;
    for ($k = 1; $k < 100; $k++) {
        $ini = meses($admissao, 12 * ($k - 1));
        $fim = (new DateTimeImmutable(meses($admissao, 12 * $k)))->modify('-1 day')->format('Y-m-d');
        if ($fim >= $gozo) {
            break;
        }
        $ultimo = [$ini, $fim];
    }
    if ($ultimo === null) {
        throw new LogicException("gozo em {$gozo} antes de completar o 1º período aquisitivo (admissão {$admissao})");
    }
    return $ultimo;
}
[$pIni, $pFim] = periodo_aquisitivo_anterior($func['ana']['admissao'], dia('+35 days'));
ins('rh_vacations', [
    'employee_id' => $emp['ana'], 'period_start' => $pIni, 'period_end' => $pFim,
    'start_date' => dia('+35 days'), 'end_date' => dia('+49 days'), 'days' => 15, 'sold_days' => 0, 'installment' => 1,
    'status' => 'aprovada', 'approved_by' => $usr['teste.rh'], 'approved_at' => date('Y-m-d H:i:s', strtotime('-5 days')),
    'created_by' => $usr['teste.rh'],
]);
// João: férias já gozadas, começando no dia bissexto 29/02/2024, do período
// aquisitivo anterior a elas (15/09/2022 a 14/09/2023).
[$pIni, $pFim] = periodo_aquisitivo_anterior($func['joao']['admissao'], '2024-02-29');
ins('rh_vacations', [
    'employee_id' => $emp['joao'], 'period_start' => $pIni, 'period_end' => $pFim,
    'start_date' => '2024-02-29', 'end_date' => '2024-03-29', 'days' => 30, 'sold_days' => 0, 'installment' => 1,
    'status' => 'concluida', 'created_by' => $usr['teste.rh'],
]);

// Escalas do mês atual e do próximo (inclui os dias 29 a 31).
$tpl = [];
foreach (DB::query('SELECT id, name FROM rh_shift_templates') as $t) {
    $tpl[$t['name']] = (int) $t['id'];
}
$ini = new DateTimeImmutable(date('Y-m-01'));
$fim = $ini->modify('+2 months');
$escala = [
    'joao'  => ['12x36 Dia', '07:00:00', '19:00:00', 0],
    'ana'   => ['12x36 Dia', '07:00:00', '19:00:00', 1],
    'carla' => ['12x36 Noite', '19:00:00', '07:00:00', 0],
    'elisa' => ['12x36 Noite', '19:00:00', '07:00:00', 1],
];
for ($d = $ini; $d < $fim; $d = $d->modify('+1 day')) {
    $n = (int) $d->format('j');
    foreach ($escala as $f => [$modelo, $hi, $hf, $paridade]) {
        if ($n % 2 !== $paridade) {
            continue;
        }
        ins('rh_shifts', [
            'employee_id' => $emp[$f], 'department_id' => $dep['Enfermagem'], 'template_id' => $tpl[$modelo],
            'shift_date' => $d->format('Y-m-d'), 'start_time' => $hi, 'end_time' => $hf, 'type' => 'regular',
            'status' => $d->format('Y-m-d') < $hoje ? 'realizado' : 'agendado', 'created_by' => $usr['teste.rh'],
        ]);
    }
}

// Vencimentos (RH) e um evento de agenda ligado a um deles.
$venc = ins('rh_expirations', [
    'employee_id' => $emp['joao'], 'type' => 'aso_periodico', 'title' => 'ASO periódico', 'description' => 'Exame periódico (fictício)',
    'issue_date' => meses(dia('-12 months'), 0), 'expiry_date' => dia('+20 days'), 'status' => 'proximo_vencimento', 'alert_days' => 30,
    'created_by' => $usr['teste.rh'],
]);
ins('rh_expirations', [
    'employee_id' => $emp['carla'], 'type' => 'conselho_regional', 'title' => 'Anuidade do conselho', 'description' => 'Registro profissional (fictício)',
    'issue_date' => '2026-02-28', 'expiry_date' => '2027-02-28', 'status' => 'valido', 'alert_days' => 60, 'created_by' => $usr['teste.rh'],
]);
ins('rh_expirations', [
    'employee_id' => $emp['diego'], 'type' => 'certificacao', 'title' => 'Certificado de brigada', 'description' => 'Brigada de incêndio (fictício)',
    'issue_date' => dia('-25 months'), 'expiry_date' => dia('-1 month'), 'status' => 'vencido', 'alert_days' => 30, 'created_by' => $usr['teste.rh'],
]);
foreach ([
    ['Treinamento NR-32 (turma de teste)', dia('+7 days'), '14:00:00', '16:00:00', 'treinamento', null, null, '#198754'],
    ['Vencimento: ASO periódico', dia('+20 days'), null, null, 'vencimento', 'joao', $venc, '#dc3545'],
    ['Reunião de equipe da enfermagem', dia('+2 days'), '10:00:00', '11:00:00', 'reuniao', null, null, '#0d6efd'],
    ['Integração de novos colaboradores', meses(date('Y-m-t'), 0), '09:00:00', '12:00:00', 'compromisso', null, null, '#fd7e14'],
] as [$titulo, $data, $hi, $hf, $tipo, $f, $expId, $cor]) {
    ins('rh_schedules', [
        'employee_id' => $f ? $emp[$f] : null, 'title' => $titulo, 'description' => 'Evento fictício do ambiente de testes',
        'event_date' => $data, 'event_time' => $hi, 'end_time' => $hf, 'event_type' => $tipo, 'expiration_id' => $expId,
        'color' => $cor, 'created_by' => $usr['teste.rh'],
    ]);
}

// Treinamento com validade de 6 meses concluído em 31/08: vence no fim de
// fevereiro (28 ou 29/02), não em 02 ou 03/03.
$nr32 = ins('rh_training_catalog', ['title' => 'NR-32 — Segurança em serviços de saúde', 'description' => 'Treinamento fictício',
    'category' => 'Obrigatório', 'hours' => 4, 'mandatory' => 1, 'validity_months' => 6, 'active' => 1]);
ins('rh_training_catalog', ['title' => 'Higienização das mãos', 'description' => 'Treinamento fictício', 'category' => 'CCIH',
    'hours' => 1, 'mandatory' => 1, 'validity_months' => 12, 'active' => 1]);
$conclusao = (date('Y') - (date('m') < '09' ? 1 : 0)) . '-08-31';
foreach (['ana', 'carla', 'joao'] as $f) {
    ins('rh_training_records', ['employee_id' => $emp[$f], 'catalog_id' => $nr32, 'title' => 'NR-32 — Segurança em serviços de saúde',
        'completed_at' => $conclusao, 'expires_at' => meses($conclusao, 6), 'hours' => 4, 'notes' => 'Registro fictício',
        'created_by' => $usr['teste.rh']]);
}

ins('rh_announcements', [
    'title' => 'Bem-vindo(a) ao ambiente de testes', 'summary' => 'Este portal é só para testes: os dados são fictícios.',
    'body' => "Este é o ambiente de testes do portal. Todos os nomes, CPFs e registros são inventados.\nUse à vontade: ele pode ser zerado a qualquer momento.",
    'type' => 'informativo', 'published_at' => date('Y-m-d H:i:s'), 'pinned' => 1, 'show_in_portal' => 1, 'send_email' => 0,
    'created_by' => $usr['teste.rh'],
]);

// ---------------------------------------------------------------------------
// Documentos controlados (todos escritos no editor: nenhum arquivo em uploads/)
// ---------------------------------------------------------------------------

// Os documentos semeados ficam como o editor os grava: fonte e tamanho do
// layout (que ganha fonte e tamanho padrão, como a TI configura) e o HTML na
// forma que o editor posta (listas do Quill 2: <ol><li data-list=...> com o
// <span class="ql-ui">). Assim, abrir e salvar sem mexer não gera versão — o
// que os testadores conferem (R31); tests/ambiente/testar.php confere no
// navegador. Sem fonte no layout e no documento, o editor escolhia a 1ª opção
// da lista (Arial 8pt), o 1º "Salvar" de cada documento semeado gravava uma
// versão nova e todo documento novo nascia em 8pt.
$layoutPadrao = (int) DB::queryOne('SELECT id FROM intra_layouts WHERE is_default = 1 ORDER BY id LIMIT 1')['id'];
DB::execute('UPDATE intra_layouts SET default_font = ?, default_font_size = ? WHERE id = ?',
    [AMB_FONTE_PADRAO, AMB_TAMANHO_PADRAO, $layoutPadrao]);
function documento(array $d): int
{
    global $layoutPadrao;
    $id = ins('doc_documents', array_merge([
        'hospital_id' => 1, 'is_controlled' => 1, 'category' => 'Procedimento Operacional Padrão (POP)',
        'responsible' => 'Qualidade (fictício)', 'confidentiality' => 'internal', 'notify_days_before' => 30,
        'source' => 'editor', 'layout_id' => $layoutPadrao, 'font_family' => AMB_FONTE_PADRAO, 'font_size' => AMB_TAMANHO_PADRAO,
        'current_version' => 1, 'ack_cycle' => 1,
    ], $d));
    $doc = DB::queryOne('SELECT * FROM doc_documents WHERE id = ?', [$id]);
    DB::execute('INSERT INTO doc_document_versions (document_id, version, content_html, layout_id, font_family, font_size, expiration_date, notes, created_by)
                 VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)',
        [$id, $doc['content_html'], $doc['layout_id'], $doc['font_family'], $doc['font_size'], $doc['expiration_date'],
         'Versão inicial (fictícia)', $doc['created_by']]);
    DB::execute("INSERT INTO doc_document_history (document_id, event, to_status, version, cycle, summary, user_id)
                 VALUES (?, 'created', ?, 1, 1, 'Documento cadastrado', ?)", [$id, $doc['status'], $doc['created_by']]);
    return $id;
}
/** Lista na forma que o editor (Quill 2) grava: $tipo 'ordered' ou 'bullet'. */
function lista_do_editor(string $tipo, array $itens): string
{
    return '<ol>' . implode('', array_map(fn (string $i) => '<li data-list="' . $tipo . '"><span class="ql-ui"></span>'
        . htmlspecialchars($i, ENT_QUOTES) . '</li>', $itens)) . '</ol>';
}
$texto = fn (string $t) => '<h2>' . htmlspecialchars($t) . '</h2><p>Conteúdo fictício do ambiente de testes. '
    . 'Objetivo, responsabilidades e passo a passo inventados para conferir a tela.</p>'
    . lista_do_editor('ordered', ['Primeiro passo de exemplo.', 'Segundo passo de exemplo.']);

// Validade 31/08 com revisão a cada 6 meses: próxima revisão em 28 ou 29/02.
$validadeFimDeMes = (date('Y') + 1) . '-08-31';
$docPop = documento([
    'sector_id' => $setor['Enfermagem'], 'status' => 'approved', 'title' => 'POP — Higienização das mãos (exemplo)',
    'document_code' => 'POP-ENF-001', 'expiration_date' => $validadeFimDeMes, 'review_interval_months' => 6,
    'next_review_date' => meses($validadeFimDeMes, 6), 'content_html' => $texto('Higienização das mãos'),
    'created_by' => $usr['teste.qualidade'], 'approved_by' => $usr['teste.qualidade'], 'approved_at' => date('Y-m-d H:i:s', strtotime('-10 days')),
]);
documento([
    'sector_id' => $setor['Enfermagem'], 'status' => 'pending_review', 'title' => 'Protocolo — Prevenção de quedas (exemplo)',
    'document_code' => 'PRT-ENF-002', 'expiration_date' => dia('+1 year'), 'review_interval_months' => 12,
    'next_review_date' => meses(dia('+1 year'), 12), 'content_html' => $texto('Prevenção de quedas'), 'created_by' => $usr['teste.qualidade'],
]);
documento([
    'sector_id' => $setor['Qualidade'], 'status' => 'approved', 'title' => 'Alvará sanitário (exemplo fictício)',
    'category' => 'Licença / Alvará', 'issuing_body' => 'Vigilância sanitária (fictício)', 'document_code' => 'ALV-001',
    'expiration_date' => dia('+20 days'), 'review_interval_months' => 12, 'next_review_date' => meses(dia('+20 days'), 12),
    'content_html' => $texto('Alvará sanitário'), 'created_by' => $usr['teste.qualidade'], 'approved_by' => $usr['teste.qualidade'],
    'approved_at' => date('Y-m-d H:i:s', strtotime('-200 days')),
]);
documento([
    'sector_id' => $setor['Manutenção'], 'status' => 'expired', 'title' => 'Plano de contingência de energia (exemplo)',
    'document_code' => 'PLN-MAN-001', 'expiration_date' => dia('-9 days'), 'review_interval_months' => 12,
    'next_review_date' => meses(dia('-9 days'), 12), 'content_html' => $texto('Plano de contingência de energia'),
    'created_by' => $usr['teste.qualidade'],
]);
documento([
    'sector_id' => $setor['Geral'], 'status' => 'approved', 'is_controlled' => 0, 'title' => 'Comunicado — Horário da cantina (exemplo)',
    'category' => 'Comunicado', 'content_html' => $texto('Horário da cantina'), 'created_by' => $usr['teste.qualidade'],
    'review_interval_months' => 12,
]);
DB::execute('INSERT INTO doc_document_acknowledgments (document_id, user_id, cycle, document_version, document_status) VALUES (?, ?, 1, 1, ?)',
    [$docPop, $usr['joao'] ?? $usr['carla'], 'approved']);

// ---------------------------------------------------------------------------
// Manutenção: equipamentos, técnicos, planos e chamados nos dias 29 a 31
// ---------------------------------------------------------------------------

$manSetor = [];
foreach (['UTI', 'Centro Cirúrgico', 'Enfermaria 2º andar', 'Casa de máquinas'] as $s) {
    $manSetor[$s] = ins('man_sectors', ['hospital_id' => 1, 'name' => $s, 'description' => 'Setor fictício', 'status' => 'active']);
}
$cat = [];
foreach (['Monitor multiparamétrico', 'Bomba de infusão', 'Ar-condicionado', 'Gerador'] as $c) {
    $cat[$c] = ins('man_equipment_categories', ['hospital_id' => 1, 'name' => $c, 'description' => 'Categoria fictícia']);
}
$eq = [];
foreach ([
    ['MON-01', 'Monitor multiparamétrico leito 1', 'Monitor multiparamétrico', 'UTI', 'high'],
    ['BIN-07', 'Bomba de infusão 07', 'Bomba de infusão', 'UTI', 'critical'],
    ['AC-CC1', 'Ar-condicionado sala cirúrgica 1', 'Ar-condicionado', 'Centro Cirúrgico', 'high'],
    ['GER-01', 'Gerador principal', 'Gerador', 'Casa de máquinas', 'critical'],
    ['MON-12', 'Monitor multiparamétrico enfermaria', 'Monitor multiparamétrico', 'Enfermaria 2º andar', 'medium'],
] as [$cod, $nome, $c, $s, $crit]) {
    $eq[$cod] = ins('man_equipment', [
        'hospital_id' => 1, 'sector_id' => $manSetor[$s], 'category_id' => $cat[$c], 'code' => $cod, 'name' => $nome,
        'manufacturer' => 'Fabricante fictício', 'model' => 'Modelo X', 'serial_number' => 'SN-TESTE-' . $cod,
        'acquisition_date' => '2020-01-31', 'installation_date' => '2020-02-29', 'useful_life_years' => 10,
        'criticality' => $crit, 'status' => 'active', 'description' => 'Equipamento fictício do ambiente de testes',
    ]);
}
$tecManut = ins('man_technicians', ['hospital_id' => 1, 'user_id' => $usr['teste.manutencao'], 'name' => 'Teste Manutenção (perfil fictício)',
    'specialty' => 'Eletromecânica', 'phone' => '(00) 90000-0901', 'email' => 'teste.manutencao@teste.invalid', 'status' => 'available']);
ins('man_technicians', ['hospital_id' => 1, 'user_id' => $usr['bruno'], 'name' => 'Bruno Fictício Souza',
    'specialty' => 'Equipamentos médicos', 'phone' => '(00) 90000-0002', 'email' => 'bruno.ficticio@teste.invalid', 'status' => 'available']);

// Plano mensal no dia 31: o próximo vai para o último dia do mês seguinte (D1).
$fimDoMes = (new DateTimeImmutable('last day of next month'))->format('Y-m-d');
foreach ([
    ['GER-01', 'Teste mensal do gerador (dia 31)', 'monthly', (date('Y') + 1) . '-01-31'],
    ['AC-CC1', 'Limpeza de filtros (fim do mês)', 'monthly', $fimDoMes],
    ['MON-01', 'Preventiva trimestral do monitor', 'quarterly', '2027-11-30'],
] as [$cod, $titulo, $freq, $prox]) {
    ins('man_maintenance_plans', ['hospital_id' => 1, 'equipment_id' => $eq[$cod], 'title' => $titulo,
        'description' => 'Plano fictício', 'frequency' => $freq, 'next_date' => $prox, 'status' => 'active']);
}
// Chamados (OS) abertos nos dias 29, 30 e 31 dos últimos 6 meses (quando o dia
// existe) e alguns no meio do mês: o gráfico "OS por mês" tem de mostrar 6 meses
// sem repetir nem pular nenhum.
$tipos = ['corrective', 'preventive', 'corrective', 'inspection'];
$prior = ['medium', 'high', 'low', 'critical'];
$k = 0;
for ($m = 5; $m >= 0; $m--) {
    $mes = new DateTimeImmutable(date('Y-m-01') . " -{$m} months");
    foreach ([1, 15, 29, 30, 31] as $diaDoMes) {
        if ($diaDoMes > (int) $mes->format('t')) {
            continue;
        }
        $quando = $mes->setDate((int) $mes->format('Y'), (int) $mes->format('n'), $diaDoMes)->format('Y-m-d') . ' 10:00:00';
        if ($quando > date('Y-m-d H:i:s')) {
            continue;
        }
        $k++;
        $status = $m === 0 ? ($k % 2 ? 'open' : 'in_progress') : ($k % 5 === 0 ? 'cancelled' : 'completed');
        $codigos = array_keys($eq);
        $osId = ins('man_service_orders', [
            'hospital_id' => 1, 'equipment_id' => $eq[$codigos[$k % count($codigos)]],
            'os_number' => 'OS-' . str_replace('-', '', substr($quando, 0, 10)) . '-T' . sprintf('%03d', $k),
            'type' => $tipos[$k % 4], 'priority' => $prior[$k % 4], 'status' => $status,
            'title' => 'Chamado de teste ' . $k . ' (aberto em ' . substr($quando, 8, 2) . '/' . substr($quando, 5, 2) . ')',
            'description' => 'Defeito fictício para o ambiente de testes.', 'solution' => $status === 'completed' ? 'Solução fictícia aplicada.' : null,
            'assigned_to' => $tecManut, 'created_by' => $usr['teste.manutencao'], 'scheduled_date' => substr($quando, 0, 10),
            'started_at' => in_array($status, ['completed', 'in_progress'], true) ? $quando : null,
            'completed_at' => $status === 'completed' ? date('Y-m-d H:i:s', strtotime($quando . ' +1 day')) : null,
            'actual_hours' => $status === 'completed' ? 2 : null, 'cost' => $status === 'completed' ? 150 : null,
            'created_at' => $quando, 'updated_at' => $quando,
        ]);
        ins('man_os_history', ['os_id' => $osId, 'user_id' => $usr['teste.manutencao'], 'user_name' => 'Teste Manutenção (perfil fictício)',
            'action' => 'Criada', 'details' => 'OS de teste', 'created_at' => $quando]);
    }
}
foreach ([['FLT-01', 'Filtro de ar G4', 12, 5], ['FUS-10', 'Fusível 10A', 3, 10], ['CAB-ECG', 'Cabo de ECG 5 vias', 4, 2]] as [$cod, $nome, $q, $min]) {
    ins('man_parts', ['hospital_id' => 1, 'code' => $cod, 'name' => $nome, 'description' => 'Peça fictícia', 'unit' => 'un',
        'quantity' => $q, 'min_quantity' => $min, 'unit_cost' => 25, 'supplier' => 'Fornecedor fictício', 'location' => 'Almoxarifado', 'status' => 'active']);
}

// ---------------------------------------------------------------------------
// Intranet: layout de capa com cabeçalho (R68) e texto com cor e fundo (R31)
// ---------------------------------------------------------------------------

$layoutCapa = ins('intra_layouts', [
    'name' => 'Capa institucional com cabeçalho (teste)', 'description' => 'Capa com cabeçalho repetido: confere se ele não cobre o título da capa (R68)',
    'kind' => 'both', 'page_size' => 'A4', 'orientation' => 'portrait',
    'margin_top' => 25, 'margin_right' => 15, 'margin_bottom' => 20, 'margin_left' => 15,
    'header_html' => '<div style="border-bottom:2px solid #0d5c8f;padding-bottom:4px;"><strong style="color:#0d5c8f;">{{org}}</strong> — <span>{{titulo}}</span></div>',
    'footer_html' => '<div style="border-top:1px solid #ccc;font-size:8pt;color:#666;">Documento fictício — v{{versao}} — {{data}}</div>',
    'header_height' => 18, 'footer_height' => 10,
    'cover_html' => '<div style="text-align:center;padding-top:10px;"><h1 style="font-size:28pt;color:#0d5c8f;margin:0;">{{titulo}}</h1>'
        . '<p style="font-size:14pt;">{{org}}</p><p>Versão {{versao}} — {{data}}</p></div>',
    'default_font' => AMB_FONTE_PADRAO, 'default_font_size' => AMB_TAMANHO_PADRAO,
    'is_default' => 0, 'active' => 1, 'created_by' => $adminId,
]);
/**
 * Documento da Intranet com as versões dadas ([html, nota], da 1ª à atual). O
 * conteúdo do documento é o da última versão; a capa sem conteúdo próprio
 * fica NULL, como o editor grava ("vazio = modelo de capa do layout").
 */
function intranet(string $titulo, array $versoes, string $status, int $layout, ?int $capa, int $publico = 0): int
{
    global $usr;
    $autor = $usr['teste.intranet.editor'];
    $fonte = ['font_family' => AMB_FONTE_PADRAO, 'font_size' => AMB_TAMANHO_PADRAO];
    $id = ins('intra_documents', [
        'title' => $titulo, 'layout_id' => $layout, 'cover_layout_id' => $capa, 'content_html' => end($versoes)[0], 'cover_html' => null,
        'status' => $status, 'is_public' => $publico, 'public_token' => bin2hex(random_bytes(16)),
        'current_version' => count($versoes), 'created_by' => $autor, 'updated_by' => $autor,
    ] + $fonte);
    $v = 1;
    foreach ($versoes as [$conteudo, $nota]) {
        ins('intra_document_versions', ['document_id' => $id, 'version' => $v++, 'title' => $titulo, 'layout_id' => $layout,
            'cover_layout_id' => $capa, 'content_html' => $conteudo, 'cover_html' => null, 'note' => $nota, 'created_by' => $autor] + $fonte);
    }
    return $id;
}
$manual1 = '<h1>Manual de boas-vindas</h1><p>Texto fictício da primeira versão.</p>';
$manual2 = '<h1>Manual de boas-vindas</h1><p>Texto fictício revisado: horários, ramais e regras da casa (todos inventados).</p>'
    . lista_do_editor('bullet', ['Ramal da recepção: 0000 (fictício)', 'Ramal da TI: 0001 (fictício)']);
intranet('Manual de boas-vindas (capa com cabeçalho)', [[$manual1, 'Criação do documento'], [$manual2, 'Revisão de exemplo']],
    'published', $layoutPadrao, $layoutCapa);
intranet('Cor e fundo no mesmo trecho (teste)', [[
    '<p>Abra e salve sem mexer em nada: não pode surgir versão nova.</p>'
    . '<p><span style="background-color: rgb(255, 255, 0); color: rgb(230, 0, 0);">Este trecho tem cor de texto e cor de fundo.</span> '
    . 'E este outro, <span style="color: rgb(0, 102, 204);">só cor</span>.</p>', 'Criação do documento']],
    'draft', $layoutPadrao, null);
intranet('Comunicado — Horário de visitas (exemplo)', [['<p>Visitas das 14h às 16h (horário fictício).</p>', 'Criação do documento']],
    'published', $layoutPadrao, null, 1);

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

$geral = (int) DB::queryOne("SELECT id FROM chat_channels WHERE slug = 'geral'")['id'];
$canais = ['geral' => $geral];
foreach ([['plantao-enfermagem', 'Plantão da enfermagem', 'Avisos da passagem de plantão (fictício)'],
          ['manutencao', 'Manutenção', 'Chamados e avisos da manutenção (fictício)']] as [$slug, $nome, $desc]) {
    $canais[$slug] = ins('chat_channels', ['name' => $nome, 'slug' => $slug, 'description' => $desc, 'type' => 'public',
        'created_by' => $adminId]);
}
$membrosChat = ['admin', 'teste.rh', 'teste.ccih', 'teste.manutencao', 'teste.qualidade', 'teste.intranet.editor',
    'teste.intranet.leitor', 'teste.planejamento', 'teste.enfermagem', 'ana', 'bruno', 'carla', 'gabriela'];
foreach ($membrosChat as $l) {
    DB::execute("INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, ?)",
        [$geral, $usr[$l], $l === 'admin' ? 'owner' : 'member']);
}
foreach (['teste.enfermagem', 'teste.ccih', 'ana', 'carla'] as $l) {
    DB::execute("INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, 'member')", [$canais['plantao-enfermagem'], $usr[$l]]);
}
foreach (['teste.manutencao', 'bruno', 'teste.qualidade'] as $l) {
    DB::execute("INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, 'member')", [$canais['manutencao'], $usr[$l]]);
}
$msg = function (string $canal, string $quem, string $texto, string $quando) use (&$canais, &$usr): void {
    ins('chat_messages', ['channel_id' => $canais[$canal], 'user_id' => $usr[$quem], 'content' => $texto, 'type' => 'text',
        'created_at' => $quando, 'updated_at' => $quando]);
};
$msg('geral', 'admin', 'Bem-vindos ao ambiente de testes! Aqui tudo é fictício.', date('Y-m-d H:i:s', strtotime('-2 days')));
$msg('geral', 'teste.rh', 'Lembrete: a campanha de vacinação (fictícia) começa na semana que vem.', date('Y-m-d H:i:s', strtotime('-1 day')));
$msg('plantao-enfermagem', 'teste.enfermagem', 'Passagem de plantão de teste: sem intercorrências.', date('Y-m-d H:i:s', strtotime('-5 hours')));
$msg('manutencao', 'teste.manutencao', 'O gerador passa pelo teste mensal no dia 31 (exemplo).', date('Y-m-d H:i:s', strtotime('-3 hours')));
$dmSlug = 'dm-' . min($usr['teste.rh'], $usr['teste.qualidade']) . '-' . max($usr['teste.rh'], $usr['teste.qualidade']);
$canais['dm'] = ins('chat_channels', ['name' => $dmSlug, 'slug' => $dmSlug, 'description' => '', 'type' => 'direct', 'created_by' => $usr['teste.rh']]);
foreach (['teste.rh', 'teste.qualidade'] as $l) {
    DB::execute("INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, 'member')", [$canais['dm'], $usr[$l]]);
}
$msg('dm', 'teste.rh', 'Oi! Pode revisar o POP de higienização das mãos? (mensagem fictícia)', date('Y-m-d H:i:s', strtotime('-50 minutes')));

// ---------------------------------------------------------------------------
// Planejamento
// ---------------------------------------------------------------------------

$plano = ins('plan_plans', ['title' => 'Plano de ação — Acreditação (exemplo)', 'description' => 'Plano fictício do ambiente de testes',
    'kind' => 'work_plan', 'status' => 'active', 'sector' => 'Qualidade', 'owner_id' => $usr['teste.planejamento'],
    'start_date' => dia('-1 month'), 'end_date' => meses(date('Y-m-t'), 6), 'progress' => 30,
    'created_by' => $usr['teste.planejamento'], 'updated_by' => $usr['teste.planejamento']]);
$obj = ins('plan_plan_items', ['plan_id' => $plano, 'kind' => 'objective', 'title' => 'Obter a acreditação (exemplo)', 'status' => 'in_progress',
    'priority' => 'high', 'progress' => 30, 'sort_order' => 1]);
foreach ([['Revisar os POPs da enfermagem', 'done', 100, dia('-5 days')], ['Treinar as equipes na NR-32', 'in_progress', 50, dia('+20 days')],
          ['Auditoria interna de teste', 'pending', 0, (date('Y') + 1) . '-02-28']] as $i => [$t, $st, $p, $prazo]) {
    ins('plan_plan_items', ['plan_id' => $plano, 'parent_id' => $obj, 'kind' => 'action', 'title' => $t, 'description' => 'Ação fictícia',
        'where_text' => 'Hospital fictício', 'how_text' => 'Conforme o plano (fictício)', 'responsible_id' => $usr['teste.planejamento'],
        'responsible_name' => 'Teste Planejamento (perfil fictício)', 'start_date' => dia('-1 month'), 'due_date' => $prazo,
        'status' => $st, 'priority' => 'medium', 'progress' => $p, 'sort_order' => $i + 1]);
}
$quadro = ins('plan_boards', ['name' => 'Melhorias da TI (exemplo)', 'description' => 'Quadro kanban fictício', 'kind' => 'kanban',
    'is_private' => 0, 'labels' => 'urgente,melhoria,rotina', 'created_by' => $usr['teste.planejamento']]);
DB::execute("INSERT INTO plan_board_members (board_id, user_id, role) VALUES (?, ?, 'owner')", [$quadro, $usr['teste.planejamento']]);
$colunas = [];
foreach ([['A fazer', '#0d6efd', 0], ['Em andamento', '#fd7e14', 0], ['Concluído', '#198754', 1]] as $i => [$n, $cor, $done]) {
    $colunas[] = ins('plan_board_columns', ['board_id' => $quadro, 'name' => $n, 'color' => $cor, 'is_done' => $done, 'sort_order' => $i]);
}
foreach ([['Trocar o switch do 2º andar', 0, 'high'], ['Atualizar o antivírus', 1, 'medium'], ['Inventário de impressoras', 2, 'low']] as $i => [$t, $col, $pr]) {
    ins('plan_board_cards', ['board_id' => $quadro, 'column_id' => $colunas[$col], 'title' => $t, 'description' => 'Cartão fictício',
        'assignee_id' => $usr['teste.planejamento'], 'priority' => $pr, 'due_date' => dia('+' . (10 + $i * 7) . ' days'),
        'sort_order' => $i, 'created_by' => $usr['teste.planejamento'], 'completed_at' => $col === 2 ? date('Y-m-d H:i:s') : null]);
}
$fluxo = (string) DB::queryOne("SELECT data FROM plan_templates WHERE kind = 'diagram' ORDER BY id LIMIT 1")['data'];
$diag = ins('plan_diagrams', ['title' => 'Fluxo de abertura de chamado (exemplo)', 'description' => 'Diagrama fictício', 'kind' => 'flowchart',
    'data' => $fluxo, 'current_version' => 1, 'created_by' => $usr['teste.planejamento'], 'updated_by' => $usr['teste.planejamento']]);
ins('plan_diagram_versions', ['diagram_id' => $diag, 'version' => 1, 'title' => 'Fluxo de abertura de chamado (exemplo)', 'data' => $fluxo,
    'note' => 'Criação', 'created_by' => $usr['teste.planejamento']]);

// ---------------------------------------------------------------------------
// Busca Fonada da CCIH (pacientes e médicos fictícios)
// ---------------------------------------------------------------------------

$medicos = [];
foreach (['Dr. Médico Fictício A', 'Dra. Médica Exemplo B', 'Dr. Cirurgião Teste C'] as $i => $nome) {
    $medicos[] = $nome;
    ins('enf_medicos', ['nome' => $nome, 'ativo' => 1, 'ordem' => $i + 1]);
}
$procs = array_column(DB::query('SELECT nome, protese_padrao FROM enf_procedimentos WHERE ativo = 1 ORDER BY id LIMIT 6'), null, 'nome');
$nomesProc = array_keys($procs);
$cir = function (int $n, int $diasAtras, bool $protese, array $extra = []) use ($medicos, $nomesProc, &$usr): int {
    return ins('enf_cirurgias', array_merge([
        'data_cirurgia' => dia("-{$diasAtras} days"), 'medico' => $medicos[$n % count($medicos)],
        'paciente' => sprintf('Paciente Fictício %02d', $n), 'celular' => sprintf('(00) 90000-%04d', 500 + $n),
        'procedimento' => $nomesProc[$n % count($nomesProc)], 'protese' => $protese ? 1 : 0, 'prazo_dias' => prazo_vigilancia($protese),
        'created_by' => $usr['teste.enfermagem'],
    ], $extra));
};
function prazo_vigilancia(bool $protese): int
{
    return $protese ? 90 : 30;
}
$cir(1, 10, false);                                                     // ainda no prazo, sem contato
$c2 = $cir(2, 35, false, ['contato_data' => dia('-4 days'), 'contato_resultado' => 'atendeu', 'febre' => 0, 'vermelhidao' => 0,
    'dor' => 0, 'secrecao' => 'nao', 'ferida_abriu' => 0, 'antibiotico' => 0, 'retorno_medico' => 'rotina']);
$c3 = $cir(3, 33, false, ['contato_data' => dia('-2 days'), 'contato_resultado' => 'atendeu', 'febre' => 1, 'vermelhidao' => 1,
    'dor' => 1, 'secrecao' => 'clara', 'ferida_abriu' => 0, 'antibiotico' => 0, 'retorno_medico' => 'nao',
    'observacoes' => 'Relato fictício de sinais: deve aparecer como AVISAR CCIH.']);
$c4 = $cir(4, 65, true, ['contato_data' => dia('-34 days'), 'contato_resultado' => 'atendeu', 'febre' => 0, 'vermelhidao' => 0, 'dor' => 0,
    'secrecao' => 'nao', 'ferida_abriu' => 0, 'antibiotico' => 0, 'retorno_medico' => 'rotina',
    'contato60_data' => dia('-3 days'), 'contato60_resultado' => 'atendeu', 'contato60_sinais' => 1]);
$c5 = $cir(5, 45, false, ['contato_data' => dia('-14 days'), 'contato_resultado' => 'atendeu', 'febre' => 1, 'secrecao' => 'pus',
    'antibiotico' => 1, 'retorno_medico' => 'extra', 'classificacao' => 'isc_superficial', 'data_diagnostico' => dia('-12 days'),
    'notificado' => 'sim', 'responsavel_ccih' => 'Teste CCIH/SESMT (perfil fictício)']);
$c6 = $cir(6, 31, false);
ins('enf_tentativas', ['cirurgia_id' => $c6, 'fase' => 'd30', 'data' => dia('-1 day'), 'resultado' => 'nao_atendeu', 'sucesso' => 0,
    'observacao' => 'Tentativa fictícia', 'created_by' => $usr['teste.enfermagem']]);
ins('enf_tentativas', ['cirurgia_id' => $c2, 'fase' => 'd30', 'data' => dia('-4 days'), 'resultado' => 'atendeu', 'sucesso' => 1,
    'observacao' => null, 'created_by' => $usr['teste.enfermagem']]);
$cir(7, 95, true, ['contato_data' => dia('-64 days'), 'contato_resultado' => 'whatsapp', 'contato60_data' => dia('-34 days'),
    'contato60_resultado' => 'atendeu', 'contato60_sinais' => 0, 'contato90_data' => dia('-4 days'), 'contato90_resultado' => 'atendeu',
    'contato90_sinais' => 0, 'classificacao' => 'sem_infeccao', 'notificado' => 'na']);

// ---------------------------------------------------------------------------
// Meu espaço: agenda pessoal, notas, tarefas e solicitações
// ---------------------------------------------------------------------------

foreach (['teste.rh', 'teste.enfermagem', 'ana', 'carla'] as $l) {
    $amanha = dia('+1 day');
    ins('meu_eventos', ['user_id' => $usr[$l], 'titulo' => 'Compromisso de teste', 'descricao' => 'Evento fictício', 'local' => 'Sala de reuniões',
        'inicio' => $amanha . ' 09:00:00', 'fim' => $amanha . ' 10:00:00', 'dia_inteiro' => 0, 'cor' => '#0d6efd', 'lembrete_min' => 15]);
    ins('meu_eventos', ['user_id' => $usr[$l], 'titulo' => 'Fechamento do mês (exemplo)', 'descricao' => 'Último dia do mês',
        'inicio' => date('Y-m-t') . ' 00:00:00', 'fim' => date('Y-m-t') . ' 23:59:00', 'dia_inteiro' => 1, 'cor' => '#dc3545']);
    ins('meu_notas', ['user_id' => $usr[$l], 'titulo' => 'Nota de teste', 'conteudo' => '<p>Anotação fictícia.</p>', 'cor' => '#fff8c5', 'fixada' => 1]);
    ins('meu_tarefas', ['user_id' => $usr[$l], 'titulo' => 'Tarefa de teste', 'detalhe' => 'Tarefa fictícia', 'prazo' => dia('+3 days'),
        'prioridade' => 'normal', 'situacao' => 'aberta', 'ordem' => 1]);
}
ins('meu_solicitacoes', ['remetente_id' => $usr['teste.rh'], 'destinatario_id' => $usr['teste.qualidade'], 'titulo' => 'Revisar o POP de higienização (exemplo)',
    'mensagem' => 'Pedido fictício entre perfis de teste.', 'prioridade' => 'normal', 'prazo' => dia('+5 days'), 'situacao' => 'pendente']);

// ---------------------------------------------------------------------------
// Fim
// ---------------------------------------------------------------------------

DB::execute('UPDATE settings SET setting_value = ? WHERE setting_key = ?', [json_encode([
    'banco' => $banco, 'script' => 'scripts/ambiente-testes.php', 'criado_em' => date('Y-m-d H:i:s'), 'situacao' => 'pronto',
], JSON_UNESCAPED_SLASHES), AMB_MARCA_SEMEADO]);

$contas = [
    ['admin', 'Administrador global', 'senha de teste'],
    ['teste.rh', 'RH', 'senha de teste'],
    ['teste.ccih', 'CCIH/SESMT (Busca Fonada e vacinas)', 'senha de teste'],
    ['teste.manutencao', 'Manutenção', 'senha de teste'],
    ['teste.qualidade', 'Qualidade/Documentos (e layouts)', 'senha de teste'],
    ['teste.intranet.editor', 'Intranet — editor', 'senha de teste'],
    ['teste.intranet.leitor', 'Intranet — leitor', 'senha de teste'],
    ['teste.planejamento', 'Planejamento', 'senha de teste'],
    ['teste.enfermagem', 'Enfermagem (Busca Fonada e escalas)', 'senha de teste'],
    ['teste.semacesso', 'Sem acesso a módulo nenhum', 'senha de teste'],
    ['aluno.moodle', 'Conta do Moodle (só com Moodle de testes)', 'sem senha do portal'],
];
foreach (['ana', 'carla', 'gabriela', 'hugo', 'bruno', 'iris'] as $f) {
    $x = $func[$f];
    $contas[] = [amb_cpf_formatado($x['cpf']), 'Funcionário fictício (' . explode(' ', $x['nome'])[0] . ')', match ($x['conta']) {
        'ativa'      => 'senha de teste (conta já ativa)',
        'desativada' => 'conta desativada (funcionário desligado)',
        default      => 'nascimento ' . date('dmY', strtotime($x['nasc'])) . ' (troca obrigatória)',
    }];
}

$n = (int) DB::queryOne('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()')['n'];
echo "Ambiente de testes pronto no banco {$banco} ({$n} tabelas). Dados fictícios; e-mail desligado.\n";
echo 'Senha de teste: ' . AMB_SENHA_TESTE . "  (só vale neste ambiente — nunca na produção)\n\n";
$col = fn (string $t, int $w) => $t . str_repeat(' ', max(1, $w - mb_strlen($t)));
echo '  ' . $col('login', 24) . $col('perfil', 45) . "senha\n";
foreach ($contas as [$l, $p, $s]) {
    echo '  ' . $col($l, 24) . $col($p, 45) . $s . "\n";
}
echo "\nPara zerar: php scripts/ambiente-testes.php {$banco} --recriar\n";
