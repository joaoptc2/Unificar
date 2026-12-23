<?php
/**
 * Harness dos diferenciais da APARÊNCIA (docs/porte-aparencia.md §7.1):
 * executa o código PHP de verdade (Core\Branding, Core\Tokens, Core\Themes e
 * as funções de core/controllers/admin_appearance.php) e devolve o resultado
 * em JSON, para o Vitest comparar com o módulo único dos Tokens
 * (@unificar/shared, Aparencia.*) e com os serviços da API.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Nada aqui grava no banco. Para as funções que leem a marca em uso
 * (Branding::all), o caso 'marca' põe os valores do teste no cache por
 * requisição do Branding (Reflection; a unidade 0, sem sessão) — o mesmo
 * conjunto que o lado TypeScript recebe.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require_once $raiz . '/core/controllers/admin_appearance.php';

use Core\Branding;
use Core\Themes;
use Core\Tokens;

/** Põe um conjunto de valores no cache do Branding (como se fossem os gravados). */
function aparencia_marca(array $valores): void
{
    Branding::forget();
    $b = array_merge(Branding::DEFAULTS, $valores);
    $cache = new ReflectionProperty(Branding::class, 'cache');
    $cache->setValue(null, $b);
    $unidade = new ReflectionProperty(Branding::class, 'cacheUnit');
    $unidade->setValue(null, Branding::unitId());
    // O cache do CSS livre servido também é por requisição.
    $css = new ReflectionProperty(Branding::class, 'cssServido');
    $css->setValue(null, null);
}

