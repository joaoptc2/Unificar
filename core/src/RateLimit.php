<?php

declare(strict_types=1);

namespace Core;

/**
 * Proteção de força bruta no login (tabela login_attempts).
 *
 * Chaves: a conta ('conta:<id>', ou 'login:<texto digitado>' quando o texto
 * não casa com nenhuma conta — ver Auth::attempt e Auth::chaveDoTexto), o IP,
 * o 2º fator ('2fa:<id>') e a senha atual na troca de senha ('senha:<id>').
 * Todas as chaves têm prefixo fixo escolhido pelo sistema (o IP vem de
 * Audit::ip, validado): nada que a pessoa digita vira, nem pela collation da
 * tabela, a chave de outra. O app novo (TS) usa a mesma tabela e as mesmas
 * chaves: alternar entre as duas telas não dobra os palpites.
 *
 * Limites (security.* do config.php):
 *  - login_max_attempts (5): falhas por chave na janela;
 *  - login_max_attempts_ip (100): falhas por IP na janela. Teto próprio, bem
 *    mais alto: o hospital inteiro sai para a internet por um IP só (NAT), e
 *    um login certo NÃO apaga mais as falhas do IP (ver sucesso()). Calibrar
 *    depois de medir em produção (docs/correcoes-login-producao.md);
 *  - login_ip_exempt ([]): IPs ou redes (CIDR, IPv4 ou IPv6) sem o teto do IP
 *    — o limite por conta continua valendo para eles;
 *  - login_lockout_min (15): a janela, em minutos.
 *
 * O login, o 2º fator e a troca de senha usam reservar(): a falha é gravada
 * ANTES de conferir a senha e a contagem vem depois, já com ela.
 */
final class RateLimit
{
    /** Padrão de security.login_max_attempts_ip (etapa 1: alto, para medir). */
    public const MAX_IP_PADRAO = 100;

