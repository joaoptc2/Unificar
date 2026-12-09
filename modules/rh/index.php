<?php
/**
 * RH — entry do módulo (front controller interno).
 *
 * Executado pelo front controller da plataforma (/index.php?m=rh&...),
 * que já: iniciou a sessão única, autenticou (exceto rotas públicas),
 * validou o acesso ao módulo, definiu MODULE_SLUG/MODULE_PATH/MODULE_URL,
 * carregou o conjunto de micropermissões do usuário
 * ($GLOBALS['MODULE_PERMS'] → core_can()/core_require()) e fez
 * chdir(MODULE_PATH).
 */

// Autoloader do módulo (controllers/helpers/models sem namespace).
require __DIR__ . '/app/helpers/Autoloader.php';
Autoloader::register();

// Assets do módulo agora vivem em /assets/rh/.
if (!defined('ASSET_URL')) {
    define('ASSET_URL', core_asset('rh') . '/');
}

// Uploads do módulo agora vivem em /uploads/rh/ (fora de modules/).
if (!defined('RH_UPLOADS_PATH')) {
    define('RH_UPLOADS_PATH', UPLOADS_PATH . '/rh');
}

// ---- Roteamento (query string legada: page/action/id) --------------------
$page   = Sanitize::get('page', 'dashboard');
$action = Sanitize::get('action', 'index');
$id     = Sanitize::int($_GET['id'] ?? 0);

// Fluxos de autenticação agora são do núcleo.
if ($page === 'logout') {
    core_redirect('index.php?m=auth&a=logout');
}
if (in_array($page, ['login', 'password_reset', 'two_factor'], true)) {
    core_redirect('index.php?m=auth&a=login');
}
if ($page === 'profile') {
    core_redirect('index.php?m=auth&a=profile');
}

// Raiz do módulo (?m=rh sem page): quem não enxerga o dashboard vai para a
// primeira tela do menu lateral que pode abrir — a Minha Área (my.view),
// que vem primeiro, ou a primeira do RH (Funcionários, Escalas, Vacinas...).
// Antes só a Minha Área era tratada: a CCIH com as vacinas e a enfermagem
// com escalas e agenda clicavam em "RH" no menu de cima e recebiam 403.
// Sem nenhum item no menu, segue para o dashboard (e o 403 de sempre).
if (!isset($_GET['page']) && !core_can('dashboard.view')) {
    $menuRh = Core\Modules::manifest('rh')['menu'] ?? null;
    $secoesRh = is_callable($menuRh) ? $menuRh(fn (string $k): bool => core_can($k)) : [];
    foreach ($secoesRh as $secaoRh) {
        foreach ($secaoRh['items'] ?? [] as $itemRh) {
            header('Location: ' . $itemRh['url']);
            exit;
        }
    }
}

// A aba "Vínculos de usuários" foi descontinuada: o vínculo é feito no
// cadastro do funcionário (seção "Acesso ao sistema").
if ($page === 'users') {
    header('Location: index.php?m=rh&page=employees');
    exit;
}

