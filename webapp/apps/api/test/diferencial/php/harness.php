<?php
/**
 * Harness dos testes DIFERENCIAIS: executa o código PHP de verdade (o núcleo
 * carregado como em scripts/test_contraste.php) e devolve o resultado em JSON,
 * para o Vitest comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * O banco vem de UNIFICAR_DB_NAME (o teste exporta unificar_webapp_test).
 * Nada aqui grava no banco.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

use Core\Branding;
use Core\Modules;
use Core\Perms;
use Core\Totp;

/** id de uma linha (ou null) — o teste compara qual layout foi escolhido. */
function harness_id(?array $linha): ?int
{
    return $linha === null ? null : (int) $linha['id'];
}

/**
 * Monta, num DOMDocument, a árvore que o teste mandou:
 *   ['t' => 'e', 'n' => nome, 'a' => [[nome, valor]...], 'c' => [...]]
 *   ['t' => 'x', 'v' => texto] | ['t' => 'c', 'v' => comentário]
 * Nomes que não são nomes XML válidos (o parser HTML aceita "a\"b") não
 * podem ser criados aqui: o elemento vira 'x-invalido' (ou 'x:invalido' se
 * tinha ':'), que tem a mesma decisão no walk (desembrulhar / remover), e o
 * atributo é pulado — nenhum nome de atributo permitido é inválido.
 */
function harness_montar(DOMDocument $doc, DOMNode $pai, array $filhos): void
{
    foreach ($filhos as $f) {
        if ($f['t'] === 'x') {
            $pai->appendChild($doc->createTextNode((string) $f['v']));
        } elseif ($f['t'] === 'c') {
            $pai->appendChild($doc->createComment((string) $f['v']));
        } else {
            try {
                $el = $doc->createElement((string) $f['n']);
            } catch (Throwable) {
                $el = $doc->createElement(str_contains((string) $f['n'], ':') ? 'x:invalido' : 'x-invalido');
            }
            foreach ((array) $f['a'] as [$nome, $valor]) {
                try {
                    $el->setAttribute((string) $nome, (string) $valor);
                } catch (Throwable) {
                }
            }
            $pai->appendChild($el);
            harness_montar($doc, $el, (array) $f['c']);
        }
    }
}

