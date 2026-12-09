<?php
/**
 * Expiration — model para a tabela `expirations`.
 */
class Expiration extends Model
{
    protected static string $table = 'rh_expirations';

    protected static array $fillable = [
        'employee_id', 'type', 'title', 'description',
        'issue_date', 'expiry_date', 'alert_days',
        'file_path', 'created_by',
    ];

    public static function upcoming(int $days = 30, int $limit = 10): array
    {
        $stmt = self::db()->prepare(
            "SELECT ex.*, e.full_name AS employee_name
             FROM rh_expirations ex
             JOIN rh_employees e ON ex.employee_id = e.id
             WHERE e.status = 'ativo'
               AND ex.expiry_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ? DAY)
             ORDER BY ex.expiry_date ASC
             LIMIT ?"
        );
        $stmt->bindValue(1, $days, PDO::PARAM_INT);
        $stmt->bindValue(2, $limit, PDO::PARAM_INT);
        $stmt->execute();
        return $stmt->fetchAll();
    }

    public static function expiredCount(): int
    {
        return (int)self::db()->query(
            "SELECT COUNT(*) FROM rh_expirations ex
             JOIN rh_employees e ON ex.employee_id = e.id
             WHERE ex.expiry_date < CURDATE() AND e.status = 'ativo'"
        )->fetchColumn();
    }

    /**
     * Distribuição por tipo (para gráfico do dashboard).
     */
    public static function countByType(): array
    {
        return self::db()->query(
            "SELECT type, COUNT(*) AS total
             FROM rh_expirations
             GROUP BY type
             ORDER BY total DESC"
        )->fetchAll();
    }

    /**
     * Vencimentos por mês de $from (inclusive) até $until (exclusive), datas
     * 'AAAA-MM-DD' (para o gráfico de linha do painel). A faixa vem de quem
     * monta os rótulos (Core\Datas::meses/faixa), para os dois baterem; antes
     * era CURDATE() + N meses do banco, que ia até o meio do 7º mês e não
     * acompanhava os rótulos.
     */
    public static function upcomingByMonth(string $from, string $until): array
    {
        $stmt = self::db()->prepare(
            "SELECT DATE_FORMAT(ex.expiry_date, '%Y-%m') AS ym,
                    COUNT(*) AS total
             FROM rh_expirations ex
             JOIN rh_employees e ON ex.employee_id = e.id
             WHERE e.status = 'ativo'
               AND ex.expiry_date >= ? AND ex.expiry_date < ?
             GROUP BY ym
             ORDER BY ym ASC"
        );
        $stmt->execute([$from, $until]);
        return $stmt->fetchAll();
    }
}
