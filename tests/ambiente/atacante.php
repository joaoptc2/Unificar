<?php
/**
 * O ATACANTE do anonimizador (tests/ambiente/testar.php, seção "atacante").
 *
 * Três peças, separadas de propósito:
 *
 *   atq_gerar()  — grava num banco já semeado cerca de três anos de operação
 *                  FICTÍCIA do RH, em ordem cronológica (os ids saem na ordem
 *                  em que o RH teria cadastrado), com os efeitos colaterais
 *                  que os controllers gravam: a conta que nasce no dia da
 *                  admissão (users, user_module_access, grupo), vacinas no
 *                  SESMT em dia útil e a campanha da gripe com o "dia D",
 *                  férias que começam na segunda e viram compromisso na
 *                  agenda (#6610f2), atestados (status, afastamento e retorno
 *                  na ficha, registro "afastamento", retorno na agenda
 *                  #fd7e14), turmas de treinamento na agenda SEM funcionário e
 *                  o registro do treinamento de cada participante, reuniões do
 *                  RH na agenda, escala 12x36 (dias ímpares / pares) lançada
 *                  mês a mês, dependentes, vencimentos com o histórico de
 *                  renovação e o conselho (COREN) de quem é da Enfermagem.
 *                  Só dados fictícios: CPF 000.000.0XX-XX com dígitos válidos,
 *                  nomes "Pessoa Histórico NN".
 *
 *   atq_atacar() — lê SÓ a cópia anonimizada e usa só o que é público: o
 *                  código (o deslocamento antigo de 30 a 400 dias, o que cada
 *                  controller grava, as cores da agenda, a fórmula antiga do
 *                  nascimento fictício) e o calendário. Tenta TODOS os
 *                  caminhos já demonstrados pelas verificações independentes:
 *                    T  turma na agenda sem funcionário x treinamento da pessoa
 *                    A  ordem dos ids da agenda (linha sem funcionário = data verdadeira)
 *                    C  calendário: dia útil (admissão, ASO, vacina, treinamento) e férias na segunda
 *                    V  escala dia sim, dia não: a paridade do dia do mês; o lote do mês começa no dia 1/2
 *                    D  a conta nasce no dia da admissão (users, user_module_access, grupo, setores de documentos)
 *                    R  colunas de registro (created_at/updated_at) com a data verdadeira ao lado da deslocada
 *                    N  nascimento fictício tirado do id (e deslocado depois)
 *                    P  nascimento fictício do dependente tirado do id
 *                    H  tabela ligada (validade nova da renovação − validade do vencimento)
 *                  e, além das datas, a COMPARAÇÃO POR ID (quem conhece o id
 *                  de alguém na produção abre o mesmo id na cópia): as vacinas,
 *                  o afastamento e os atestados reconstruídos pelo rastro; e o
 *                  PAPEL (escala 12x36 e número de conselho sem sigla).
 *
 *   atq_placar() — só ele olha o banco ORIGINAL, para contar, pelo id, quantas
 *                  datas originais e quantos fatos de saúde saíram certos.
 *
 * O teste exige ZERO em tudo. Rodado com o anonimizador anterior (que
 * deslocava as datas de cada pessoa e mantinha os ids), o mesmo placar
 * recupera a admissão exata de dezenas de funcionários.
 */

declare(strict_types=1);

const ATQ_DMIN = 30;
const ATQ_DMAX = 400;
const ATQ_INI = '2024-01-02';
const ATQ_FIM = '2026-11-27';

function atq_dia(string $d, int $n = 0): string
{
    return (new DateTimeImmutable($d . ' 12:00:00', new DateTimeZone('UTC')))->modify(sprintf('%+d days', $n))->format('Y-m-d');
}
function atq_dif(string $a, string $b): int
{
    return (int) (new DateTimeImmutable($b . ' 12:00:00', new DateTimeZone('UTC')))->diff(new DateTimeImmutable($a . ' 12:00:00', new DateTimeZone('UTC')))->format('%r%a');
}
function atq_util(string $d, int $dir = 1): string
{
    while ((int) date('N', strtotime($d . ' 12:00:00 UTC')) >= 6) {
        $d = atq_dia($d, $dir);
    }
    return $d;
}
function atq_segunda(string $d): string
{
    while ((int) date('N', strtotime($d . ' 12:00:00 UTC')) !== 1) {
        $d = atq_dia($d, 1);
    }
    return $d;
}
function atq_aleat(string $a, string $b): string
{
    return atq_dia($a, mt_rand(0, max(0, atq_dif($b, $a))));
}
function atq_meses(string $d, int $m): string
{
    // A regra do sistema (Core\DateUtil): soma meses e, no estouro, para no último dia do mês.
    $x = new DateTimeImmutable($d . ' 12:00:00', new DateTimeZone('UTC'));
    $alvo = $x->modify('first day of this month')->modify(sprintf('%+d months', $m));
    $dia = min((int) $x->format('d'), (int) $alvo->format('t'));
    return $alvo->format('Y-m-') . sprintf('%02d', $dia);
}

