<?php

declare(strict_types=1);

namespace Core;

/**
 * Notificações unificadas. Todos os módulos gravam e leem daqui
 * (tabela notifications, coluna module identifica a origem).
 */
final class Notifications
{
    /**
     * Tamanho das colunas de notifications (sql/schema.sql), em CARACTERES:
     * com utf8mb4, o VARCHAR do MariaDB conta caracteres, não bytes.
     */
    public const TAMANHOS = ['module' => 40, 'type' => 60, 'title' => 190, 'link' => 255];

    /** message é TEXT: 65 535 BYTES. */
    public const MENSAGEM_BYTES = 65535;

    public static function add(int $userId, string $title, ?string $message = null, ?string $link = null, ?string $type = null, ?string $module = null): void
    {
        $v = self::caber($title, $message, $link, $type, $module ?? (defined('MODULE_SLUG') ? MODULE_SLUG : null));
        DB::execute(
            'INSERT INTO notifications (user_id, module, type, title, message, link) VALUES (?, ?, ?, ?, ?, ?)',
            [$userId, $v['module'], $v['type'], $v['title'], $v['message'], $v['link']]
        );
    }

    /**
     * Os valores no tamanho das colunas (U6, correções urgentes da migração
     * total, docs/correcoes-legado.md). Com o modo estrito do MariaDB, um
     * título acima de 190 caracteres dava "Data too long" e derrubava quem
     * gravava: a rotina de vencimento de Documentos parava no meio, e uma
     * tela que notifica respondia 500. O que cabe passa IGUAL. O que não cabe:
     *  - título: cortado em 189 caracteres (pontos de código inteiros, pelas
     *    funções mb_*: nunca sobra um byte solto do UTF-8) mais "…", 190 no
     *    total. Uma sequência que junta vários pontos de código (emoji com
     *    ZWJ, bandeira, tom de pele, letra + acento combinante) pode ficar
     *    partida no corte: sai outro emoji ou a letra sem o acento;
     *  - mensagem: cortada nos primeiros 65 532 bytes, sem partir caractere,
     *    mais "…" (3 bytes);
     *  - link: não é gravado (NULL). Cortado, um endereço leva a outra
     *    página, ou a outro registro (id=1234 cortado vira id=12);
     *  - module e type: cortados (são nomes fixos do código).
     * Nada aqui loga: o título pode ter dado pessoal.
     *
     * @return array{title:string, message:?string, link:?string, type:?string, module:?string}
     */
    public static function caber(string $title, ?string $message, ?string $link, ?string $type, ?string $module): array
    {
        $t = self::TAMANHOS;
        if (mb_strlen($title, 'UTF-8') > $t['title']) {
            $title = mb_substr($title, 0, $t['title'] - 1, 'UTF-8') . '…';
        }
        if ($message !== null && strlen($message) > self::MENSAGEM_BYTES) {
            $message = mb_strcut($message, 0, self::MENSAGEM_BYTES - strlen('…'), 'UTF-8') . '…';
        }
        if ($link !== null && mb_strlen($link, 'UTF-8') > $t['link']) {
            $link = null;
        }
        if ($type !== null && mb_strlen($type, 'UTF-8') > $t['type']) {
            $type = mb_substr($type, 0, $t['type'], 'UTF-8');
        }
        if ($module !== null && mb_strlen($module, 'UTF-8') > $t['module']) {
            $module = mb_substr($module, 0, $t['module'], 'UTF-8');
        }
        return ['title' => $title, 'message' => $message, 'link' => $link, 'type' => $type, 'module' => $module];
    }

    public static function unreadCount(int $userId, ?string $module = null): int
    {
        $sql    = 'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL';
        $params = [$userId];
        if ($module !== null) {
            $sql .= ' AND module = ?';
            $params[] = $module;
        }
        $row = DB::queryOne($sql, $params);
        return (int) ($row['n'] ?? 0);
    }

    /** @return array<int, array<string, mixed>> */
    public static function latest(int $userId, int $limit = 15, ?string $module = null): array
    {
        $sql    = 'SELECT * FROM notifications WHERE user_id = ?';
        $params = [$userId];
        if ($module !== null) {
            $sql .= ' AND module = ?';
            $params[] = $module;
        }
        $sql .= ' ORDER BY created_at DESC, id DESC LIMIT ' . max(1, $limit);
        return DB::query($sql, $params);
    }

    /**
     * Intervalo (segundos) entre consultas do sino, por estado da aba.
     * Configurável em Administração > Configurações; os limites impedem
     * tanto o "tempo real" que derruba o servidor quanto o atraso de
     * minutos que gerou esta mudança.
     */
    public static function pollSeconds(bool $visivel = true): int
    {
        $chave = $visivel ? 'notifications.poll_active' : 'notifications.poll_idle';
        $padrao = $visivel ? 5 : 20;
        $v = (int) Settings::get($chave, (string) $padrao);
        return $visivel ? max(2, min(120, $v)) : max(10, min(600, $v ?: $padrao));
    }

    /**
     * Alimenta o sino: contagem não lida + as notificações mais recentes.
     * Com $sinceId > 0 devolve em 'novas' só o que chegou depois daquele id —
     * é o que permite avisar na hora sem reprocessar a lista inteira.
     *
     * @return array{count:int, last_id:int, items:array, novas:array}
     */
    public static function feed(int $userId, int $sinceId = 0, int $limit = 10): array
    {
        $items = self::latest($userId, $limit);
        $maior = 0;
        foreach ($items as $i) {
            $maior = max($maior, (int) $i['id']);
        }
        $novas = [];
        if ($sinceId > 0) {
            foreach ($items as $i) {
                if ((int) $i['id'] > $sinceId) {
                    $novas[] = $i;
                }
            }
        }
        return [
            'count'   => self::unreadCount($userId),
            'last_id' => $maior,
            'items'   => array_map(self::publicRow(...), $items),
            'novas'   => array_map(self::publicRow(...), $novas),
        ];
    }

    /** Só os campos que a tela usa — a linha crua não vai para o navegador. */
    private static function publicRow(array $r): array
    {
        // A data vai em ISO-8601 COM o fuso. "2026-09-15 17:52:00" sem fuso é
        // interpretado pelo navegador como hora local dele: num navegador em
        // UTC, uma notificação recém-criada aparecia como "há 3 h".
        $ts = strtotime((string) $r['created_at']) ?: time();

        return [
            'id'         => (int) $r['id'],
            'title'      => (string) $r['title'],
            'message'    => (string) ($r['message'] ?? ''),
            'link'       => (string) ($r['link'] ?? ''),
            'module'     => (string) ($r['module'] ?? ''),
            'type'       => (string) ($r['type'] ?? ''),
            'read'       => !empty($r['read_at']),
            'created_at' => date('c', $ts),
        ];
    }

    public static function markRead(int $userId, ?int $id = null): void
    {
        if ($id === null) {
            DB::execute('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [$userId]);
        } else {
            DB::execute('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND id = ?', [$userId, $id]);
        }
    }
}
