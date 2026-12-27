<?php
/**
 * Harness dos diferenciais do RH, parte (d) (docs/porte-rh-parte-d.md §7.1):
 * executa o código PHP de verdade e devolve o resultado em JSON para o
 * Vitest comparar com o porte.
 *
 *  - saldo:       EmployeeScore::totalFor, RewardRedemption::reservedFor e
 *                 ::availableFor;
 *  - estoque:     Reward::availableStock;
 *  - portal:      MyController::index() com a sessão da pessoa — o que a
 *                 Minha Área monta (pontos, histórico, elogios, próximos
 *                 vencimentos, solicitações, catálogo e resgates);
 *  - solicitacoes: RequestController::index() (a lista, os filtros e o
 *                 recorte de quem não responde);
 *  - brindes:     RewardController::index() (catálogo da gestão e resgates);
 *  - painel:      as consultas do DashboardController (sem o FileCache, que
 *                 gravaria arquivo no repositório): contagens, gráficos,
 *                 próximos vencimentos, compromissos de hoje, admissões,
 *                 vacinas e não lidas.
 *
 * A View é substituída ANTES do autoloader por uma que só guarda os dados
 * (nenhum HTML é montado). Nada aqui grava no banco.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

/** A View do RH trocada por uma que guarda os dados da tela. */
final class View
{
    /** @var array<string, mixed>|null */
    public static ?array $dados = null;
    public static ?string $tela = null;

    /** @param array<string, mixed> $d */
    public static function render(string $v, array $d = []): void
    {
        self::$tela = $v;
        self::$dados = $d;
    }

    /** @param array<string, mixed> $d */
    public static function renderRaw(string $v, array $d = []): void
    {
        self::render($v, $d);
    }
}

require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();
if (!defined('MODULE_SLUG')) {
    define('MODULE_SLUG', 'rh');
}
set_error_handler(static fn (): bool => true, E_WARNING | E_NOTICE | E_DEPRECATED);

/** @return list<int> */
function ids(array $linhas): array
{
    return array_map(static fn ($l) => (int) $l['id'], $linhas);
}

