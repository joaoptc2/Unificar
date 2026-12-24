<?php
/**
 * Harness dos diferenciais do CHAT (docs/porte-chat.md §7.1): executa o código
 * PHP de verdade do módulo (modules/chat: Sanitize, Channel, Message, User e
 * os métodos dos controllers) e devolve o resultado em JSON, para o Vitest
 * comparar com o porte em TypeScript.
 *
 * As regras que o PHP escreve dentro de um método (a validação do emoji da
 * reação, a expressão dos tokens de menção) são executadas com as expressões
 * regulares LIDAS do próprio código-fonte do método (tokenizer do PHP): se o
 * PHP mudar a regra, o diferencial acusa.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * O banco vem de UNIFICAR_DB_NAME (o teste aponta a cópia que quer ler). Nada
 * aqui grava no banco.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

define('CHAT_PATH', $raiz . '/modules/chat');
require CHAT_PATH . '/app/helpers/Autoloader.php';

/** Um método privado (estático ou não) de uma classe do chat. */
function chat_privado(string $classe, string $metodo, array $args): mixed
{
    $m = new ReflectionMethod($classe, $metodo);
    $m->setAccessible(true);
    return $m->isStatic()
        ? $m->invokeArgs(null, $args)
        : $m->invokeArgs((new ReflectionClass($classe))->newInstanceWithoutConstructor(), $args);
}

/** As expressões regulares ('/.../') escritas no corpo de um método, na ordem do código. */
function chat_regexes_do_metodo(string $classe, string $metodo): array
{
    $m = new ReflectionMethod($classe, $metodo);
    $linhas = file((string) $m->getFileName());
    $trecho = implode('', array_slice($linhas, $m->getStartLine() - 1, $m->getEndLine() - $m->getStartLine() + 1));
    $saida = [];
    foreach (token_get_all('<?php ' . $trecho) as $t) {
        if (is_array($t) && $t[0] === T_CONSTANT_ENCAPSED_STRING) {
            $v = eval('return ' . $t[1] . ';');
            if (is_string($v) && strlen($v) > 2 && $v[0] === '/' && preg_match('#/[a-z]*$#', $v)) {
                $saida[] = $v;
            }
        }
    }
    return $saida;
}

