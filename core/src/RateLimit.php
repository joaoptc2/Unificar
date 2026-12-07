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
 *    um login certo NÃO apaga mais as falhas do IP (ver record()). Calibrar
 *    depois de medir em produção (docs/correcoes-login-producao.md);
 *  - login_ip_exempt ([]): IPs ou redes (CIDR, IPv4 ou IPv6) sem o teto do IP
 *    — o limite por conta continua valendo para eles;
 *  - login_lockout_min (15): a janela, em minutos.
 */
final class RateLimit
{
    /** Padrão de security.login_max_attempts_ip (etapa 1: alto, para medir). */
    public const MAX_IP_PADRAO = 100;

    public static function isBlocked(string $identifier): bool
    {
        $max    = (int) Config::get('security.login_max_attempts', 5);
        $window = (int) Config::get('security.login_lockout_min', 15);

        $limites = [[$identifier, $max]];
        $ip = Audit::ip();
        if ($ip !== '' && !self::ipIsento($ip)) {
            $limites[] = [$ip, self::maxIp()];
        }

        foreach ($limites as [$key, $limite]) {
            if ($key === '') {
                continue;
            }
            $row = DB::queryOne(
                'SELECT COUNT(*) AS n FROM login_attempts
                 WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
                [$key, $window]
            );
            if ((int) ($row['n'] ?? 0) >= $limite) {
                return true;
            }
        }
        return false;
    }

    /**
     * Só a chave, sem o IP: limites que não são de login (a senha atual na
     * troca de senha). Mesma regra do app novo: 5 falhas em 15 minutos.
     */
    public static function keyBlocked(string $key): bool
    {
        $row = DB::queryOne(
            'SELECT COUNT(*) AS n FROM login_attempts
             WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
            [$key, (int) Config::get('security.login_lockout_min', 15)]
        );
        return (int) ($row['n'] ?? 0) >= (int) Config::get('security.login_max_attempts', 5);
    }

    /**
     * Uma linha só (sem a do IP): um palpite errado da senha atual não deve
     * contar contra o IP de um setor inteiro, e o acerto apaga só as falhas
     * desta chave. Mesma semântica do app novo (registrarSoChave).
     */
    public static function recordKey(string $key, bool $success): void
    {
        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$key, $success ? 1 : 0]);
        if ($success) {
            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$key]);
        }
    }

    public static function record(string $identifier, bool $success): void
    {
        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$identifier, $success ? 1 : 0]);
        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [Audit::ip(), $success ? 1 : 0]);
        if ($success) {
            // Só as linhas DESTA chave. Apagar também as do IP deixava quem tem
            // uma conta válida zerar, a cada login próprio, o contador do IP
            // usado para palpites contra as contas dos outros.
            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$identifier]);
        }
        // Limpeza oportunista
        if (random_int(1, 50) === 1) {
            DB::execute('DELETE FROM login_attempts WHERE attempted_at < DATE_SUB(NOW(), INTERVAL 2 DAY)');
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