/**
 * Grava o histórico fictício (ver o cabeçalho). Determinístico (mt_srand).
 * @return array<string,int> contagens por tipo de ação
 */
function atq_gerar(PDO $db, string $banco, int $semente = 424242): array
{
    mt_srand($semente);
    $q = fn (string $sql) => $db->query(str_replace('{B}', "`{$banco}`", $sql));
    $enf = (int) $q("SELECT id FROM {B}.rh_departments WHERE name = 'Enfermagem'")->fetchColumn();
    $outros = array_map('intval', $q("SELECT id FROM {B}.rh_departments WHERE name <> 'Enfermagem' ORDER BY id")->fetchAll(PDO::FETCH_COLUMN));
    $cargos = array_map('intval', $q('SELECT id FROM {B}.rh_job_positions ORDER BY id')->fetchAll(PDO::FETCH_COLUMN));
    $grupo = (int) $q('SELECT MIN(id) FROM {B}.user_groups')->fetchColumn();
    $setorDoc = (int) $q('SELECT MIN(id) FROM {B}.doc_sectors')->fetchColumn();
    $cat = array_map('intval', $q('SELECT id FROM {B}.rh_training_catalog ORDER BY id')->fetchAll(PDO::FETCH_COLUMN));
    $vac = $q("SELECT `key`, id FROM {B}.rh_vaccines")->fetchAll(PDO::FETCH_KEY_PAIR);
    $hash = password_hash('Historico@2026', PASSWORD_BCRYPT, ['cost' => 4]);

    $acoes = [];
    $seq = 0;
    $add = function (string $quando, string $tipo, array $x) use (&$acoes, &$seq): void {
        $acoes[] = [$quando, $seq++, $tipo, $x];
    };

    // Funcionários: 15 da implantação (cadastrados no 1º dia) e 25 admitidos no período (cadastrados no dia da admissão).
    $func = [];
    for ($n = 1; $n <= 40; $n++) {
        $impl = $n <= 15;
        $adm = $impl ? atq_util(atq_aleat('2012-01-05', '2023-11-30')) : atq_util(atq_aleat(atq_dia(ATQ_INI, 10), atq_dia(ATQ_FIM, -90)));
        $func[$n] = ['adm' => $adm, 'criado' => $impl ? ATQ_INI : $adm, 'enf' => $n % 2 === 0,
                     'aso' => $impl ? atq_util(atq_aleat('2023-03-01', '2023-12-15')) : atq_util(atq_dia($adm, -mt_rand(1, 6)), -1)];
    }
    uasort($func, fn ($a, $b) => [$a['criado'], $a['adm']] <=> [$b['criado'], $b['adm']]);
    foreach ($func as $n => $f) {
        $add($f['criado'], 'func', ['n' => $n]);
    }
    $ativo = fn (int $n, string $d) => $func[$n]['criado'] <= $d;
    // Vacinas: hepatite B (3 doses) para os novos, em dia útil; gripe no "dia D" da campanha (60%) ou nas 2 semanas seguintes.
    foreach ($func as $n => $f) {
        if ($n > 15) {
            $d1 = atq_util(atq_dia($f['adm'], mt_rand(1, 8)));
            foreach ([[$d1, 1], [atq_util(atq_dia($d1, 30)), 2], [atq_util(atq_dia($d1, 180)), 3]] as [$d, $k]) {
                if ($d <= ATQ_FIM) {
                    $add($d, 'vac', ['n' => $n, 'v' => (int) $vac['hepatite_b'], 'dose' => $k, 'd' => $d, 'meses' => null]);
                }
            }
        }
    }
    foreach (['2024-04-15', '2025-04-14', '2026-04-13'] as $diaD) {
        foreach (array_keys($func) as $n) {
            if ($ativo($n, $diaD)) {
                $d = mt_rand(1, 100) <= 60 ? $diaD : atq_util(atq_dia($diaD, mt_rand(1, 14)));
                $add($d, 'vac', ['n' => $n, 'v' => (int) $vac['influenza'], 'dose' => 1, 'd' => $d, 'meses' => 12]);
            }
        }
    }
    // Férias: começam na segunda, 30 dias, cadastradas 20 a 45 dias antes; viram compromisso na agenda.
    foreach ($func as $n => $f) {
        $base = max($f['adm'], ATQ_INI);
        for ($k = 1; $k <= 3; $k++) {
            $ini = atq_segunda(atq_aleat(atq_dia($base, 365 * $k - 300), atq_dia($base, 365 * $k)));
            $cad = atq_util(atq_dia($ini, -mt_rand(20, 45)), -1);
            if ($ini > atq_dia(ATQ_FIM, 40) || $ini < atq_dia($f['adm'], 365) || $cad < $f['criado']) {
                continue;
            }
            $add($cad, 'ferias', ['n' => $n, 'ini' => $ini]);
        }
    }
    // Atestados: lançados no dia útil seguinte ao início.
    for ($i = 0; $i < 25; $i++) {
        $n = mt_rand(1, 40);
        $ini = atq_aleat(max($func[$n]['criado'], ATQ_INI), atq_dia(ATQ_FIM, -10));
        $add(atq_util(atq_dia($ini, 1)), 'atestado', ['n' => $n, 'ini' => $ini, 'dias' => mt_rand(1, 15)]);
    }
    // Turmas de treinamento: compromisso SEM funcionário na agenda, 10 a 20 dias antes; no dia, o registro de cada participante.
    for ($i = 0; $i < 12; $i++) {
        $d = atq_util(atq_aleat(atq_dia(ATQ_INI, 30), atq_dia(ATQ_FIM, -5)));
        $c = $cat[$i % max(1, count($cat))] ?? null;
        $add(atq_util(atq_dia($d, -mt_rand(10, 20)), -1), 'agenda', ['titulo' => "Turma {$i}", 'd' => $d, 'tipo' => 'treinamento', 'cor' => '#198754']);
        $part = array_values(array_filter(array_keys($func), fn ($n) => $ativo($n, $d)));
        shuffle($part);
        foreach (array_slice($part, 0, mt_rand(5, 9)) as $n) {
            $add($d, 'trein', ['n' => $n, 'c' => $c, 'titulo' => "Turma {$i}", 'd' => $d]);
        }
    }
    // Reuniões do RH (sem funcionário), a cada 2 a 4 semanas, cadastradas 3 a 10 dias antes.
    for ($d = atq_util(atq_dia(ATQ_INI, 7)); $d < ATQ_FIM; $d = atq_util(atq_dia($d, mt_rand(14, 28)))) {
        $add(atq_util(atq_dia($d, -mt_rand(3, 10)), -1), 'agenda', ['titulo' => 'Reunião do RH', 'd' => $d, 'tipo' => 'reuniao', 'cor' => '#0d6efd']);
    }
    // Escala 12x36 (dias ímpares / pares) de 4 pessoas da Enfermagem, lançada mês a mês, 4 meses.
    $escala = array_slice(array_values(array_filter(array_keys($func), fn ($n) => $func[$n]['enf'] && $n <= 15)), 0, 4);
    foreach (['2025-07', '2025-08', '2025-09', '2025-10'] as $mes) {
        $ult = (int) date('t', strtotime("{$mes}-01 12:00:00 UTC"));
        foreach ($escala as $j => $n) {
            for ($dd = ($j % 2 ? 2 : 1); $dd <= $ult; $dd += 2) {
                $add(atq_util(atq_dia("{$mes}-01", -7), -1), 'plantao', ['n' => $n, 'd' => sprintf('%s-%02d', $mes, $dd)]);
            }
        }
    }
    // Dependentes (cadastrados com o funcionário) e o vencimento do ASO com renovações anuais.
    foreach ($func as $n => $f) {
        if ($n % 4 === 0) {
            $add($f['criado'], 'dep', ['n' => $n, 'nasc' => atq_aleat('2006-01-01', '2022-12-31')]);
        }
        $add($f['criado'], 'venc', ['n' => $n, 'emissao' => $f['aso'], 'validade' => atq_meses($f['aso'], 12)]);
    }

    usort($acoes, fn ($a, $b) => [$a[0], $a[1]] <=> [$b[0], $b[1]]);
    $hora = fn (string $d) => $d . sprintf(' %02d:%02d:%02d', mt_rand(7, 17), mt_rand(0, 59), mt_rand(0, 59));
    $empId = [];
    $userId = [];
    $vencId = [];
    $cont = [];
    $ins = function (string $tabela, array $linha) use ($db, $banco): int {
        $db->prepare("INSERT INTO `{$banco}`.`{$tabela}` (`" . implode('`, `', array_keys($linha)) . '`) VALUES ('
            . implode(', ', array_fill(0, count($linha), '?')) . ')')->execute(array_values($linha));
        return (int) $db->lastInsertId();
    };
    $db->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($acoes as [$quando, , $tipo, $x]) {
        $cont[$tipo] = ($cont[$tipo] ?? 0) + 1;
        $ts = $hora($quando);
        $n = $x['n'] ?? null;
        switch ($tipo) {
            case 'func':
                $f = $func[$n];
                $dep = $f['enf'] ? $enf : $outros[$n % count($outros)];
                $empId[$n] = $ins('rh_employees', ['full_name' => sprintf('Pessoa Histórico %02d', $n), 'cpf' => amb_cpf(19 + $n),
                    'birth_date' => atq_aleat('1970-01-01', '2000-12-31'), 'gender' => $n % 3 ? 'F' : 'M', 'admission_date' => $f['adm'],
                    'department_id' => $dep, 'job_position_id' => $cargos[$n % max(1, count($cargos))] ?? null,
                    'regional_council' => $f['enf'] ? 'COREN' : null, 'council_number' => $f['enf'] ? sprintf('%06d', 100000 + $n) : null,
                    'council_expiry' => $f['enf'] ? atq_meses($f['adm'], 24) : null,
                    'aso_admissional_date' => $f['aso'], 'aso_next_date' => atq_meses($f['aso'], 12), 'created_at' => $ts, 'updated_at' => $ts]);
                // A conta nasce no mesmo dia (o RH cria o acesso padrão ao cadastrar).
                $userId[$n] = $ins('users', ['name' => sprintf('Pessoa Histórico %02d', $n), 'username' => amb_cpf(19 + $n),
                    'email' => sprintf('historico%02d@teste.invalid', $n), 'password_hash' => $hash, 'auth_source' => 'local',
                    'is_admin' => 0, 'active' => 1, 'created_at' => $ts, 'updated_at' => $ts]);
                $ins('rh_user_profile', ['user_id' => $userId[$n], 'employee_id' => $empId[$n], 'department_id' => $dep]);
                $ins('user_module_access', ['user_id' => $userId[$n], 'module_slug' => 'rh', 'role' => 'none', 'granted_at' => $ts]);
                if ($grupo > 0) {
                    $ins('user_group_members', ['group_id' => $grupo, 'user_id' => $userId[$n], 'added_at' => $ts]);
                }
                if ($setorDoc > 0) {
                    $ins('doc_user_sectors', ['user_id' => $userId[$n], 'sector_id' => $setorDoc, 'created_at' => $ts]);
                }
                break;
            case 'vac':
                $ins('rh_employee_vaccines', ['employee_id' => $empId[$n], 'vaccine_id' => $x['v'], 'kind' => 'dose', 'dose_number' => $x['dose'],
                    'applied_at' => $x['d'], 'valid_until' => $x['meses'] ? atq_meses($x['d'], $x['meses']) : null, 'verified' => 1,
                    'created_at' => $ts, 'updated_at' => $ts]);
                break;
            case 'ferias':
                $ins('rh_vacations', ['employee_id' => $empId[$n], 'period_start' => atq_dia($x['ini'], -365), 'period_end' => atq_dia($x['ini'], -1),
                    'start_date' => $x['ini'], 'end_date' => atq_dia($x['ini'], 29), 'days' => 30, 'status' => 'aprovada', 'created_at' => $ts, 'updated_at' => $ts]);
                $ins('rh_schedules', ['employee_id' => $empId[$n], 'title' => 'Férias', 'event_date' => $x['ini'], 'event_type' => 'compromisso',
                    'color' => '#6610f2', 'created_at' => $ts, 'updated_at' => $ts]);
                break;
            case 'atestado':
                $ret = atq_dia($x['ini'], $x['dias']);
                $ins('rh_medical_certificates', ['employee_id' => $empId[$n], 'issue_date' => $x['ini'], 'days' => $x['dias'], 'created_at' => $ts]);
                $db->prepare("UPDATE `{$banco}`.rh_employees SET status = 'afastado', leave_date = ?, return_date = ?, updated_at = ? WHERE id = ?")
                    ->execute([$x['ini'], $ret, $ts, $empId[$n]]);
                $ins('rh_employee_records', ['employee_id' => $empId[$n], 'record_type' => 'afastamento', 'description' => 'Atestado médico',
                    'record_date' => $x['ini'], 'created_at' => $ts]);
                $ins('rh_schedules', ['employee_id' => $empId[$n], 'title' => 'Retorno de afastamento', 'event_date' => $ret, 'event_type' => 'compromisso',
                    'color' => '#fd7e14', 'created_at' => $ts, 'updated_at' => $ts]);
                break;
            case 'agenda':
                $ins('rh_schedules', ['employee_id' => null, 'title' => $x['titulo'], 'event_date' => $x['d'], 'event_type' => $x['tipo'],
                    'color' => $x['cor'], 'created_at' => $ts, 'updated_at' => $ts]);
                break;
            case 'trein':
                $ins('rh_training_records', ['employee_id' => $empId[$n], 'catalog_id' => $x['c'], 'title' => $x['titulo'], 'completed_at' => $x['d'],
                    'expires_at' => atq_meses($x['d'], 12), 'created_at' => $ts]);
                break;
            case 'plantao':
                $ins('rh_shifts', ['employee_id' => $empId[$n], 'department_id' => $enf, 'shift_date' => $x['d'], 'start_time' => '07:00:00',
                    'end_time' => '19:00:00', 'created_at' => $ts, 'updated_at' => $ts]);
                break;
            case 'dep':
                $ins('rh_employee_dependents', ['employee_id' => $empId[$n], 'full_name' => sprintf('Dependente Histórico %02d', $n),
                    'birth_date' => $x['nasc'], 'relationship' => 'filho', 'created_at' => $ts]);
                break;
            case 'venc':
                $vencId[$n] = $ins('rh_expirations', ['employee_id' => $empId[$n], 'title' => 'ASO periódico', 'expiry_date' => $x['validade'],
                    'issue_date' => $x['emissao'], 'created_at' => $ts, 'updated_at' => $ts]);
                $ins('rh_expiration_history', ['expiration_id' => $vencId[$n], 'old_expiry_date' => atq_meses($x['validade'], -12),
                    'new_expiry_date' => $x['validade'], 'created_at' => $ts]);
                break;
        }
    }
    $db->exec('SET FOREIGN_KEY_CHECKS = 1');
    ksort($cont);
    return $cont;
}