/** A árvore de volta em JSON, com textos vizinhos juntados (o libxml os funde ao mover nós). */
function harness_exportar(DOMNode $no): array
{
    $r = [];
    foreach ($no->childNodes as $f) {
        if ($f->nodeType === XML_TEXT_NODE) {
            $ultimo = count($r) - 1;
            if ($ultimo >= 0 && $r[$ultimo]['t'] === 'x') {
                $r[$ultimo]['v'] .= $f->nodeValue;
            } else {
                $r[] = ['t' => 'x', 'v' => (string) $f->nodeValue];
            }
        } elseif ($f->nodeType === XML_COMMENT_NODE) {
            $r[] = ['t' => 'c', 'v' => (string) $f->nodeValue];
        } elseif ($f->nodeType === XML_ELEMENT_NODE) {
            $attrs = [];
            foreach ($f->attributes as $a) {
                $attrs[] = [(string) $a->nodeName, (string) $a->nodeValue];
            }
            $r[] = ['t' => 'e', 'n' => (string) $f->nodeName, 'a' => $attrs, 'c' => harness_exportar($f)];
        }
    }
    return $r;
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // Conjunto efetivo "canônico": cache limpo antes de cada chamada.
        case 'effective':
            Perms::flush();
            $set = array_keys(Perms::effective((int) $c['user'], (string) $c['module']));
            sort($set, SORT_STRING);
            $saida[] = $set;
            break;

        // Várias chamadas na MESMA "requisição" (sem flush entre elas), para
        // documentar a dependência de ordem do cache do PHP.
        case 'effectiveSequencia':
            Perms::flush();
            $r = [];
            foreach ($c['modules'] as $m) {
                $set = array_keys(Perms::effective((int) $c['user'], (string) $m));
                sort($set, SORT_STRING);
                $r[$m] = $set;
            }
            $saida[] = $r;
            break;

        case 'usersWith':
            Perms::flush();
            $ids = Perms::usersWith((string) $c['module'], (string) $c['key']);
            $saida[] = array_map('intval', $ids);
            break;

        case 'expand':
            $saida[] = Perms::expand((string) $c['module'], (array) $c['patterns']);
            break;

        // Como o Perms lê module_slug/perm_key do banco (PM5/PM6).
        case 'permsNorm':
            $saida[] = Perms::norm((string) $c['texto']);
            break;

        // Avaliador de fórmulas dos indicadores (modules/documentos/includes/
        // formula.php), para comparar com assets/documentos/formula.js.
        case 'formulaEvaluate':
            require_once $raiz . '/modules/documentos/includes/formula.php';
            try {
                $v = formula_evaluate((string) $c['expr'], (array) $c['vars']);
                $saida[] = ['ok' => is_float($v) && !is_finite($v) ? (string) $v : $v];
            } catch (Throwable $e) {
                $saida[] = ['erro' => $e->getMessage()];
            }
            break;

        // Lista de IPs isentos do teto do IP no login (L3): um item da lista
        // contra um IP, como o RateLimit::ipIsento lê cada item.
        case 'ipNaRede':
            $saida[] = Core\RateLimit::ipNaRede((string) $c['ip'], (string) $c['rede']);
            break;

        // O usuário como o Moodle o lê (PARAM_USERNAME), que o login manda ao
        // Moodle e usa na chave do limite de tentativas (achado da revisão de
        // 08/12/2026, resto do L4).
        case 'usuarioDoMoodle':
            $saida[] = Core\MoodleAuth::usuarioDoMoodle((string) $c['login']);
            break;

        // Menu do manifesto com um conjunto de permissões concedidas.
        case 'menu':
            $m = Modules::manifest((string) $c['module']);
            $concedidas = array_flip((array) $c['granted']);
            $can = static fn (string $k): bool => isset($concedidas[$k]);
            $secoes = ($m['menu'])($can);
            $saida[] = array_map(static fn (array $s): array => [
                'titulo' => (string) ($s['heading'] ?? ''),
                'itens'  => array_map(static fn (array $i): array => [
                    'rotulo' => (string) $i['label'],
                    'icone'  => (string) ($i['icon'] ?? ''),
                    'chave'  => (string) ($i['key'] ?? ''),
                ], $s['items'] ?? []),
            ], $secoes);
            break;

        // Paleta do tema claro (método privado; Reflection só no teste).
        case 'paleta':
            $b = array_merge(Branding::DEFAULTS, (array) $c['valores']);
            $metodo = new ReflectionMethod(Branding::class, 'palette');
            $saida[] = $metodo->invoke(null, $b, false);
            break;

        case 'totp':
            $saida[] = Totp::code((string) $c['secret'], (int) $c['slice']);
            break;

        case 'passwordHash':
            // 'custo' opcional: 10 imita o bcrypt das contas migradas (L10).
            $saida[] = password_hash((string) $c['senha'], PASSWORD_BCRYPT, ['cost' => (int) ($c['custo'] ?? 12)]);
            break;

        case 'passwordVerify':
            $saida[] = password_verify((string) $c['senha'], (string) $c['hash']);
            break;

        // Catálogos do motor de layouts (Core\DocLayout), copiados para os
        // contratos da Intranet em @unificar/shared.
        case 'docCatalogos':
            $saida[] = [
                'pageSizes'    => Core\DocLayout::pageSizes(),
                'defaultFonts' => Core\DocLayout::defaultFonts(),
                'defaultSizes' => Core\DocLayout::defaultSizes(),
            ];
            break;

        // (int) e !empty() sobre textos de formulário: a leitura que o
        // cadastro de layouts faz do POST (admin_layouts.php).
        case 'intPhp':
            $saida[] = array_map(static fn ($v): int => (int) $v, (array) $c['valores']);
            break;

        case 'emptyPhp':
            $saida[] = array_map(static fn ($v): bool => !empty($v), (array) $c['valores']);
            break;

        // ---- Motor de documentos (Core\DocLayout, HtmlSanitizer, CssSanitizer) ----

        // Qual DOM o HtmlSanitizer usa neste PHP: 'html5' (8.4, Dom\HTMLDocument)
        // ou 'libxml' (8.3, DOMDocument). Só com 'html5' a comparação fim a fim
        // vale para HTML malformado.
        case 'htmlDom':
            $saida[] = class_exists('Dom\HTMLDocument') ? 'html5' : 'libxml';
            break;

        case 'htmlClean':
            $saida[] = array_map(static fn ($v): string => Core\HtmlSanitizer::clean((string) $v), (array) $c['valores']);
            break;

        case 'htmlQuickFilter':
            $saida[] = array_map(static fn ($v): string => Core\HtmlSanitizer::quickFilter((string) $v), (array) $c['valores']);
            break;

        case 'htmlUrl':
            $saida[] = array_map(static fn (array $p): ?string => Core\HtmlSanitizer::url((string) $p[0], (bool) $p[1]), (array) $c['valores']);
            break;

        case 'htmlStyle':
            $saida[] = array_map(static fn ($v): string => Core\HtmlSanitizer::style((string) $v), (array) $c['valores']);
            break;

        // D24 no PHP: a reconferência dos atributos depois das variáveis do
        // layout (HtmlSanitizer::recheck) e o "há {{ dentro de tag?"
        // (placeholderInTag) — os portes são refiltrarAtributos e
        // variavelDentroDeTag.
        case 'htmlRecheck':
            $saida[] = array_map(static fn ($v): string => Core\HtmlSanitizer::recheck((string) $v), (array) $c['valores']);
            break;

        case 'htmlPlaceholderInTag':
            $saida[] = array_map(static fn ($v): bool => Core\HtmlSanitizer::placeholderInTag((string) $v), (array) $c['valores']);
            break;

        // A caminhada (walk + attrs, privados) sobre uma árvore montada aqui a
        // partir do JSON do teste: a MESMA árvore que o parse5 montou do lado
        // do TypeScript. Compara a lógica do sanitizador independentemente do
        // parser (o PHP 8.3 local usa o libxml, que montaria outra árvore).
        case 'htmlWalk':
            $walk = new ReflectionMethod(Core\HtmlSanitizer::class, 'walk');
            $r = [];
            foreach ((array) $c['arvores'] as $arvore) {
                $doc = new DOMDocument('1.0', 'UTF-8');
                $corpo = $doc->createElement('body');
                $doc->appendChild($corpo);
                harness_montar($doc, $corpo, (array) $arvore);
                $walk->invoke(null, $corpo);
                $r[] = harness_exportar($corpo);
            }
            $saida[] = $r;
            break;

        case 'cssClean':
            $saida[] = array_map(static function ($v): array {
                try {
                    return ['ok' => Core\CssSanitizer::clean((string) $v)];
                } catch (Throwable $e) {
                    return ['erro' => get_class($e)];
                }
            }, (array) $c['valores']);
            break;

        case 'cssWouldChange':
            $saida[] = array_map(static function ($v) {
                try {
                    return Core\CssSanitizer::wouldChange((string) $v);
                } catch (Throwable $e) {
                    return null;
                }
            }, (array) $c['valores']);
            break;

        case 'cssCleanLayout':
            $saida[] = array_map(static function ($v): array {
                try {
                    return ['ok' => Core\CssSanitizer::cleanLayout((string) $v)];
                } catch (Throwable $e) {
                    return ['erro' => get_class($e)];
                }
            }, (array) $c['valores']);
            break;

        case 'cssLayoutWouldChange':
            $saida[] = array_map(static fn ($v): bool => Core\CssSanitizer::layoutWouldChange((string) $v), (array) $c['valores']);
            break;

        case 'docCleanFontName':
            $saida[] = array_map(static fn ($v): string => Core\DocLayout::cleanFontName((string) $v), (array) $c['valores']);
            break;

        case 'docCssString':
            $saida[] = array_map(static fn ($v): string => Core\DocLayout::cssString((string) $v), (array) $c['valores']);
            break;

        case 'stripTags':
            $saida[] = array_map(static fn ($v): string => strip_tags((string) $v), (array) $c['valores']);
            break;

        case 'coreE':
            $saida[] = array_map(static fn ($v): string => core_e((string) $v), (array) $c['valores']);
            break;

        case 'docDims':
            $saida[] = array_map(static fn (array $p): array => Core\DocLayout::dims((string) $p[0], (string) $p[1]), (array) $c['valores']);
            break;

        case 'docFontsOf':
            $saida[] = array_map(static fn ($v): array => Core\DocLayout::fontsOf($v === null ? null : ['fonts' => $v]), (array) $c['valores']);
            break;

        case 'docSizesOf':
            $saida[] = array_map(static fn ($v): array => Core\DocLayout::sizesOf($v === null ? null : ['font_sizes' => $v]), (array) $c['valores']);
            break;

        case 'docSlug':
            $saida[] = array_map(static fn ($v): array => [Core\DocLayout::fontSlug((string) $v), Core\DocLayout::sizeSlug((string) $v)], (array) $c['valores']);
            break;

        case 'docFontCss':
            $saida[] = Core\DocLayout::fontCss((array) $c['fonts'], (array) $c['sizes']);
            break;

        case 'docEditorConfig':
            $saida[] = Core\DocLayout::editorConfig($c['layout'] ?? null);
            break;

        case 'docContentCss':
            $saida[] = Core\DocLayout::contentCss();
            break;

        case 'docPlaceholders':
            $saida[] = Core\DocLayout::placeholders((string) $c['html'], (array) $c['layout'], (array) $c['meta']);
            break;

        // renderHtml com o relógio do teste: o {{data}} padrão usa date().
        case 'docRenderHtml':
            $saida[] = Core\DocLayout::renderHtml((array) $c['opts']);
            break;

        case 'docFind':
            $saida[] = harness_id(Core\DocLayout::find(isset($c['id']) ? (int) $c['id'] : null));
            break;

        case 'docFindOrDefault':
            $saida[] = harness_id(Core\DocLayout::findOrDefault(isset($c['id']) ? (int) $c['id'] : null));
            break;

        case 'docActive':
            $saida[] = array_map(static fn (array $l): int => (int) $l['id'], Core\DocLayout::active($c['kind'] ?? null));
            break;

        // Catálogos da Aparência (docs/porte-aparencia.md AP1, AP3–AP5): o
        // gabarito packages/shared/test/gabaritos/aparencia-catalogos.php84.json
        // é esta saída; o diferencial aparencia-catalogos confere que não envelheceu.
        case 'catalogosMarca':
            $saida[] = [
                'DEFAULTS' => Branding::DEFAULTS, 'FONTS' => Branding::FONTS,
                'DENSITIES' => Branding::DENSITIES, 'SHADOWS' => Branding::SHADOWS,
                'SIDEBAR_MODES' => Branding::SIDEBAR_MODES, 'THEME_MODES' => Branding::THEME_MODES,
                'HOME_LAYOUTS' => Branding::HOME_LAYOUTS, 'HOME_COLUMNS' => Branding::HOME_COLUMNS,
                'HOME_TONES' => Branding::HOME_TONES, 'LOGIN_LAYOUTS' => Branding::LOGIN_LAYOUTS,
                'STATES' => Branding::STATES, 'TOPBAR_STYLES' => Branding::TOPBAR_STYLES,
                'POR_UNIDADE' => Branding::POR_UNIDADE, 'presets' => Branding::presets(),
                'UPLOAD_DIR' => Branding::UPLOAD_DIR,
            ];
            break;

        case 'printPalette':
            Branding::forget();
            $saida[] = Core\Tokens::printPalette();
            break;

        case 'brandingName':
            Branding::forget();
            $saida[] = Branding::name();
            break;

        // ---- Intranet (modules/intranet/lib.php) ----
        case 'intraCollect':
            require_once $raiz . '/modules/intranet/lib.php';
            $saida[] = intra_collect_layout_fields((array) $c['post']);
            break;

        case 'intraCoverFor':
            require_once $raiz . '/modules/intranet/lib.php';
            $cv = intra_cover_for((array) $c['row']);
            $saida[] = $cv === null ? null : ['layout' => harness_id($cv['layout']), 'html' => $cv['html']];
            break;

        case 'intraEditorJson':
            require_once $raiz . '/modules/intranet/lib.php';
            $saida[] = json_decode(intra_layouts_editor_json(Core\DocLayout::active($c['kind'] ?? null)), true);
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