/** O <style id="portal-branding"> sem a casca: o texto que a folha do app serve. */
function aparencia_sem_style(string $html): string
{
    $ini = "<style id=\"portal-branding\">\n";
    if (!str_starts_with($html, $ini) || !str_ends_with($html, '</style>')) {
        throw new RuntimeException('cssVariables fora do formato');
    }
    return substr($html, strlen($ini), -strlen('</style>'));
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // Branding::palette($b, $escuro) — privado; Reflection só no teste.
        case 'paleta':
            $b = array_merge(Branding::DEFAULTS, (array) $c['valores']);
            $metodo = new ReflectionMethod(Branding::class, 'palette');
            $saida[] = $metodo->invoke(null, $b, (bool) $c['escuro']);
            break;

        // Branding::cssVariables($override): o bloco de variáveis (sem o fundo, que vem do gravado).
        case 'css':
            aparencia_marca([]);
            $b = array_merge(Branding::DEFAULTS, (array) $c['valores']);
            $saida[] = aparencia_sem_style(Branding::cssVariables($b));
            break;

        // Os Tokens um a um: [[função, ...argumentos], ...].
        case 'tokens':
            $r = [];
            foreach ((array) $c['ops'] as $op) {
                $nome = array_shift($op);
                $r[] = match ($nome) {
                    'isColor'        => Tokens::isColor((string) $op[0]),
                    'color'          => Tokens::color((string) $op[0], (string) ($op[1] ?? '')),
                    'int'            => Tokens::int($op[0], (int) $op[1], (int) $op[2], (int) $op[3]),
                    'choice'         => Tokens::choice((string) $op[0], (array) $op[1], (string) $op[2]),
                    'flag'           => Tokens::flag($op[0]),
                    'text'           => Tokens::text((string) $op[0], (int) $op[1]),
                    'rgb'            => Tokens::rgb((string) $op[0]),
                    'rgbTriplet'     => Tokens::rgbTriplet((string) $op[0]),
                    'shade'          => Tokens::shade((string) $op[0], (float) $op[1]),
                    'mix'            => Tokens::mix((string) $op[0], (string) $op[1], (float) $op[2]),
                    'luminance'      => Tokens::luminance((string) $op[0]),
                    'contrastRatio'  => Tokens::contrastRatio((string) $op[0], (string) $op[1]),
                    'contrastColor'  => Tokens::contrastColor((string) $op[0]),
                    'isDark'         => Tokens::isDark((string) $op[0]),
                    'contrastReport' => Tokens::contrastReport((string) $op[0], (string) $op[1]),
                    'lightenFor'     => Branding::lightenFor((string) $op[0], (string) $op[1], (float) ($op[2] ?? 4.5)),
                    default          => throw new RuntimeException("token desconhecido: $nome"),
                };
            }
            $saida[] = $r;
            break;

        // A herança (Tokens::resolve, printPalette) sobre os valores do teste e
        // as chaves print.* que o teste gravou no banco.
        case 'heranca':
            aparencia_marca((array) $c['valores']);
            Core\Settings::flush();
            $r = [];
            foreach ((array) $c['resolver'] as [$escopo, $chave, $proprio]) {
                $r[] = Tokens::resolve((string) $escopo, (string) $chave, (string) $proprio);
            }
            $saida[] = [
                'resolvidos' => $r,
                'brand'      => array_map(static fn ($k) => Tokens::brand((string) $k), (array) $c['brand']),
                'impressao'  => array_map(static fn ($o) => Tokens::printPalette((array) $o), (array) $c['overrides']),
            ];
            break;

        // Branding::normalizeField campo a campo: [[chave, bruto, atual], ...].
        case 'normalizeField':
            $saida[] = array_map(
                static fn (array $p): string => Branding::normalizeField((string) $p[0], (string) $p[1], (string) $p[2]),
                (array) $c['casos']
            );
            break;

        // Branding::normalizeAll com as imagens do conjunto do teste (o "gravado").
        case 'normalizeAll':
            aparencia_marca((array) ($c['gravados'] ?? []));
            $saida[] = Branding::normalizeAll((array) $c['entrada']);
            break;

        // O que lê a marca em uso, com os valores do teste no cache.
        case 'marca':
            aparencia_marca((array) $c['valores']);
            $saida[] = [
                'topbarIsDark'        => Branding::topbarIsDark(),
                'topbarSolidColor'    => Branding::topbarSolidColor(),
                'topbarLogoUrl'       => Branding::topbarLogoUrl(),
                'logoUrl'             => Branding::logoUrl(),
                'faviconUrl'          => Branding::faviconUrl(),
                'loginBgUrl'          => Branding::loginBgUrl(),
                'name'                => Branding::name(),
                'shortName'           => Branding::shortName(),
                'customCss'           => Branding::customCss(),
                'customCssVersion'    => Branding::customCssVersion(),
                'customCssFiltrado'   => Branding::customCssFiltradoAoServir(),
                'css'                 => aparencia_sem_style(Branding::cssVariables()),
                'manifest'            => Branding::manifest(),
                'bootScript'          => Branding::bootScript(),
                'avisosContraste'     => core_appearance_contrast_warnings(Branding::all()),
                'limiteDeEnvio'       => core_appearance_upload_limit(),
            ];
            break;

        // Os valores de um tema como o Themes::values os filtra, e as bolinhas da lista.
        case 'temaValores':
            $r = [];
            foreach ((array) $c['jsons'] as $json) {
                $v = Themes::values(['values_json' => (string) $json]);
                $r[] = [
                    'valores'  => $v,
                    'bolinhas' => array_map(
                        static fn ($k) => Tokens::color((string) (is_array($v[$k] ?? null) ? 'Array' : ($v[$k] ?? '')), '#cccccc'),
                        ['primary', 'accent', 'body_bg']
                    ),
                    'amostra'  => (static function () use ($v): array {
                        aparencia_marca([]);
                        $n = Branding::normalizeAll($v);
                        if (($n['theme_mode'] ?? '') === 'auto') {
                            $n['theme_mode'] = 'claro';
                        }
                        return $n;
                    })(),
                ];
            }
            $saida[] = $r;
            break;

        // Os temas prontos semeados (o values_json de cada um).
        case 'presetsJson':
            $r = [];
            foreach (Branding::presets() as $chave => $p) {
                $r[$chave] = json_encode(array_merge(Branding::DEFAULTS, $p['values'] ?? []),
                    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            }
            $saida[] = $r;
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
