<?php
/**
 * Harness dos diferenciais do MEU ESPAÇO e do Assistente
 * (docs/porte-meu-espaco.md §7.1): executa o código PHP de verdade
 * (modules/meu/lib.php, core/src/Mime.php, core/src/Assistente.php,
 * core/src/Tokens.php) e devolve o resultado em JSON, para o Vitest comparar
 * com o porte em TypeScript.
 *
 * A lista de modelos do Assistente NÃO sai daqui com os identificadores: a
 * consulta 'custos' devolve só os preços e os custos calculados pelo PHP,
 * por posição na lista (regra do projeto: nenhum identificador de modelo em
 * arquivo versionado, saída de teste ou instantâneo).
 *
 * As leituras com dono (eventos, notas, tarefas, solicitações, formulário)
 * fixam $_SESSION['user_id'] na pessoa pedida, como o index.php faria depois
 * do login. Nada aqui grava no banco.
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
require_once $raiz . '/modules/meu/lib.php';

/** Chama um método privado estático (o custo do Assistente). */
function meu_privado(string $classe, string $metodo, array $args): mixed
{
    $m = new ReflectionMethod($classe, $metodo);
    $m->setAccessible(true);
    return $m->invokeArgs(null, $args);
}

function meu_como(int $uid): void
{
    $_SESSION['user_id'] = $uid;
}

$entrada = json_decode((string) stream_get_contents(STDIN), true);
$saida = [];
foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'campos_do_post':
            $saida[] = meu_campos_do_post($c['post']);
            break;
        case 'valida_resposta':
            $saida[] = meu_valida_resposta($c['campo'], $c['bruto']);
            break;
        case 'prazo_estado':
            $saida[] = ['hoje' => date('Y-m-d'), 'estado' => meu_prazo_estado($c['prazo'])];
            break;
        case 'data_extenso':
            $saida[] = meu_data_extenso((int) strtotime($c['dia'] . ' 12:00:00'));
            break;
        case 'assunto_resposta':
            $saida[] = meu_email_assunto_resposta($c['assunto']);
            break;
        case 'citar':
            $saida[] = meu_email_citar($c['msg']);
            break;
        case 'agenda_datas':
            // As duas contas de data do POST da agenda (agenda.php:39-46), linha a linha.
            $r = [];
            foreach ($c['casos'] as [$inicio, $lemb, $fim]) {
                $r[] = [
                    date('Y-m-d H:i:s', (int) strtotime($inicio) - $lemb * 60),
                    date('Y-m-d H:i:s', (int) strtotime($fim . ' +1 day')),
                ];
            }
            $saida[] = ['fuso' => date_default_timezone_get(), 'r' => $r];
            break;
        case 'cor':
            $saida[] = Core\Tokens::color((string) $c['valor'], '');
            break;
        case 'marcas':
            $saida[] = Core\Assistente::marcasSensiveis((string) $c['texto']);
            break;
        case 'custos':
            // Só preços e custos, por posição: os identificadores ficam aqui dentro.
            $lista = [];
            foreach (array_values(Core\Assistente::modelos()) as $i => $p) {
                $custos = [];
                foreach ($c['pares'] as [$in, $out]) {
                    $custos[] = meu_privado(Core\Assistente::class, 'custo',
                        [array_keys(Core\Assistente::modelos())[$i], (int) $in, (int) $out]);
                }
                $lista[] = ['entrada' => $p['entrada'], 'saida' => $p['saida'], 'custos' => $custos];
            }
            $saida[] = $lista;
            break;
        case 'mime':
            $m = Core\Mime::mensagem((string) base64_decode((string) $c['bruto64'], true));
            $saida[] = $m;
            break;
        case 'mime_data':
            // Revisão 2 (fid2-03): a data do cabeçalho pelo strtotime, no fuso do bootstrap.
            $saida[] = Core\Mime::mensagem('Date: ' . (string) $c['cru'] . "\r\n\r\nx")['data'];
            break;
        case 'html_texto':
            // Revisão 2 (fid2-06): o PCRE sem /u.
            $saida[] = Core\Mime::htmlParaTexto((string) $c['html']);
            break;
        case 'assunto_lista':
            // Revisão 2 (fid2-07): ImapCliente.php:159.
            $saida[] = Core\Mime::decodeCabecalho((string) $c['cru']) ?: '(sem assunto)';
            break;
        case 'bytes':
            // Revisão 2 (fid2-07): o tamanho do anexo (email.php:399).
            $saida[] = Core\HealthCheck::bytes((int) $c['n']);
            break;
        case 'eventos':
            meu_como((int) $c['user']);
            $saida[] = array_map(fn ($e) => (int) $e['id'], meu_eventos((string) $c['de'], (string) $c['ate']));
            break;
        case 'notas':
            meu_como((int) $c['user']);
            $saida[] = array_map(fn ($n) => (int) $n['id'], meu_notas((bool) $c['arquivadas']));
            break;
        case 'tarefas_abertas':
            meu_como((int) $c['user']);
            $saida[] = array_map(fn ($t) => (int) $t['id'], meu_tarefas_abertas());
            break;
        case 'solicitacoes':
            meu_como((int) $c['user']);
            $saida[] = array_map(fn ($s) => (int) $s['id'],
                meu_solicitacoes((string) $c['papel'], (bool) $c['fechadas']));
            break;
        case 'pendentes':
            meu_como((int) $c['user']);
            $saida[] = meu_solicitacoes_pendentes();
            break;
        case 'formulario':
            meu_como((int) $c['user']);
            $f = meu_formulario((int) $c['id'], (bool) $c['doDono']);
            $saida[] = $f === null ? null : [
                'id' => (int) $f['id'],
                'titulo' => $f['titulo'],
                'ativo' => (int) $f['ativo'],
                'campos' => array_map(fn ($x) => [
                    'id' => (int) $x['id'], 'rotulo' => $x['rotulo'], 'tipo' => $x['tipo'],
                    'opcoes' => $x['opcoes'], 'obrigatorio' => (int) $x['obrigatorio'], 'ordem' => (int) $x['ordem'],
                ], $f['campos']),
            ];
            break;
        case 'ia_resumo':
            $saida[] = Core\Assistente::resumoDoMes();
            break;
        case 'ia_saldo':
            $s = Core\Assistente::saldo();
            $saida[] = $s === PHP_INT_MAX ? null : $s;
            break;
        case 'ia_chave':
            // Só se a chave gravada abre com a APP_KEY do PHP e se é igual à esperada (nunca a devolve).
            $saida[] = ['abre' => Core\Assistente::temChave(), 'igual' => Core\Assistente::chave() === (string) $c['esperada']];
            break;
        case 'ia_cifrar':
            $saida[] = Core\MailSecret::hide((string) $c['claro']);
            break;
        default:
            throw new RuntimeException('consulta desconhecida: ' . $c['tipo']);
    }
}
echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