/**
 * O atacante: SÓ a cópia. Para cada funcionário (pelo id da cópia), o conjunto
 * de deslocamentos possíveis que sobra de cada caminho; quando sobra um só, o
 * palpite da admissão original. Também os fatos que a comparação por id e o
 * papel entregariam.
 * @return array{palpites: array<int,array{admissao:?string,caminhos:array<string,int>,unico:?int}>, saude: array<int,array>, papel: array<int,string>}
 */
function atq_atacar(PDO $db, string $copia): array
{
    $q = fn (string $sql) => $db->query(str_replace('{C}', "`{$copia}`", $sql));
    $todos = range(ATQ_DMIN, ATQ_DMAX);
    $emp = $q('SELECT id, admission_date, birth_date, aso_admissional_date, regional_council, council_number FROM {C}.rh_employees ORDER BY id')->fetchAll();
    $ids = array_map(fn ($r) => (int) $r['id'], $emp);
    $adm = array_combine($ids, array_column($emp, 'admission_date'));
    $existe = fn (string $t) => (int) $db->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = " . $db->quote($copia) . " AND table_name = " . $db->quote($t))->fetchColumn() > 0;
    $linhas = fn (string $t, string $sql) => $existe($t) ? $q($sql)->fetchAll() : [];
    $cand = array_fill_keys($ids, []);   // id => caminho => lista de deslocamentos
    $restringe = function (int $e, string $caminho, array $ds) use (&$cand): void {
        $cand[$e][$caminho] = isset($cand[$e][$caminho]) ? array_values(array_intersect($cand[$e][$caminho], $ds)) : array_values($ds);
    };
    $util = fn (string $d) => (int) date('N', strtotime($d . ' 12:00:00 UTC')) < 6;

    // T: turma na agenda sem funcionário (data verdadeira) x treinamento da pessoa (deslocado).
    $turmas = array_flip(array_column($linhas('rh_schedules', "SELECT DISTINCT event_date FROM {C}.rh_schedules WHERE employee_id IS NULL AND event_type = 'treinamento'"), 'event_date'));
    $trein = [];
    foreach ($linhas('rh_training_records', 'SELECT employee_id, completed_at FROM {C}.rh_training_records') as $r) {
        $trein[(int) $r['employee_id']][] = $r['completed_at'];
    }
    if ($turmas) {
        foreach ($trein as $e => $ds) {
            if (isset($cand[$e])) {
                $restringe($e, 'T', array_filter($todos, function ($d) use ($ds, $turmas) {
                    foreach ($ds as $x) {
                        if (!isset($turmas[atq_dia($x, $d)])) {
                            return false;
                        }
                    }
                    return true;
                }));
            }
        }
    }
    // C: calendário — admissão, ASO, vacina e treinamento em dia útil; férias começam na segunda.
    $diaUtil = [];
    $segunda = [];
    foreach ($emp as $r) {
        foreach (['admission_date', 'aso_admissional_date'] as $c) {
            if ($r[$c]) {
                $diaUtil[(int) $r['id']][] = $r[$c];
            }
        }
    }
    foreach ($linhas('rh_employee_vaccines', 'SELECT employee_id, applied_at FROM {C}.rh_employee_vaccines WHERE applied_at IS NOT NULL') as $r) {
        $diaUtil[(int) $r['employee_id']][] = $r['applied_at'];
    }
    foreach ($trein as $e => $ds) {
        array_push($diaUtil[$e], ...$ds);
    }
    foreach ($linhas('rh_vacations', 'SELECT employee_id, start_date FROM {C}.rh_vacations WHERE start_date IS NOT NULL') as $r) {
        $segunda[(int) $r['employee_id']][] = $r['start_date'];
    }
    foreach ($ids as $e) {
        if (!isset($segunda[$e]) && count($diaUtil[$e] ?? []) < 3) {
            continue;   // sem material: o calendário não diz nada
        }
        $restringe($e, 'C', array_filter($todos, function ($d) use ($e, $diaUtil, $segunda, $util) {
            foreach ($diaUtil[$e] ?? [] as $x) {
                if (!$util(atq_dia($x, $d))) {
                    return false;
                }
            }
            foreach ($segunda[$e] ?? [] as $x) {
                if ((int) date('N', strtotime(atq_dia($x, $d) . ' 12:00:00 UTC')) !== 1) {
                    return false;
                }
            }
            return true;
        }));
    }
    // A: ordem dos ids da agenda — as linhas sem funcionário (data verdadeira) datam quando cada id foi gravado.
    $ag = $linhas('rh_schedules', 'SELECT id, employee_id, event_date, color FROM {C}.rh_schedules ORDER BY id');
    $ant = [];
    $prox = [];
    $ult = null;
    foreach ($ag as $i => $l) {
        if ($l['employee_id'] === null) {
            $ult = $l['event_date'];
        }
        $ant[$i] = $ult;
    }
    $ult = null;
    for ($i = count($ag) - 1; $i >= 0; $i--) {
        if ($ag[$i]['employee_id'] === null) {
            $ult = $ag[$i]['event_date'];
        }
        $prox[$i] = $ult;
    }
    foreach ($ag as $i => $l) {
        $e = (int) $l['employee_id'];
        $janela = ['#fd7e14' => [-15, 25], '#6610f2' => [0, 90]][$l['color']] ?? null;
        if ($l['employee_id'] === null || $janela === null || $ant[$i] === null || $prox[$i] === null || !isset($cand[$e])) {
            continue;
        }
        $lo = atq_dif(atq_dia(atq_dia($ant[$i], -30), $janela[0]), $l['event_date']);
        $hi = atq_dif(atq_dia($prox[$i], $janela[1]), $l['event_date']);
        $restringe($e, 'A', array_filter($todos, fn ($d) => $d >= $lo && $d <= $hi));
    }
    // V: escala dia sim, dia não — a paridade do dia do mês é a mesma em todos os plantões verdadeiros.
    $plant = [];
    foreach ($linhas('rh_shifts', 'SELECT employee_id, shift_date FROM {C}.rh_shifts') as $r) {
        $plant[(int) $r['employee_id']][] = $r['shift_date'];
    }
    foreach ($plant as $e => $ds) {
        if (count($ds) >= 10 && isset($cand[$e])) {
            $restringe($e, 'V', array_filter($todos, function ($d) use ($ds) {
                $par = null;
                foreach ($ds as $x) {
                    $p = ((int) substr(atq_dia($x, $d), 8, 2)) % 2;
                    if ($par === null) {
                        $par = $p;
                    } elseif ($p !== $par) {
                        return false;
                    }
                }
                return true;
            }));
        }
    }
    // D: a conta nasce no dia da admissão — as datas de concessão (verdadeiras) formam o conjunto das admissões.
    $conc = [];
    foreach ([['user_module_access', 'granted_at'], ['user_group_members', 'added_at'], ['doc_user_sectors', 'created_at'], ['users', 'created_at']] as [$t, $c]) {
        foreach ($linhas($t, "SELECT DISTINCT DATE(`{$c}`) d FROM {C}.`{$t}`") as $r) {
            $conc[$r['d']] = true;
        }
    }
    if (count($conc) > 1) {   // um valor só (cadastro em lote ou dia da anonimização) não diz nada
        foreach ($ids as $e) {
            $restringe($e, 'D', array_filter($todos, fn ($d) => isset($conc[atq_dia($adm[$e], $d)])));
        }
    }
    // R: colunas de registro com a data verdadeira ao lado da deslocada (vacina gravada no dia em que foi aplicada).
    foreach ([['rh_employee_vaccines', 'applied_at'], ['rh_training_records', 'completed_at'], ['rh_vacations', 'start_date']] as [$t, $c]) {
        foreach ($linhas($t, "SELECT employee_id e, DATEDIFF(created_at, `{$c}`) d FROM {C}.`{$t}` WHERE `{$c}` IS NOT NULL") as $r) {
            $dd = (int) $r['d'];
            if ($dd >= ATQ_DMIN && $dd <= ATQ_DMAX && isset($cand[(int) $r['e']]) && $t === 'rh_employee_vaccines') {
                $restringe((int) $r['e'], 'R', [$dd]);
            }
        }
    }
    // N: nascimento fictício tirado do id (fórmula antiga, publicada no script) e deslocado depois.
    foreach ($emp as $r) {
        $f = atq_dia('1970-01-01', ((int) $r['id'] * 97) % 11680);
        $dd = atq_dif($f, $r['birth_date']);
        if ($dd >= ATQ_DMIN && $dd <= ATQ_DMAX) {
            $restringe((int) $r['id'], 'N', [$dd]);
        }
    }
    // P: nascimento fictício do dependente tirado do id (fórmula antiga), deslocado com o funcionário.
    foreach ($linhas('rh_employee_dependents', 'SELECT id, employee_id, birth_date FROM {C}.rh_employee_dependents WHERE birth_date IS NOT NULL') as $r) {
        $dd = atq_dif(atq_dia('2005-01-01', ((int) $r['id'] * 53) % 5840), $r['birth_date']);
        if ($dd >= ATQ_DMIN && $dd <= ATQ_DMAX && isset($cand[(int) $r['employee_id']])) {
            $restringe((int) $r['employee_id'], 'P', [$dd]);
        }
    }
    // H: tabela ligada — validade nova da renovação (parada) − validade do vencimento (deslocada).
    foreach ($linhas('rh_expiration_history', 'SELECT v.employee_id e, DATEDIFF(h.new_expiry_date, v.expiry_date) d FROM {C}.rh_expiration_history h JOIN {C}.rh_expirations v ON v.id = h.expiration_id') as $r) {
        $dd = (int) $r['d'];
        if ($dd >= ATQ_DMIN && $dd <= ATQ_DMAX && isset($cand[(int) $r['e']])) {
            $restringe((int) $r['e'], 'H', [$dd]);
        }
    }

    $palpites = [];
    foreach ($ids as $e) {
        $sobra = $todos;
        foreach ($cand[$e] as $ds) {
            $sobra = array_values(array_intersect($sobra, $ds));
        }
        $unico = $cand[$e] !== [] && count($sobra) === 1 ? $sobra[0] : null;
        $palpites[$e] = ['admissao' => $unico !== null ? atq_dia($adm[$e], $unico) : null, 'unico' => $unico,
                         'caminhos' => array_map('count', $cand[$e])];
    }

    // Comparação por id: o que a cópia mostra no mesmo id.
    $saude = [];
    foreach ($linhas('rh_employee_vaccines', 'SELECT employee_id, vaccine_id, dose_number FROM {C}.rh_employee_vaccines ORDER BY employee_id, vaccine_id, dose_number') as $r) {
        $saude[(int) $r['employee_id']]['vacinas'][] = $r['vaccine_id'] . ':' . $r['dose_number'];
    }
    foreach ($q("SELECT id, status, DATEDIFF(return_date, leave_date) dur FROM {C}.rh_employees WHERE leave_date IS NOT NULL OR status = 'afastado'")->fetchAll() as $r) {
        $saude[(int) $r['id']]['afastamento'] = $r['status'] . ':' . $r['dur'];
    }
    // Atestados reconstruídos pelo rastro: registro "afastamento" (emissão) + retorno na agenda (#fd7e14) = nº de dias.
    $ret = [];
    foreach ($linhas('rh_schedules', "SELECT employee_id, event_date FROM {C}.rh_schedules WHERE color = '#fd7e14' AND employee_id IS NOT NULL") as $r) {
        $ret[(int) $r['employee_id']][] = $r['event_date'];
    }
    foreach ($linhas('rh_employee_records', "SELECT employee_id, record_date FROM {C}.rh_employee_records WHERE record_type = 'afastamento' ORDER BY employee_id, record_date, id") as $r) {
        $e = (int) $r['employee_id'];
        $dias = null;
        foreach ($ret[$e] ?? [] as $rd) {
            $x = atq_dif($rd, $r['record_date']);
            if ($x >= 1 && $x <= 60 && ($dias === null || $x < $dias)) {
                $dias = $x;
            }
        }
        if ($dias !== null) {
            $saude[$e]['atestados'][] = $dias;
        }
    }
    // Papel: escala 12x36 (07h-19h) é da Enfermagem; número de conselho numa ficha sem sigla diz quem tem conselho.
    $papel = [];
    foreach ($linhas('rh_shifts', "SELECT DISTINCT employee_id FROM {C}.rh_shifts WHERE start_time = '07:00:00' AND end_time = '19:00:00'") as $r) {
        $papel[(int) $r['employee_id']] = 'enfermagem (escala 12x36)';
    }
    foreach ($emp as $r) {
        if (trim((string) $r['council_number']) !== '' && in_array(strtoupper(trim((string) $r['regional_council'])), ['', 'N/A'], true)) {
            $papel[(int) $r['id']] = 'tem conselho (número sem sigla)';
        }
    }
    return ['palpites' => $palpites, 'saude' => $saude, 'papel' => $papel];
}

