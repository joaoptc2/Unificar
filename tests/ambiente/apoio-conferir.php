<?php
/**
 * Apoio de tests/ambiente/testar.php: confere o banco semeado com o código
 * DO SISTEMA (Vaccine, Core\Datas, enf_alerta, Sanitize) e devolve um JSON.
 * Roda com UNIFICAR_CONFIG e UNIFICAR_DB_NAME apontando para o banco semeado.
 * Só contagens, datas e situações — nenhum nome ou CPF sai daqui.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/core/bootstrap.php';
require_once dirname(__DIR__, 2) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();
require_once dirname(__DIR__, 2) . '/modules/enfermagem/lib.php';
ini_set('display_errors', 'stderr');

use Core\DB;

$r = [];

// Vacinas por funcionário (chave = primeiro nome, sem acento, minúsculo).
$chave = fn (string $nome) => strtolower(strtr(explode(' ', $nome)[0], ['Á' => 'A', 'á' => 'a', 'Í' => 'I', 'í' => 'i', 'ã' => 'a']));
foreach (DB::query('SELECT id, full_name FROM rh_employees') as $e) {
    $ev = Vaccine::evaluateEmployee((int) $e['id']);
    $porVacina = [];
    foreach ($ev as $it) {
        if (is_array($it) && isset($it['status'], $it['vaccine']['key'])) {
            $porVacina[$it['vaccine']['key']] = ['status' => $it['status'], 'doses' => $it['doses'],
                'serology_due' => $it['serology_due'] ?? null, 'unverified' => $it['unverified']];
        }
    }
    $r['vacinas'][$chave((string) $e['full_name'])] = $porVacina;
}

$r['ferias_29_02'] = DB::queryOne("SELECT period_start, period_end FROM rh_vacations WHERE start_date = '2028-02-29'");
$doc = DB::queryOne("SELECT expiration_date, review_interval_months, next_review_date FROM doc_documents WHERE document_code = 'POP-ENF-001'");
if ($doc) {
    $doc['pela_regra'] = Core\Datas::somarMeses((string) $doc['expiration_date'], (int) $doc['review_interval_months']);
}
$r['doc_revisao'] = $doc;
$r['treinamento_31_08'] = DB::queryOne("SELECT expires_at FROM rh_training_records WHERE completed_at LIKE '%-08-31' LIMIT 1")['expires_at'] ?? null;

$r['os_dias'] = [];
foreach (DB::query('SELECT DAY(created_at) d, COUNT(*) n FROM man_service_orders GROUP BY DAY(created_at)') as $x) {
    $r['os_dias'][(int) $x['d']] = (int) $x['n'];
}
$meses = 0;
foreach (Core\Datas::meses(-5, 0) as $m) {
    $meses += (int) DB::queryOne("SELECT COUNT(*) n FROM man_service_orders WHERE DATE_FORMAT(created_at, '%Y-%m') = ?", [$m])['n'] > 0 ? 1 : 0;
}
$r['os_meses'] = $meses;

$r['r68'] = (int) DB::queryOne("SELECT COUNT(*) n FROM intra_documents d JOIN intra_layouts l ON l.id = d.cover_layout_id
                                 WHERE l.header_height > 0 AND l.header_html <> '' AND l.cover_html <> ''")['n'];
$r['r31'] = 0;
foreach (DB::query('SELECT content_html FROM intra_documents') as $d) {
    if (preg_match('/<span style="[^"]*background-color:[^"]*;\s*color:[^"]*"/', (string) $d['content_html'])) {
        $r['r31']++;
    }
}
// Fonte e tamanho em todo layout, documento e versão escritos no editor: sem
// eles, o 1º "Salvar" sem mexer gravava uma versão (o editor escolhia Arial 8pt).
$r['sem_fonte'] = (int) DB::queryOne("SELECT
      (SELECT COUNT(*) FROM intra_layouts WHERE default_font IS NULL OR default_font_size IS NULL)
    + (SELECT COUNT(*) FROM intra_documents WHERE font_family IS NULL OR font_size IS NULL)
    + (SELECT COUNT(*) FROM intra_document_versions WHERE font_family IS NULL OR font_size IS NULL)
    + (SELECT COUNT(*) FROM doc_documents WHERE source = 'editor' AND (font_family IS NULL OR font_size IS NULL))
    + (SELECT COUNT(*) FROM doc_document_versions WHERE font_family IS NULL OR font_size IS NULL) n")['n'];
$r['capa_vazia_nula'] = (int) DB::queryOne("SELECT COUNT(*) n FROM intra_documents WHERE cover_html = ''")['n'] === 0;
$r['versoes_diferentes'] = (int) DB::queryOne("SELECT COUNT(DISTINCT v.content_html) n FROM intra_document_versions v
                                                 JOIN intra_documents d ON d.id = v.document_id WHERE d.current_version > 1")['n'];
$r['escalas_29_31'] = (int) DB::queryOne('SELECT COUNT(*) n FROM rh_shifts WHERE DAY(shift_date) IN (29, 30, 31)')['n'];
$r['agenda'] = (int) DB::queryOne('SELECT (SELECT COUNT(*) FROM rh_schedules) + (SELECT COUNT(*) FROM meu_eventos) n')['n'];
$r['chat'] = (int) DB::queryOne('SELECT COUNT(*) n FROM chat_messages')['n'];
$r['plano'] = (int) DB::queryOne('SELECT (SELECT COUNT(*) FROM plan_plans) + (SELECT COUNT(*) FROM plan_boards) + (SELECT COUNT(*) FROM plan_diagrams) n')['n'];
$r['busca_fonada'] = (int) DB::queryOne('SELECT COUNT(*) n FROM enf_cirurgias')['n'];
$r['busca_fonada_alerta'] = count(array_filter(DB::query('SELECT * FROM enf_cirurgias'), fn ($c) => enf_alerta($c) === 'vermelho'));

$cpfs = DB::query('SELECT cpf FROM rh_employees');
$r['cpfs_fora_do_padrao'] = count(array_filter($cpfs, fn ($c) => !preg_match('/^0{7}\d{4}$/', (string) $c['cpf'])));
$r['cpfs_invalidos'] = count(array_filter($cpfs, fn ($c) => !Sanitize::isValidCpf((string) $c['cpf'])));

$marca = '/(Teste|Fict[íi]ci|Exemplo|Modelo|Amostra|Demo|Fic[çc][ãa]o|Simulad|Prot[óo]tipo)/iu';
$nomes = array_merge(
    array_column(DB::query('SELECT full_name n FROM rh_employees'), 'n'),
    array_column(DB::query('SELECT paciente n FROM enf_cirurgias'), 'n'),
    array_column(DB::query('SELECT nome n FROM enf_medicos'), 'n'),
    array_column(DB::query('SELECT name n FROM users'), 'n'),
);
$r['nomes_sem_marca'] = count(array_filter($nomes, fn ($n) => !preg_match($marca, (string) $n)));
$r['mail_enabled'] = Core\Settings::get('mail.enabled');
$r['grupos_por_perfil'] = (int) DB::queryOne("SELECT COUNT(DISTINCT subject_id) n FROM permission_grants WHERE subject_type = 'group'")['n'];

echo json_encode($r, JSON_UNESCAPED_UNICODE), "\n";