// Departamentos e cargos são configurados na Administração central
// (Core\AdminPanel). As telas (GET) redirecionam para o painel; os POSTs
// continuam sendo processados pelos controllers do módulo.
if (in_array($page, ['departments', 'positions'], true) && ($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    // Preserva action/id (links antigos de criar/editar caem na tela certa do painel).
    $extra = [];
    if (in_array($action, ['create', 'edit'], true)) { $extra['action'] = $action; }
    if ($id > 0) { $extra['id'] = $id; }
    core_redirect(core_admin_url('rh', $page, $extra));
}

// ---- MAPA CENTRAL rota → [controller, permissão mínima] ------------------
// A permissão mínima é exigida ANTES do despacho (403 via core_require).
// null = sem gate de rota: rota pública (is_public no manifesto) ou rota em
// que cada ação valida a própria micropermissão dentro do controller
// (ex.: files valida a .view do recurso dono do arquivo; requests separa
// view/create/respond; search filtra os resultados por core_can()).
$routes = [
    'dashboard'          => ['DashboardController',         'dashboard.view'],
    'employees'          => ['EmployeeController',          'employees.view'],
    'documents'          => ['DocumentController',          'employee_documents.view'],
    'certificates'       => ['CertificateController',       'certificates.create'],
    'expirations'        => ['ExpirationController',        'expirations.view'],
    'schedules'          => ['ScheduleController',          'schedules.view'],
    'birthdays'          => ['BirthdayController',          'birthdays.view'],
    'recruitment'        => ['RecruitmentController',       'recruitment.view'],
    'talent_pool'        => ['TalentPoolController',        'talent_pool.view'],
    'notifications'      => ['NotificationController',      null], // notificações do próprio usuário (núcleo)
    'departments'        => ['DepartmentController',        'departments.view'],
    'positions'          => ['PositionController',          'positions.view'],
    'public_recruitment' => ['PublicRecruitmentController', null], // pública (is_public)
    'privacy'            => ['PrivacyController',           null], // pública (is_public)
    'search'             => ['SearchController',            null], // resultados filtrados por core_can()
    'scores'             => ['ScoreController',             null], // gates por ação (scores.create/.delete)
    'compliments'        => ['ComplimentController',        null], // gates por ação (compliments.create/.delete)
    'my'                 => ['MyController',                'my.view'],
    'vacations'          => ['VacationController',          null], // gates por ação (vacations.view/.create/.edit/.delete; request = my.view — portal)
    'shifts'             => ['ShiftController',             'shifts.view'],
    'onboarding'         => ['OnboardingController',        'onboarding.view'],
    'announcements'      => ['AnnouncementController',      'announcements.view'],
    'surveys'            => ['SurveyController',            'surveys.view'],
    'trainings'          => ['TrainingController',          'trainings.view'],
    'salary_history'     => ['SalaryHistoryController',     null], // gates por ação (salary_history.create/.delete)
    'dependents'         => ['DependentController',         null], // gates por ação (dependents.create/.delete)
    'requests'           => ['RequestController',           null], // gates por ação (requests.view/.create/.respond)
    'rewards'            => ['RewardController',            'rewards.view'], // gates por ação (rewards.create/.edit/.delete/.respond)
    'warnings'           => ['WarningController',           null], // gates por ação (warnings.create/.delete)
    'signatures'         => ['SignatureController',         null], // gates por ação (signatures.create/.view)
    'files'              => ['DownloadController',          null], // valida a .view do recurso dono do arquivo
    'vaccines'           => ['VaccineController',           null], // gates por ação (vaccines.view/.edit/.delete/.config; my_submit = my.view)
    'complaints'         => ['ComplaintController',         null], // gates por ação (complaints.view/.respond; store/receipt = my.view + complaints.create)
    'complaint_track'    => ['ComplaintController',         null], // pública (is_public): acompanhar pelo protocolo + chave
];

if (!isset($routes[$page])) {
    // Rota desconhecida → raiz do módulo (que decide entre dashboard e my).
    header('Location: index.php?m=rh');
    exit;
}

[$controllerName, $minPerm] = $routes[$page];

// A página pública de acompanhamento de denúncia tem UMA ação só.
if ($page === 'complaint_track') {
    $action = 'track';
}

// Gate de rota: usuário sem a permissão mínima recebe 403.
if ($minPerm !== null) {
    core_require($minPerm);
}

if (class_exists($controllerName)) {
    $controller = new $controllerName();
    // method_exists() também devolve true para métodos privados/protegidos:
    // chamá-los dispara um Error (500 com stack trace). Só ações públicas.
    if (method_exists($controller, $action) && (new ReflectionMethod($controller, $action))->isPublic()) {
        $controller->$action();
    } else {
        $controller->index();
    }
} else {
    Session::flash('error', 'Página não encontrada.');
    header('Location: index.php?m=rh');
    exit;
}