    /**
     * Reserva uma tentativa antes de conferir a senha (ou o código): grava a
     * falha — uma linha por chave e, com $comIp, uma do IP — e só então
     * conta, já com ela. Antes a ordem era contar (isBlocked), conferir
     * (bcrypt, Moodle) e gravar (record), métodos que saíram em 08/12/2026:
     * requisições simultâneas liam a mesma contagem e passavam todas — 30
     * senhas erradas em paralelo contra uma conta tiveram 17 conferidas, com
     * o limite de 5. Contando depois do
     * INSERT, a 6ª requisição vê pelo menos 6 linhas, seja qual for a ordem
     * em que chegam. O app novo (LimiteLogin.reservar) faz igual.
     *
     * Bloqueada (alguma chave passou de login_max_attempts, ou o IP não
     * isento passou do teto do IP), a reserva é desfeita na hora: a recusa por
     * bloqueio continua sem contar. Depois, a tentativa errada deixa as linhas
     * como estão (elas já são a falha); a certa chama sucesso().
     *
     * 'falhas' traz, por chave, as falhas na janela contando esta (a trava de
     * 3 da conta de primeiro acesso usa: mais de 3 = já havia 3).
     *
     * @param list<string> $chaves
     * @return array{ids: list<int>, ip_id: int|null, falhas: array<string, int>, bloqueado: bool}
     */
    public static function reservar(array $chaves, bool $comIp = true): array
    {
        $max    = (int) Config::get('security.login_max_attempts', 5);
        $window = (int) Config::get('security.login_lockout_min', 15);
        $chaves = array_values(array_unique(array_filter($chaves, static fn ($c) => $c !== '')));

        $ids = [];
        foreach ($chaves as $chave) {
            DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, 0)', [$chave]);
            $ids[] = DB::lastId();
        }
        $ip   = $comIp ? Audit::ip() : '';
        $ipId = null;
        if ($comIp) {
            // Como sempre foi: a linha do IP é gravada mesmo sem IP (texto
            // vazio, que nenhuma contagem lê).
            DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, 0)', [$ip]);
            $ipId = DB::lastId();
        }

        $falhas    = [];
        $bloqueado = false;
        foreach ($chaves as $chave) {
            $falhas[$chave] = self::falhasNaJanela($chave, $window);
            $bloqueado      = $bloqueado || $falhas[$chave] > $max;
        }
        if ($ip !== '' && !self::ipIsento($ip) && self::falhasNaJanela($ip, $window) > self::maxIp()) {
            $bloqueado = true;
        }

        $reserva = ['ids' => $ids, 'ip_id' => $ipId, 'falhas' => $falhas, 'bloqueado' => $bloqueado];
        if ($bloqueado) {
            self::desfazer($reserva);
        }
        if (random_int(1, 50) === 1) {
            DB::execute('DELETE FROM login_attempts WHERE attempted_at < DATE_SUB(NOW(), INTERVAL 2 DAY)');
        }
        return $reserva;
    }

    /**
     * Tentativa certa: a linha do IP vira sucesso e TODAS as linhas da chave
     * da conta em que a pessoa entrou somem (o acerto zera as falhas dela);
     * as linhas provisórias das outras chaves da reserva saem também (não
     * houve falha). As falhas do IP ficam: apagá-las deixava quem tem uma
     * conta válida zerar, a cada login próprio, o contador do IP usado para
     * palpites contra as contas dos outros (L3).
     *
     * @param array{ids: list<int>, ip_id: int|null} $reserva
     */
    public static function sucesso(array $reserva, string $chaveDaConta): void
    {
        // A falha provisória do IP sai e entra uma linha de sucesso (DELETE +
        // INSERT, sem UPDATE: o usuário do banco do app novo, que divide a
        // tabela, só tem SELECT, INSERT e DELETE em login_attempts).
        self::desfazer($reserva);
        if ($reserva['ip_id'] !== null) {
            DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, 1)', [Audit::ip()]);
        }
        DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$chaveDaConta]);
    }

    /**
     * Apaga as linhas da reserva (chaves e IP): a tentativa não conta. Usado
     * no bloqueio e quando a senha atual confere mas a troca é recusada por
     * outro motivo (nova senha curta, confirmação diferente).
     *
     * @param array{ids: list<int>, ip_id: int|null} $reserva
     */
    public static function desfazer(array $reserva): void
    {
        self::apagarIds([...$reserva['ids'], ...($reserva['ip_id'] !== null ? [$reserva['ip_id']] : [])]);
    }

    /** @param list<int> $ids */
    private static function apagarIds(array $ids): void
    {
        if ($ids !== []) {
            DB::execute(
                'DELETE FROM login_attempts WHERE id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ')',
                $ids
            );
        }
    }

    private static function falhasNaJanela(string $identifier, int $window): int
    {
        $row = DB::queryOne(
            'SELECT COUNT(*) AS n FROM login_attempts
             WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
            [$identifier, $window]
        );
        return (int) ($row['n'] ?? 0);
    }

    /**
     * Uma linha só (sem a do IP), para a troca de senha concluída: o acerto
     * apaga as falhas da chave "senha:<id>". Mesma semântica do app novo
     * (registrarSoChave).
     */
    public static function recordKey(string $key, bool $success): void
    {
        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$key, $success ? 1 : 0]);
        if ($success) {
            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$key]);
        }
    }

    /** security.login_max_attempts_ip; valor ausente, zero ou negativo vale o padrão. */
    public static function maxIp(): int
    {
        $max = (int) Config::get('security.login_max_attempts_ip', self::MAX_IP_PADRAO);
        return $max >= 1 ? $max : self::MAX_IP_PADRAO;
    }

    /**
     * O IP está em security.login_ip_exempt? Aceita lista (array) ou texto
     * separado por vírgulas; cada item é um IP ou uma rede CIDR (IPv4/IPv6).
     * Item inválido é ignorado (nunca isenta tudo por engano).
     */
    public static function ipIsento(string $ip): bool
    {
        $lista = Config::get('security.login_ip_exempt', []);
        if (is_string($lista)) {
            $lista = explode(',', $lista);
        }
        foreach ((array) $lista as $rede) {
            if (is_string($rede) && self::ipNaRede($ip, $rede)) {
                return true;
            }
        }
        return false;
    }

    /** $ip pertence a $rede ("10.0.0.0/8", "2001:db8::/32" ou um IP só)? */
    public static function ipNaRede(string $ip, string $rede): bool
    {
        $rede = trim($rede);
        if ($rede === '') {
            return false;
        }
        $partes = explode('/', $rede, 2);
        $ipBin = self::ipBinario($ip);
        $redeBin = self::ipBinario($partes[0]);
        if ($ipBin === null || $redeBin === null || strlen($ipBin) !== strlen($redeBin)) {
            return false;
        }
        $total = strlen($ipBin) * 8;
        if (!isset($partes[1])) {
            $bits = $total;
        } elseif (preg_match('/^\d{1,3}$/', $partes[1]) === 1 && (int) $partes[1] <= $total) {
            $bits = (int) $partes[1];
        } else {
            return false;
        }
        $bytes = intdiv($bits, 8);
        if (strncmp($ipBin, $redeBin, $bytes) !== 0) {
            return false;
        }
        $resto = $bits % 8;
        if ($resto === 0) {
            return true;
        }
        $mascara = (0xFF << (8 - $resto)) & 0xFF;
        return (ord($ipBin[$bytes]) & $mascara) === (ord($redeBin[$bytes]) & $mascara);
    }

    /** inet_pton, com o IPv4 mapeado em IPv6 (::ffff:10.0.0.1) lido como IPv4. */
    private static function ipBinario(string $ip): ?string
    {
        $ip = trim($ip);
        if (stripos($ip, '::ffff:') === 0 && str_contains($ip, '.')) {
            $ip = substr($ip, 7);
        }
        if (filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return null;
        }
        $bin = inet_pton($ip);
        return $bin === false ? null : $bin;
    }
}