/** Uma linha do banco com as chaves em ordem e os números como o PDO os devolve. */
function chat_linha(array $l, array $chaves): array
{
    $r = [];
    foreach ($chaves as $k) {
        $r[$k] = $l[$k] ?? null;
    }
    return $r;
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // ------------------------------------------------------------------
        // Regras puras
        // ------------------------------------------------------------------
        case 'saneado':
            $saida[] = array_map(static fn ($v): string => Sanitize::string($v), (array) $c['valores']);
            break;

        case 'conteudo':
            // sendMessage/editMessage: mb_substr(Sanitize::string(...), 0, 10000)
            $saida[] = array_map(static fn ($v): string => mb_substr(Sanitize::string($v), 0, 10000), (array) $c['valores']);
            break;

        case 'slug':
            $saida[] = array_map(static fn ($v): string => Sanitize::slug($v), (array) $c['valores']);
            break;

        case 'janelaEmTexto':
            $saida[] = array_map(
                static fn ($v): string => (string) chat_privado('ApiController', 'janelaEmTexto', [(int) $v]),
                (array) $c['valores']
            );
            break;

        case 'emojiValido':
            // toggleReaction (ApiController:336-347), com as regexes do próprio método.
            [$personalizado, $proibidos] = chat_regexes_do_metodo('ApiController', 'toggleReaction');
            $saida[] = array_map(static function ($v) use ($personalizado, $proibidos): array {
                $emoji    = mb_substr(Sanitize::string($v), 0, 50);
                $isCustom = (bool) preg_match($personalizado, $emoji);
                $isEmoji  = $emoji !== '' && mb_strlen($emoji) <= 12 && !preg_match($proibidos, $emoji);
                return ['emoji' => $emoji, 'valido' => $isCustom || $isEmoji];
            }, (array) $c['valores']);
            break;

        case 'tokensDeMencao':
            // processMentions (ApiController:783-797), com a regex do próprio método.
            [$regex] = chat_regexes_do_metodo('ApiController', 'processMentions');
            $saida[] = array_map(static function ($v) use ($regex): array {
                $content = (string) $v;
                if ($content === '' || !preg_match_all($regex, $content, $m)) {
                    return [];
                }
                $r = [];
                foreach (array_unique($m[1]) as $token) {
                    $r[] = ['token' => $token, 'chave' => mb_strtolower(rtrim($token, '.'))];
                }
                return $r;
            }, (array) $c['valores']);
            break;

        case 'pcre':
            // A versão do PCRE2 do PHP que roda o diferencial: o \w com /u
            // mudou no 10.43 (o PHP 8.4 tem o 10.44; o 8.3 local, o 10.42).
            $saida[] = PCRE_VERSION;
            break;

        case 'nomeDoEmoji':
            // addEmoji (AdminController:172-174)
            $saida[] = array_map(static function ($v): string {
                $raw  = trim(Sanitize::string($v), ": \t");
                $name = mb_substr(preg_replace('/[^a-z0-9_]+/', '_', mb_strtolower($raw)), 0, 50);
                return trim($name, '_');
            }, (array) $c['valores']);
            break;

        case 'tituloDoAviso':
            // O título que o PHP grava desde a U6 (correções urgentes de
            // 23/12/2026): todo aviso do chat passa por Notification::create
            // → \Core\Notifications::add → Notifications::caber().
            $saida[] = array_map(
                static fn ($v): string => \Core\Notifications::caber((string) $v, null, null, null, 'chat')['title'],
                (array) $c['valores']
            );
            break;

        case 'janelaDeExclusao':
            // Message::deleteWindowSeconds com o valor cru de settings
            $saida[] = array_map(static function ($v): int {
                $v = $v === null ? '60' : (string) $v;
                if ($v === '' || !ctype_digit($v)) {
                    return 60;
                }
                return max(0, min(86400, (int) $v));
            }, (array) $c['valores']);
            break;

        // ------------------------------------------------------------------
        // Leituras (os modelos do PHP sobre o banco apontado)
        // ------------------------------------------------------------------
        case 'canaisDaPessoa':
            $saida[] = array_map(static fn (array $l): array => [
                'id'               => (int) $l['id'],
                'nome'             => $l['name'],
                'tipo'             => $l['type'],
                'papel'            => $l['member_role'],
                'naoLidas'         => (int) $l['unread_count'],
                'ultimaMensagemEm' => $l['last_message_at'],
                'categoria'        => $l['category_name'],
                'favorito'         => (bool) $l['is_favorite'],
                'interlocutor'     => $l['partner_id'] !== null ? (int) $l['partner_id'] : null,
            ], Channel::userChannels((int) $c['usuario']));
            break;

        case 'naoLidas':
            $saida[] = (object) array_map('intval', Channel::unreadCounts((int) $c['usuario']));
            break;

        case 'mensagens':
            $saida[] = array_map(static fn (array $m): array => [
                'id'        => (int) $m['id'],
                'autorId'   => $m['user_id'] !== null ? (int) $m['user_id'] : null,
                'conteudo'  => $m['content'],
                'tipo'      => $m['type'],
                'respostas' => (int) $m['reply_count'],
                'fixada'    => (int) $m['is_pinned'] === 1,
                'editada'   => (int) $m['is_edited'] === 1,
                'anexos'    => array_map(static fn (array $a): int => (int) $a['id'], $m['attachments']),
                'reacoes'   => array_map(static fn (array $r): array => ['emoji' => $r['emoji'], 'quantos' => (int) $r['count']], $m['reactions']),
            ], Message::channelMessages((int) $c['canal'], (int) ($c['limite'] ?? 50), isset($c['antes']) ? (int) $c['antes'] : null));
            break;

        case 'thread':
            $saida[] = array_map(static fn (array $m): array => ['id' => (int) $m['id'], 'conteudo' => $m['content']], Message::threadReplies((int) $c['pai']));
            break;

        case 'busca':
            $saida[] = array_map(static fn (array $m): array => ['id' => (int) $m['id'], 'conteudo' => $m['content']], Message::search((string) $c['termo'], (int) $c['usuario'], (int) $c['limite']));
            break;

        case 'membros':
            $saida[] = array_map(static fn (array $m): array => ['id' => (int) $m['id'], 'papel' => $m['channel_role']], Channel::members((int) $c['canal']));
            break;

        case 'explorar':
            $saida[] = array_map(static fn (array $l): array => [
                'id'       => (int) $l['id'],
                'membros'  => (int) $l['member_count'],
                'participa' => (bool) $l['is_member'],
            ], Channel::publicChannelsFor((int) $c['usuario']));
            break;

        case 'fixadas':
            $saida[] = array_map(static fn (array $m): array => ['id' => (int) $m['id'], 'fixadaPorNome' => $m['pinned_by_name']], Message::pinnedMessages((int) $c['canal']));
            break;

        case 'pessoas':
            $saida[] = array_map(static fn (array $u): int => (int) $u['id'], User::search((string) $c['termo']));
            break;

        default:
            throw new RuntimeException('consulta desconhecida: ' . $c['tipo']);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
