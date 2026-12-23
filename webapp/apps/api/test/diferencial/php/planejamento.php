<?php
/**
 * Harness dos diferenciais do Planejamento: as funções puras do módulo
 * (modules/planejamento/lib.php e lib/diagram.php, e plan_template_validate
 * tirada de pages/templates.php) carregadas SEM o núcleo e sem banco. O
 * plan_recalc_progress roda sobre um Core\DB de mentira que devolve as
 * linhas do caso (prévia: $gravar = false, nada é gravado).
 *
 * Entrada (stdin): {"casos": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 */

declare(strict_types=1);

namespace Core {
    final class DB
    {
        /** @var list<array<string, mixed>> */
        public static array $linhas = [];

        public static function query(string $sql, array $params = []): array
        {
            return self::$linhas;
        }

        public static function queryOne(string $sql, array $params = []): ?array
        {
            return null;
        }

        public static function execute(string $sql, array $params = []): int
        {
            throw new \RuntimeException('o harness não grava');
        }
    }
}

namespace {
    // (string) de uma lista avisa "Array to string conversion"; o resultado é o que se compara
    error_reporting(E_ALL & ~E_WARNING);

    function core_e($s): string
    {
        return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
    }

    $raiz = dirname(__DIR__, 6) . '/modules/planejamento';
    require $raiz . '/lib/diagram.php';
    require $raiz . '/lib.php';
    // plan_template_validate e as constantes, do próprio arquivo da página (sem rodar a página)
    $fonte = (string) file_get_contents($raiz . '/pages/templates.php');
    preg_match_all('/^const PLAN_TPL_[A-Z_]+ = \d+;/m', $fonte, $consts);
    preg_match('/^function plan_template_validate\(.*?^}$/sm', $fonte, $funcao);
    eval(implode("\n", $consts[0]) . "\n" . $funcao[0]);
    // pdg_file_name de pages/diagrams.php
    $fonteD = (string) file_get_contents($raiz . '/pages/diagrams.php');
    preg_match('/^function pdg_file_name\(.*?^}$/sm', $fonteD, $fn);
    eval($fn[0]);

    $entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
    $saida = [];
    foreach ($entrada['casos'] as $c) {
        switch ($c['tipo']) {
            case 'diagrama':
                $d = json_decode($c['bruto'], true, 32);
                $v = plan_diagram_validate(is_array($d) ? $d : []);
                $svgs = [];
                foreach ($c['svg'] as $op) {
                    $svgs[] = plan_diagram_svg($d === null || !is_array($d) ? [] : $d, $op);
                }
                $canon = plan_diagram_encode($v);
                $saida[] = [
                    'canonico' => $canon,
                    'bonito' => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT),
                    'svgs' => $svgs,
                    'decodificado' => plan_diagram_encode(plan_diagram_decode($c['bruto'])),
                ];
                break;
            case 'reler':
                $saida[] = plan_diagram_encode(plan_diagram_decode($c['texto']));
                break;
            case 'linha':
                $saida[] = plan_diagram_line($c['valor'], $c['max']);
                break;
            case 'texto':
                $saida[] = plan_diagram_text($c['valor'], $c['max']);
                break;
            case 'quebra':
                $saida[] = plan_diagram_wrap($c['texto'], (float) $c['largura'], (float) $c['fs']);
                break;
            case 'corte':
                // o corte das telas (dashboard.php, boards.php, templates.php, diagrams.php)
                $saida[] = mb_strimwidth($c['texto'], 0, (int) $c['largura'], '…');
                break;
            case 'numero':
                $saida[] = [plan_diagram_f((float) $c['v']), number_format((float) $c['v'], 2, ',', '.'), json_encode(round((float) $c['v'], 2)), (int) round(round((float) $c['v'], 9))];
                break;
            case 'nome':
                $saida[] = pdg_file_name($c['titulo'], $c['ext']);
                break;
            case 'modelo':
                [$json, $erro] = plan_template_validate($c['kind'], $c['bruto']);
                $saida[] = ['json' => $json, 'erro' => $erro];
                break;
            case 'etiquetas':
                $saida[] = plan_labels_list(json_decode($c['valor'], true));
                break;
            case 'progresso':
                Core\DB::$linhas = $c['itens'];
                $mudam = null;
                $p = plan_recalc_progress(1, false, $mudam);
                $saida[] = ['progresso' => $p, 'mudam' => $mudam];
                break;
            default:
                throw new RuntimeException('tipo desconhecido: ' . $c['tipo']);
        }
    }
    echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
}