/** Roda a ação de um controller com a sessão e o GET dados, e devolve o que iria para a tela. */
function tela(string $classe, string $metodo, int $usuario, array $get = []): array
{
    $_SESSION = ['user_id' => $usuario];
    $_GET = $get;
    View::$dados = null;
    (new $classe())->$metodo();
    return View::$dados ?? [];
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'hoje':
            $saida[] = ['php' => date('Y-m-d'), 'banco' => (string) Database::getInstance()->query('SELECT CURDATE()')->fetchColumn()];
            break;
        case 'saldo':
            $f = (int) $c['funcionario'];
            $saida[] = [
                'total'      => EmployeeScore::totalFor($f),
                'reservado'  => RewardRedemption::reservedFor($f),
                'disponivel' => RewardRedemption::availableFor($f),
            ];
            break;
        case 'estoque':
            $saida[] = Reward::availableStock((int) $c['brinde']);
            break;
        case 'portal':
            $d = tela('MyController', 'index', (int) $c['usuario']);
            $saida[] = [
                'pontos'    => ['total' => (int) $d['scoresTotal'], 'reservado' => (int) $d['reserved'], 'disponivel' => (int) $d['available']],
                'historico' => array_map(static fn ($s) => [
                    'pontos' => (int) $s['points'], 'motivo' => $s['reason'], 'categoria' => $s['category'],
                    'por' => $s['created_by_name'], 'em' => $s['created_at'],
                ], $d['scores']),
                'elogios'   => array_map(static fn ($e) => [
                    'texto' => $e['message'], 'de' => $e['compliment_from'], 'em' => $e['created_at'],
                ], $d['compliments']),
                'proximos'  => array_map(static fn ($x) => [
                    'id' => (int) $x['id'], 'titulo' => $x['title'], 'tipo' => $x['type'], 'vencimento' => $x['expiry_date'],
                ], $d['upcoming']),
                'solicitacoes' => array_map(static fn ($r) => [
                    'id' => (int) $r['id'], 'tipo' => $r['type'], 'assunto' => $r['subject'], 'status' => $r['status'],
                    'resposta' => $r['response'], 'respondidoPor' => $r['responded_by_name'], 'criadoEm' => $r['created_at'],
                    'ferias' => ($r['type'] === 'ferias' && $r['vac_start'])
                        ? ['inicio' => $r['vac_start'], 'fim' => $r['vac_end'], 'dias' => (int) $r['vac_days'], 'status' => (string) $r['vac_status']]
                        : null,
                ], $d['requests']),
                'catalogo'  => array_map(static fn ($b) => [
                    'id' => (int) $b['id'], 'nome' => $b['name'],
                    'descricao' => $b['description'] ? mb_substr((string) $b['description'], 0, 120) : null,
                    'custo' => (int) $b['points_cost'], 'estoque' => $b['stock'] === null ? null : (int) $b['stock'],
                    'disponivel' => $b['available_stock'] === null ? null : (int) $b['available_stock'],
                    'temImagem' => !empty($b['image_path']),
                ], $d['rewards']),
                'resgates'  => array_map(static fn ($r) => [
                    'id' => (int) $r['id'], 'brinde' => $r['reward_name'], 'pontos' => (int) $r['points_spent'],
                    'status' => $r['status'], 'resposta' => $r['response'], 'criadoEm' => $r['created_at'],
                ], $d['redemptions']),
                'ferias'    => ids($d['vacations']),
                // As abas e o cartão "Pendências" da parte (c) (junção; V/my/index.php:8-9, 67-73, 270-336).
                'comunicados' => array_map(static fn ($a) => ['id' => (int) $a['id'], 'lido' => (bool) (int) $a['is_read']], $d['announcements']),
                'pesquisas' => array_map(static fn ($s) => [
                    'id' => (int) $s['id'], 'respondida' => (bool) (int) $s['answered'], 'perguntas' => (int) $s['question_count'],
                    'respondidaEm' => $s['completed_at'] === null ? null
                        : (((int) $s['anonymous'] || substr((string) $s['completed_at'], 11) === '00:00:00')
                            ? substr((string) $s['completed_at'], 0, 10) : (string) $s['completed_at']),
                ], $d['surveys']),
                'pendencias' => [
                    'comunicados' => count(array_filter($d['announcements'], static fn ($a) => !(int) $a['is_read'])),
                    'pesquisas' => count(array_filter($d['surveys'], static fn ($s) => !(int) $s['answered'])),
                ],
            ];
            break;
        case 'solicitacoes':
            $d = tela('RequestController', 'index', (int) $c['usuario'], array_filter([
                'status' => $c['status'] ?? null, 'type' => $c['tipoFiltro'] ?? null,
            ], static fn ($v) => $v !== null));
            $saida[] = array_map(static fn ($r) => [
                'id' => (int) $r['id'], 'tipo' => $r['type'], 'assunto' => $r['subject'], 'corpo' => $r['body'],
                'status' => $r['status'], 'resposta' => $r['response'], 'respondidoPor' => $r['responded_by_name'],
                'respondidoEm' => $r['responded_at'], 'criadoEm' => $r['created_at'],
                'funcionario' => ['id' => (int) $r['employee_id'], 'nome' => $r['employee_name'], 'departamento' => $r['department_name']],
                'ferias' => ($r['type'] === 'ferias' && $r['vacation_id'] && $r['vac_status'] !== null) ? [
                    'inicio' => $r['vac_start'], 'fim' => $r['vac_end'], 'dias' => (int) $r['vac_days'],
                    'vendidos' => (int) $r['vac_sold'], 'aquisitivoInicio' => $r['vac_pstart'],
                    'aquisitivoFim' => $r['vac_pend'], 'status' => (string) $r['vac_status'],
                ] : null,
            ], $d['items'] ?? []);
            break;
        case 'brindes':
            $d = tela('RewardController', 'index', (int) $c['usuario'], array_filter([
                'status' => $c['status'] ?? null,
            ], static fn ($v) => $v !== null));
            $saida[] = [
                'brindes' => array_map(static fn ($b) => [
                    'id' => (int) $b['id'], 'nome' => $b['name'],
                    'descricao' => $b['description'] ? mb_strimwidth((string) $b['description'], 0, 90, '…') : null,
                    'custo' => (int) $b['points_cost'], 'estoque' => $b['stock'] === null ? null : (int) $b['stock'],
                    'resgatados' => (int) $b['redeemed'], 'pendentes' => (int) $b['pending'],
                    'ativo' => (int) $b['active'] === 1, 'temImagem' => !empty($b['image_path']),
                ], $d['rewards'] ?? []),
                'resgates' => array_map(static fn ($r) => [
                    'id' => (int) $r['id'], 'brindeId' => (int) $r['reward_id'], 'brinde' => $r['reward_name'],
                    'pontos' => (int) $r['points_spent'], 'status' => $r['status'], 'resposta' => $r['response'],
                    'observacao' => $r['notes'], 'criadoEm' => $r['created_at'],
                    'funcionario' => ['id' => (int) $r['employee_id'], 'nome' => $r['employee_name']],
                    'respondidoPor' => $r['responded_by_name'], 'respondidoEm' => $r['responded_at'],
                ], $d['redemptions'] ?? []),
            ];
            break;
        case 'painel':
            $hoje = date('Y-m-d');
            $meses = Core\Datas::meses(0, 5, $hoje);
            class_exists('DashboardController'); // carrega strftime_safe()
            $porMes = [];
            foreach (Expiration::upcomingByMonth($hoje, Core\Datas::faixa($meses)[1]) as $l) {
                $porMes[$l['ym']] = (int) $l['total'];
            }
            $st = Database::getInstance()->prepare(
                'SELECT s.id, s.title, s.event_time, e.full_name AS employee_name FROM rh_schedules s
                   LEFT JOIN rh_employees e ON s.employee_id = e.id WHERE s.event_date = ? ORDER BY s.event_time ASC'
            );
            $st->execute([$hoje]);
            $nl = Database::getInstance()->prepare(
                "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND module = 'rh' AND read_at IS NULL"
            );
            $nl->execute([(int) $c['usuario']]);
            $status = Employee::countByStatus();
            $vac = Vaccine::alertCounts();
            $saida[] = [
                'contagem_por_status' => [
                    'ativo' => $status['ativo'], 'afastado' => $status['afastado'],
                    'desligado' => $status['desligado'], 'total' => array_sum($status),
                ],
                'vencidos' => Expiration::expiredCount(),
                'vacinas' => [
                    'vencida' => (int) $vac['vencida'], 'vencendo' => (int) $vac['vencendo'],
                    'pendente' => (int) $vac['pendente'], 'funcionarios' => (int) $vac['funcionarios'],
                ],
                'validacoes_vacina' => VaccineRequest::pendingValidationCount(),
                'por_departamento' => array_map(static fn ($l) => ['rotulo' => $l['name'], 'total' => (int) $l['total']], Employee::countByDepartment()),
                'por_contrato' => array_map(static fn ($l) => ['rotulo' => $l['contract_type'], 'total' => (int) $l['total']], Employee::countByContract()),
                'vencimentos_por_mes' => array_map(static fn ($m) => [
                    'mes' => $m, 'rotulo' => strftime_safe($m), 'total' => $porMes[$m] ?? 0,
                ], $meses),
                'proximos_vencimentos' => array_map(static fn ($l) => [
                    'id' => (int) $l['id'], 'funcionarioId' => (int) $l['employee_id'], 'funcionario' => $l['employee_name'],
                    'titulo' => $l['title'], 'vencimento' => $l['expiry_date'],
                ], Expiration::upcoming(30, 10)),
                'compromissos_hoje' => array_map(static fn ($l) => [
                    'id' => (int) $l['id'], 'hora' => $l['event_time'] ? substr((string) $l['event_time'], 0, 5) : null,
                    'titulo' => $l['title'], 'funcionario' => $l['employee_name'],
                ], $st->fetchAll()),
                'admissoes_30_dias' => Employee::recentAdmissions(30),
                'notificacoes_nao_lidas' => (int) $nl->fetchColumn(),
                // Os blocos da parte (c) (junção da etapa 6d; C/DashboardController.php:50-83).
                'vagas_abertas' => (int) Database::getInstance()->query(
                    "SELECT COUNT(*) FROM rh_recruitment_jobs WHERE status = 'aberta'"
                )->fetchColumn(),
                'denuncias_abertas' => Complaint::openCount(),
                'aniversariantes' => array_map(static fn ($b) => [
                    'nome' => $b['full_name'], 'dia' => (int) $b['birth_day'], 'departamento' => $b['department_name'] ?? null,
                ], Employee::birthdaysInMonth((int) date('n'))),
                'candidatos_por_status' => array_map(static fn ($r) => [
                    'status' => $r['status'], 'rotulo' => ucfirst(str_replace('_', ' ', $r['status'])), 'total' => (int) $r['total'],
                ], Candidate::countByStatus()),
            ];
            break;
        default:
            throw new RuntimeException('tipo desconhecido: ' . (string) $c['tipo']);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