/**
 * O placar, pelo id (o atacante que conhece o id da produção): quantas
 * admissões originais saíram exatas, quantas fichas mostram no mesmo id as
 * vacinas, o afastamento ou os atestados da pessoa de verdade, e quantos
 * papéis saíram certos.
 * @return array<string,int>
 */
function atq_placar(PDO $db, string $orig, array $ataque, array $nomeDoHistorico): array
{
    $o = $db->query("SELECT id, admission_date, status, department_id, regional_council, DATEDIFF(return_date, leave_date) dur, full_name FROM `{$orig}`.rh_employees")->fetchAll(PDO::FETCH_UNIQUE);
    $enf = (int) $db->query("SELECT id FROM `{$orig}`.rh_departments WHERE name = 'Enfermagem'")->fetchColumn();
    $vac = [];
    foreach ($db->query("SELECT employee_id, vaccine_id, dose_number FROM `{$orig}`.rh_employee_vaccines ORDER BY employee_id, vaccine_id, dose_number") as $r) {
        $vac[(int) $r['employee_id']][] = $r['vaccine_id'] . ':' . $r['dose_number'];
    }
    $at = [];
    foreach ($db->query("SELECT employee_id, days FROM `{$orig}`.rh_medical_certificates ORDER BY employee_id, issue_date, id") as $r) {
        $at[(int) $r['employee_id']][] = (int) $r['days'];
    }
    $p = ['funcionarios_do_historico' => 0, 'palpites' => 0, 'admissoes_exatas' => 0, 'vacinas_no_mesmo_id' => 0, 'afastamento_no_mesmo_id' => 0,
          'atestados_reconstruidos' => 0, 'papel_certo' => 0];
    foreach ($o as $id => $r) {
        if (!in_array($r['full_name'], $nomeDoHistorico, true)) {
            continue;
        }
        $p['funcionarios_do_historico']++;
        $g = $ataque['palpites'][$id]['admissao'] ?? null;
        if ($g !== null) {
            $p['palpites']++;
            $p['admissoes_exatas'] += $g === $r['admission_date'] ? 1 : 0;
        }
        $s = $ataque['saude'][$id] ?? [];
        $p['vacinas_no_mesmo_id'] += isset($vac[$id], $s['vacinas']) && $s['vacinas'] === $vac[$id] ? 1 : 0;
        $p['afastamento_no_mesmo_id'] += $r['dur'] !== null && ($s['afastamento'] ?? null) === $r['status'] . ':' . $r['dur'] ? 1 : 0;
        foreach (array_count_values(array_map('strval', $s['atestados'] ?? [])) as $dias => $k) {
            $p['atestados_reconstruidos'] += min($k, count(array_keys(array_map('strval', $at[$id] ?? []), (string) $dias, true)));
        }
        $papel = $ataque['papel'][$id] ?? null;
        if ($papel !== null) {
            $certo = str_starts_with($papel, 'enfermagem') ? (int) $r['department_id'] === $enf : trim((string) $r['regional_council']) !== '';
            $p['papel_certo'] += $certo ? 1 : 0;
        }
    }
    return $p;
}
