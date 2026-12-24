<?php
/**
 * Harness dos diferenciais dos DOCUMENTOS, parte 2 (indicadores, fórmulas,
 * análise, lançamentos, modelos, e-mail da rotina): executa o código do
 * módulo PHP de verdade (modules/documentos, carregado como o index.php do
 * módulo o carrega) e devolve o resultado em JSON, para o Vitest comparar
 * com o porte em TypeScript (docs/porte-documentos-parte2.md, §7.1).
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Números: o Node manda os doubles como TEXTO (o String() do JavaScript, que
 * o (float) do PHP lê de volta no mesmo double) e o PHP devolve os floats
 * como texto também quando o JSON perderia o tipo (INF, NAN, -0). Sem
 * declare(strict_types): as conversões implícitas fazem parte do que se
 * compara. Nada aqui grava no banco.
 */

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

if (!isset($_SESSION) || !is_array($_SESSION)) {
    $_SESSION = [];
}
define('MODULE_SLUG', 'documentos');
$modulo = $raiz . '/modules/documentos';
require_once $modulo . '/includes/config.php';
require_once $modulo . '/includes/db.php';
require_once $modulo . '/includes/cache.php';
require_once $modulo . '/includes/security.php';
require_once $modulo . '/includes/session.php';
require_once $modulo . '/includes/helpers.php';
require_once $modulo . '/includes/mailer.php';
require_once $modulo . '/includes/formula.php';
require_once $modulo . '/includes/analysis.php';
require_once $modulo . '/includes/indicator_templates.php';
foreach (glob($modulo . '/models/*.php') as $arquivo) {
    require_once $arquivo;
}
// As funções internas do controller (_indicators_collect_form, _indicators_validate,
// _indicators_parse_decimal).
require_once $modulo . '/controllers/indicators.php';

/** A "requisição" de uma pessoa: sessão, foco e os caches por requisição limpos. */
function harness_pessoa(array $c): void
{
    $_SESSION['user_id']       = (int) $c['user'];
    $_SESSION['hospital_id']   = (int) ($c['hospital'] ?? 1);
    $_SESSION['doc_sector_id'] = (int) ($c['foco'] ?? 0);
    Core\Perms::flush();
    doc_sector_scope_reset();
}

/** Um float como texto exato (o JSON comum perderia INF, NAN e -0). */
function harness_float($v)
{
    if ($v === null) return null;
    if (is_int($v)) return ['i' => (string) $v];
    if (is_nan($v)) return ['f' => 'NAN'];
    if (is_infinite($v)) return ['f' => $v > 0 ? 'INF' : '-INF'];
    if ($v == 0 && fdiv(1.0, $v) < 0) return ['f' => '-0'];
    return ['f' => json_encode($v, JSON_PRESERVE_ZERO_FRACTION)];
}

/** Os floats de uma estrutura qualquer, recursivamente. */
function harness_floats($v)
{
    if (is_array($v)) return array_map('harness_floats', $v);
    if (is_float($v) || is_int($v)) return harness_float($v);
    return $v;
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // formula_evaluate, formula_validate e formula_extract_variables de cada caso.
        case 'formulas':
            $r = [];
            foreach ((array) $c['casos'] as $caso) {
                $vars = [];
                foreach ((array) $caso['vars'] as $k => $v) {
                    $vars[(string) $k] = is_string($v) && str_starts_with($v, 'n:') ? (float) substr($v, 2) : $v;
                }
                try {
                    $valor = formula_evaluate((string) $caso['expr'], $vars);
                    $avaliar = ['ok' => harness_float($valor)];
                } catch (Throwable $e) {
                    $avaliar = ['erro' => $e->getMessage(), 'classe' => get_class($e)];
                }
                $r[] = [
                    'avaliar'   => $avaliar,
                    'validar'   => formula_validate((string) $caso['expr'], array_map('strval', (array) $caso['nomes'])),
                    'variaveis' => formula_extract_variables((string) $caso['expr']),
                ];
            }
            $saida[] = $r;
            break;

        // _indicators_parse_decimal (F7).
        case 'lerNumero':
            $saida[] = array_map(static function ($t) {
                $v = _indicators_parse_decimal((string) $t, $ambiguo);
                return ['valor' => harness_float($v), 'ambiguo' => $ambiguo];
            }, (array) $c['textos']);
            break;

        // (float) $texto.
        case 'floatDeTexto':
            $saida[] = array_map(static fn ($t) => harness_float((float) (string) $t), (array) $c['textos']);
            break;

        // is_numeric($texto).
        case 'numerico':
            $saida[] = array_map(static fn ($t) => is_numeric((string) $t), (array) $c['textos']);
            break;

        // (string) de um float (precision 14): o Node manda o double em texto.
        case 'textoDoFloat':
            $saida[] = array_map(static fn ($t) => (string) (float) (string) $t, (array) $c['numeros']);
            break;

        // round($x, $casas).
        case 'round':
            $saida[] = array_map(static fn ($p) => harness_float(round((float) (string) $p[0], (int) $p[1])), (array) $c['pares']);
            break;

        // number_format($x, $casas, ',', '.') — o format_number do módulo.
        case 'numberFormat':
            $saida[] = array_map(static fn ($p) => number_format((float) (string) $p[0], (int) $p[1], ',', '.'), (array) $c['pares']);
            break;

        // As chaves de um array na ordem do ksort().
        case 'ksort':
            $saida[] = array_map(static function ($lista) {
                $a = [];
                foreach ((array) $lista as $i => $k) {
                    $a[(string) $k] = $i;
                }
                ksort($a);
                return array_values($a);
            }, (array) $c['listas']);
            break;

        // analysis.php sobre uma série (valores como texto DECIMAL, como vêm do banco).
        case 'analise':
            $saida[] = array_map(static function ($caso) {
                $serie = [];
                foreach ((array) $caso['valores'] as $i => $v) {
                    $serie[] = ['date' => sprintf('2026-01-%02d', ($i % 28) + 1), 'value' => (float) (string) $v];
                }
                $meta = $caso['meta'];
                $r = analysis_full($serie, $meta, (string) $caso['direcao'], $caso['tolerancia'], 'monthly');
                return harness_floats($r);
            }, (array) $c['casos']);
            break;

        // stats_goal_status com valor, meta, direção e tolerância como vêm do controller.
        case 'situacao':
            $saida[] = array_map(static fn ($p) => stats_goal_status((float) (string) $p[0], $p[1], (string) $p[2], $p[3]), (array) $c['casos']);
            break;

        case 'modelos':
            $saida[] = ['modelos' => indicator_templates(), 'categorias' => indicator_template_categories()];
            break;

        // mail_template() com o ano do relógio do processo.
        case 'emailVencimento':
            $saida[] = mail_template((string) $c['titulo'], (string) $c['corpo'], (string) $c['url'], 'Ver documento');
            break;

        // A coleta e a validação do cadastro (_indicators_collect_form + _indicators_validate).
        case 'coletarIndicador':
            harness_pessoa($c);
            $_POST = (array) $c['post'];
            $input = _indicators_collect_form();
            $erros = _indicators_validate($input);
            $saida[] = ['dados' => harness_floats($input['data']), 'variaveis' => $input['variables'], 'erros' => $erros];
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
