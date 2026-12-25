<?php
/**
 * Harness dos diferenciais do RH, parte (c) (docs/porte-rh-parte-c.md §7.1):
 * executa o código PHP de verdade do módulo — a derivação do texto do
 * comunicado (AnnouncementController::formData), o modo visual do cartaz
 * (BirthdayPoster::buildItemHtml/buildCss), o filtro de CSS do cartaz, a
 * expansão dos itens ({{#cada}}, {{lista}}) e o JSON das opções das
 * perguntas (Survey::saveQuestions) — e devolve o resultado em JSON.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem. Nada é gravado.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

$privado = static function (string $metodo, array $args) {
    $m = new ReflectionMethod('BirthdayPoster', $metodo);
    $m->setAccessible(true);
    return $m->invokeArgs(null, $args);
};

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'corpo':
            // AnnouncementController::formData, linhas do corpo.
            $saida[] = array_map(static function ($par) {
                $_POST = ['body_html' => $par[0], 'body' => $par[1]];
                $html = Core\DocLayout::sanitizeHtml((string) ($_POST['body_html'] ?? ''));
                $text = trim(html_entity_decode(strip_tags(preg_replace('#</(p|div|li|h[1-6]|br)\s*>#i', "\n", $html) ?? $html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                if ($text === '' && trim(Sanitize::post('body')) !== '') { $text = Sanitize::post('body'); $html = nl2br(Sanitize::e($text)); }
                return ['html' => $html, 'texto' => $text];
            }, (array) $c['valores']);
            break;
        case 'cartaz':
            $saida[] = array_map(static fn ($cfg) => [
                'item' => BirthdayPoster::buildItemHtml($cfg),
                'css'  => BirthdayPoster::buildCss($cfg),
            ], (array) $c['valores']);
            break;
        case 'cssCartaz':
            $saida[] = array_map(static fn ($v) => $privado('sanitizeCss', [(string) $v]), (array) $c['valores']);
            break;
        case 'expandir':
            $saida[] = array_map(static fn ($x) => $privado('expandItems', [
                (string) $x['tpl'], (array) $x['rows'], (int) $x['mes'], (int) $x['ano'], (bool) $x['foto'], (array) $x['cfg'],
            ]), (array) $c['valores']);
            break;
        case 'opcoesJson':
            $saida[] = array_map(static fn ($o) => $o ? json_encode($o, JSON_UNESCAPED_UNICODE) : null, (array) $c['valores']);
            break;
        default:
            $saida[] = null;
    }
}
echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE);
