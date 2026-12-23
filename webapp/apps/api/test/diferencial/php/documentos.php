<?php
/**
 * Harness dos diferenciais dos DOCUMENTOS (parte 1): executa o código do
 * módulo PHP de verdade (modules/documentos, carregado como o index.php do
 * módulo o carrega, com o núcleo e o banco de testes) e devolve o resultado
 * em JSON, para o Vitest comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Sem declare(strict_types): o módulo roda sem ele na web, e as conversões
 * implícitas fazem parte do comportamento comparado. Nada aqui grava no
 * banco — a coleta do formulário só lê (setores, layouts, permissões).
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
foreach (glob($modulo . '/models/*.php') as $arquivo) {
    require_once $arquivo;
}
// As funções internas do controller (_documents_collect_form, _documents_validate...).
require_once $modulo . '/controllers/documents.php';

/** A "requisição" de uma pessoa: sessão, foco e os caches por requisição limpos. */
function harness_pessoa(array $c): void
{
    $_SESSION['user_id']       = (int) $c['user'];
    $_SESSION['hospital_id']   = (int) ($c['hospital'] ?? 1);
    $_SESSION['doc_sector_id'] = (int) ($c['foco'] ?? 0);
    Core\Perms::flush();
    doc_sector_scope_reset();
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'limpar':
            $saida[] = array_map(static fn ($v) => clean($v), (array) $c['valores']);
            break;

        case 'inteiro':
            $saida[] = array_map(static fn ($v) => sanitize_int($v), (array) $c['valores']);
            break;

        // input() + sanitize_int(), como o controller lê os números do POST.
        case 'inteiroDoPost':
            $saida[] = array_map(static function ($v) {
                $_POST = ['x' => $v];
                return sanitize_int(input('x'));
            }, (array) $c['valores']);
            break;

        case 'validade':
            $saida[] = array_map(static fn ($v) => _documents_validade_normalizada((string) $v), (array) $c['valores']);
            break;

        case 'somarMeses':
            $saida[] = array_map(static fn (array $p) => Core\Datas::somarMeses((string) $p[0], (int) $p[1]), (array) $c['pares']);
            break;

        // format_date() e format_datetime() das telas e do CSV (fid-09).
        case 'formatarData':
            $saida[] = array_map(static fn ($v) => [format_date($v), format_datetime($v)], (array) $c['valores']);
            break;

        case 'diasAte':
            $saida[] = array_map(static fn ($v) => days_until((string) $v), (array) $c['valores']);
            break;

        case 'extensao':
            $saida[] = array_map(static fn ($v) => strtolower(pathinfo((string) $v, PATHINFO_EXTENSION)), (array) $c['valores']);
            break;

        case 'basename':
            $saida[] = array_map(static fn ($v) => basename((string) $v), (array) $c['valores']);
            break;

        // _documents_collect_form() + _documents_validate() com o POST dado.
        case 'coletar':
            harness_pessoa($c);
            $_POST = (array) $c['post'];
            $dados = _documents_collect_form();
            $erros = _documents_validate($dados);
            $saida[] = ['dados' => $dados, 'erros' => $erros];
            break;

        case 'diff':
            $saida[] = (object) _document_diff((array) $c['antes'], (array) $c['data'], (bool) $c['trocou']);
            break;

        // A edição como documents_update() a faz até o banco (documents.php:216-260):
        // coleta, o tipo gravado, a validação, o "houve versão nova?" e o diff
        // do histórico contra a linha lida do banco. O trecho do $has_changes
        // é o do controller (não há função para chamar: ele termina em redirect).
        case 'coletarEdicao':
            harness_pessoa($c);
            $_POST = (array) $c['post'];
            $document = db_query_one('SELECT * FROM doc_documents WHERE id = ?', [(int) $c['id']]);
            $data = _documents_collect_form($document);
            $data['is_controlled'] = (int) $document['is_controlled'];
            if (!$data['is_controlled']) {
                $data['status'] = 'approved';
                $data['expiration_date'] = '';
                $data['next_review_date'] = null;
            } else {
                unset($data['status']);
            }
            $erros = _documents_validate($data);
            $file_data = !empty($c['trocou']);
            $has_changes = $file_data
                || (string) ($data['expiration_date'] ?: '') !== (string) ($document['expiration_date'] ?: '')
                || $data['title'] !== ($document['title'] ?? '')
                || $data['source'] !== ($document['source'] ?? 'upload');
            if ($data['source'] === 'editor') {
                foreach (['content_html', 'cover_html', 'layout_id', 'cover_layout_id', 'font_family', 'font_size'] as $k) {
                    $antes = (string) ($document[$k] ?? '');
                    if ($k === 'cover_html') $antes = doc_cover_html_or_empty($antes);
                    if ((string) ($data[$k] ?? '') !== $antes) { $has_changes = true; break; }
                }
            }
            $saida[] = [
                'dados' => $data,
                'erros' => $erros,
                'versaoNova' => $has_changes,
                'diff' => (object) _document_diff($document, $data, $file_data),
            ];
            break;

        // O menu lateral do módulo como o Layout::render() o monta para a
        // pessoa: o closure 'menu' do module.php com as permissões dela e o
        // link "Configurações do módulo" quando alguma aba do painel é dela
        // (core/src/Layout.php:52-72).
        case 'menu':
            harness_pessoa($c);
            $uid = (int) $c['user'];
            $m = Core\Modules::manifest('documentos');
            $secoes = ($m['menu'])(static fn (string $k): bool => Core\Perms::can($uid, 'documentos', $k));
            if (!empty($m['admin']) && Core\AdminPanel::tabsFor($uid, 'documentos') !== []) {
                $secoes[] = ['heading' => 'Configuração', 'items' => [[
                    'label' => 'Configurações do módulo', 'icon' => 'bi-gear', 'key' => 'module-settings',
                ]]];
            }
            $saida[] = array_map(static fn (array $s): array => [
                'titulo' => (string) ($s['heading'] ?? ''),
                'itens'  => array_map(static fn (array $i): array => [
                    'rotulo' => (string) $i['label'],
                    'icone'  => (string) ($i['icon'] ?? ''),
                    'chave'  => (string) ($i['key'] ?? ''),
                ], $s['items'] ?? []),
            ], $secoes);
            break;

        // document_count + document_list: os ids, na ordem, e o total.
        case 'lista':
            harness_pessoa($c);
            $ctl = (int) $c['controlados'];
            $total = document_count(1, (string) $c['filtro'], (string) $c['busca'], (string) $c['categoria'], (string) $c['status'], (int) ($c['foco'] ?? 0), $ctl);
            $linhas = document_list(1, (string) $c['filtro'], (string) $c['busca'], (string) $c['categoria'], (string) $c['status'], (int) $c['limite'], (int) $c['deslocamento'], (int) ($c['foco'] ?? 0), $ctl);
            $saida[] = ['total' => $total, 'ids' => array_map(static fn ($l) => (int) $l['id'], $linhas)];
            break;

        case 'escopo':
            harness_pessoa($c);
            $e = doc_sector_scope();
            $saida[] = [
                'total' => !empty($e['all']),
                'ids' => array_map('intval', $e['ids'] ?? []),
                'permitidos' => array_map(static fn ($s) => doc_sector_allowed((int) $s), (array) ($c['setores'] ?? [])),
                'oferecidos' => array_map(static fn ($s) => (int) $s['id'], sector_list_for_user(get_hospital_id())),
            ];
            break;

        case 'categoriasDaLista':
            $saida[] = array_map(static fn ($l) => (string) $l['category'], document_distinct_categories(1, (int) $c['controlados']));
            break;

        // fputcsv com os mesmos parâmetros do csv_response (sem o exit).
        case 'csv':
            $f = fopen('php://memory', 'w+');
            fwrite($f, "\xEF\xBB\xBF");
            fputcsv($f, (array) $c['cabecalho'], ';', '"', '\\');
            foreach ((array) $c['linhas'] as $l) {
                fputcsv($f, array_values((array) $l), ';', '"', '\\');
            }
            rewind($f);
            $saida[] = base64_encode((string) stream_get_contents($f));
            fclose($f);
            break;

        // seg2-01 (revisão 2 da parte 2): um CSV lido como as planilhas o leem
        // (RFC 4180: fgetcsv sem escape), depois do BOM.
        case 'lerCsvRfc4180':
            $f = fopen('php://memory', 'w+');
            $bytes = (string) base64_decode((string) $c['base64'], true);
            if (strncmp($bytes, "\xEF\xBB\xBF", 3) === 0) {
                $bytes = substr($bytes, 3);
            }
            fwrite($f, $bytes);
            rewind($f);
            $registros = [];
            while (($r = fgetcsv($f, 0, ';', '"', '')) !== false) {
                $registros[] = $r;
            }
            fclose($f);
            $saida[] = $registros;
            break;

        // validate_upload() sobre arquivos do disco, com o nome que o navegador mandaria.
        case 'upload':
            $saida[] = array_map(static function (array $a) {
                return validate_upload([
                    'name'     => (string) $a['nome'],
                    'tmp_name' => (string) $a['caminho'],
                    'error'    => UPLOAD_ERR_OK,
                    'size'     => filesize((string) $a['caminho']),
                ]);
            }, (array) $c['arquivos']);
            break;

        case 'mime':
            $saida[] = array_map(static function ($caminho) {
                $fi = finfo_open(FILEINFO_MIME_TYPE);
                $m = finfo_file($fi, (string) $caminho);
                finfo_close($fi);
                return $m;
            }, (array) $c['caminhos']);
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR | JSON_PARTIAL_OUTPUT_ON_ERROR);
