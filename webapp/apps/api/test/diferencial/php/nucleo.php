<?php
/**
 * Harness dos diferenciais dos SERVIÇOS DO NÚCLEO (docs/porte-nucleo.md §7.1):
 * executa o código PHP de verdade (core/src: Mailer, MailConfig, MailSecret,
 * MailTemplate, MailQueue, Cleanup, Notifications, Audit; e o Complaint do RH
 * para a notificação do canal) e devolve o resultado em JSON, para o Vitest
 * comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Diferente do harness.php, ESTE GRAVA no banco (a fila, a limpeza, as
 * notificações): os testes o rodam numa CÓPIA do banco de testes, feita do
 * mesmo estado da cópia do Node, e apagam a cópia no fim. O config vem de
 * UNIFICAR_CONFIG (o de teste, ou um que parte dele com a pasta de dados e a
 * de backup do teste).
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

use Core\Audit;
use Core\Cleanup;
use Core\MailConfig;
use Core\Mailer;
use Core\MailQueue;
use Core\MailSecret;
use Core\MailTemplate;
use Core\Notifications;

/** Um método privado estático (o encodeHeader do Mailer). */
function nucleo_privado(string $classe, string $metodo, array $args): mixed
{
    $m = new ReflectionMethod($classe, $metodo);
    $m->setAccessible(true);
    return $m->invokeArgs(null, $args);
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'emailValido':
            $saida[] = array_map(static fn ($v): bool => filter_var((string) $v, FILTER_VALIDATE_EMAIL) !== false, (array) $c['valores']);
            break;

        case 'ehEmail':
            $saida[] = array_map(static fn ($v): bool => MailConfig::isEmail((string) $v), (array) $c['valores']);
            break;

        case 'limpar':
            $saida[] = array_map(static fn ($v): string => MailConfig::clean((string) $v), (array) $c['valores']);
            break;

        case 'redact':
            $saida[] = array_map(static fn ($v): string => MailConfig::redact((string) $v), (array) $c['valores']);
            break;

        case 'cifrar':
            $saida[] = array_map(static fn ($v): string => MailSecret::hide((string) $v), (array) $c['valores']);
            break;

        case 'revelar':
            $saida[] = array_map(static fn ($v): string => base64_encode(MailSecret::reveal((string) $v)), (array) $c['valores']);
            break;

        case 'ilegivel':
            $saida[] = array_map(static fn ($v): bool => MailSecret::unreadable((string) $v), (array) $c['valores']);
            break;

        case 'htmlParaTexto':
            $saida[] = array_map(static fn ($v): string => Mailer::htmlParaTexto((string) $v), (array) $c['valores']);
            break;

        case 'codificarCabecalho':
            $saida[] = array_map(static fn ($v): string => (string) nucleo_privado(Mailer::class, 'encodeHeader', [(string) $v]), (array) $c['valores']);
            break;

        case 'normalizarCasca':
            $saida[] = array_map(static fn ($par): string => MailTemplate::normalize((string) $par[0], (string) $par[1]), (array) $c['pares']);
            break;

        case 'casca':
            $saida[] = MailTemplate::wrap((string) $c['assunto'], (string) $c['corpo'], (array) ($c['opcoes'] ?? []));
            break;

        case 'configEmail':
            $saida[] = [
                'campos' => MailConfig::all(),
                'senha' => MailConfig::password(),
                'remetente' => MailConfig::from(),
                'nome' => MailConfig::fromName(),
                'ilegivel' => MailConfig::passwordUnreadable(),
            ];
            break;

        case 'enviar':
            // fallback desligado: o caminho mail() não existe no Node (XN7).
            $r = Mailer::sendDetailed((string) $c['para'], (string) $c['assunto'], (string) $c['html'],
                array_merge(['transcript' => true, 'fallback' => false], (array) ($c['opcoes'] ?? [])));
            $saida[] = [
                'ok' => $r['ok'],
                'path' => $r['path'],
                'code' => $r['code'],
                'error' => $r['error'],
                'steps' => array_keys($r['steps']),
                'transcript' => $r['transcript'],
            ];
            break;

        case 'enfileirar':
            $saida[] = MailQueue::enqueue((string) $c['para'], (string) $c['assunto'], (string) $c['html'],
                $c['modulo'] ?? null, $c['refTipo'] ?? null, isset($c['refId']) ? (int) $c['refId'] : null,
                $c['nomePara'] ?? null);
            break;

        case 'enfileirarVarios':
            $saida[] = MailQueue::enqueueMany((array) $c['destinatarios'], (string) $c['assunto'], (string) $c['html'],
                $c['modulo'] ?? null, $c['refTipo'] ?? null, isset($c['refId']) ? (int) $c['refId'] : null);
            break;

        case 'enfileirarTeste':
            $saida[] = MailQueue::enqueueTest((string) $c['para'], (string) $c['assunto'], (string) $c['html']);
            break;

        case 'processarFila':
            $saida[] = MailQueue::process((int) $c['limite']);
            break;

        case 'estatisticaFila':
            $saida[] = MailQueue::stats();
            break;

        case 'reenfileirarFalhas':
            $saida[] = MailQueue::retryFailed();
            break;

        case 'limpeza':
            $r = Cleanup::run((bool) $c['simular']);
            unset($r['ms']);
            $saida[] = $r;
            break;

        case 'prazosLimpeza':
            $saida[] = Cleanup::all();
            break;

        case 'notificacoes':
            $u = (int) $c['usuario'];
            $saida[] = [
                'naoLidas' => Notifications::unreadCount($u),
                'naoLidasDoModulo' => isset($c['modulo']) ? Notifications::unreadCount($u, (string) $c['modulo']) : null,
                'ultimas10' => array_map(static fn ($r) => (int) $r['id'], Notifications::latest($u, 10)),
                'ultimas200' => array_map(static fn ($r) => (int) $r['id'], Notifications::latest($u, 200)),
                'feeds' => array_map(static fn ($since) => Notifications::feed($u, (int) $since, 10), (array) ($c['desde'] ?? [0])),
                'intervalos' => ['ativo' => Notifications::pollSeconds(true), 'oculto' => Notifications::pollSeconds(false)],
            ];
            break;

        case 'notificar':
            foreach ((array) $c['destinatarios'] as $u) {
                Notifications::add((int) $u, (string) $c['titulo'], $c['mensagem'] ?? null, $c['link'] ?? null,
                    $c['tipoNotificacao'] ?? null, (string) $c['modulo']);
            }
            $saida[] = true;
            break;

        case 'notificarComissao':
            require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
            Autoloader::register();
            Complaint::notifyCommittee((int) $c['id'], (string) $c['protocolo'], (string) $c['categoria']);
            $saida[] = true;
            break;

        case 'auditar':
            Audit::log((string) $c['acao'], $c['entidade'] ?? null, $c['entidadeId'] ?? null, $c['detalhes'] ?? null,
                isset($c['usuario']) ? (int) $c['usuario'] : null, $c['modulo'] ?? null);
            $saida[] = true;
            break;

        case 'parseStr':
            $saida[] = array_map(static function ($q) {
                parse_str((string) $q, $r);
                return $r;
            }, (array) $c['valores']);
            break;

        case 'filtroInteiro':
            $saida[] = array_map(static function ($v) {
                $r = filter_var($v, FILTER_VALIDATE_INT);
                return $r === false ? null : $r;
            }, (array) $c['valores']);
            break;

        case 'inteiro':
            $saida[] = array_map(static fn ($v): int => (int) $v, (array) $c['valores']);
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
