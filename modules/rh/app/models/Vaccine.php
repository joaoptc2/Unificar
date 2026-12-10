<?php
/**
 * Vaccine — catálogo de vacinas e o MOTOR DE STATUS por funcionário.
 *
 * O status de cada vacina para cada funcionário é CALCULADO a partir dos
 * registros (doses, dispensa, sorologia, esquema anterior) e das regras do
 * catálogo (doses_total, booster_months, next_dose_days, calendário por dose,
 * sorologia associada) — nunca digitado:
 *
 *   nao_aplica       dispensa registrada (contraindicação, imune, não se aplica)
 *                    ou vacina que só vale para alguns (applies_to_all=0) sem registro;
 *   pendente         nenhuma dose registrada e a vacina vale para todos (ou só o
 *                    "esquema anterior completo" sem a data do último reforço);
 *   incompleta       faltam doses do esquema (mostra quando a próxima vence) ou,
 *                    na vacina com sorologia obrigatória, falta a sorologia
 *                    pós-vacinal (serology_due, nunca "próxima dose");
 *   vencida          esquema completo mas o reforço passou (valid_until < hoje);
 *   vencendo         reforço vence em até ALERT_DAYS dias;
 *   em_dia           completa e válida (ou sem reforço previsto);
 *   nao_respondedor  sorologia obrigatória não reagente depois de 2 esquemas
 *                    completos: suscetível, não pede mais dose.
 *
 * Sorologia só conta na vacina que tem "Sorologia associada" no catálogo
 * (hepatite B, varicela, hepatite A no seed): reagente = em_dia mesmo sem as
 * doses; não reagente mantém a cobrança. Itens D2, D6, V1, V2, V7, V8, V10,
 * V13 e V14 de docs/analise-comportamentos-legado.md.
 */
class Vaccine extends Model
{
    protected static string $table = 'rh_vaccines';
    protected static array $fillable = ['key','name','category','target','doses_total','schedule','next_dose_days',
        'dose_schedule_days','dose_min_gap_days','dose_min_from_first_days',
        'booster_months','validity_rule','serology','serology_required','applies_to_all','notes','sources','active','sort_order'];

    public const ALERT_DAYS = 60;
    public const ALERT_DAYS_LONG = 180;

    /**
     * Tolerância antes do intervalo mínimo (V10): uma dose aplicada até 4 dias
     * antes do mínimo ainda vale; 5 dias ou mais antes, não conta e precisa
     * ser repetida (CDC/ACIP, "General Best Practice Guidelines — Timing and
     * Spacing of Immunobiologics"; decisão 24 do relatório).
     */
    public const MIN_INTERVAL_GRACE_DAYS = 4;

    /** Sorologia pós-vacinal obrigatória (V7): colher a partir de 30 dias após a última dose (janela de 30 a 60 dias). */
    public const SEROLOGY_AFTER_DAYS = 30;

    /** Rótulo do registro "esquema anterior completo, comprovado sem datas" (V13). */
    public const PRIOR_SCHEME_LABEL = 'Esquema anterior completo (sem datas)';

    public const CATEGORIES = [
        'obrigatoria' => 'Obrigatória (NR-32 / PNI)',
        'pni_rotina'  => 'Calendário nacional (PNI)',
        'recomendada' => 'Recomendada (SBIm / ocupacional)',
    ];

    public const STATUS_LABELS = [
        'em_dia'     => 'Em dia',
        'vencendo'   => 'Vencendo',
        'vencida'    => 'Vencida',
        'incompleta' => 'Esquema incompleto',
        'pendente'   => 'Pendente',
        'nao_aplica' => 'Não se aplica',
        'nao_respondedor' => 'Não respondedor (suscetível)',
    ];

    public static function badge(string $status): string
    {
        return match ($status) {
            'em_dia'     => 'bg-success',
            'vencendo'   => 'bg-warning text-dark',
            'vencida'    => 'bg-danger',
            'incompleta' => 'bg-info text-dark',
            'pendente'   => 'bg-secondary',
            'nao_respondedor' => 'bg-dark',
            default      => 'bg-light text-muted border',
        };
    }

    public static function categoryBadge(string $cat): string
    {
        return match ($cat) {
            'obrigatoria' => 'bg-danger',
            'pni_rotina'  => 'bg-primary',
            default       => 'bg-light text-dark border',
        };
    }

    /** Catálogo (ativas por padrão), na ordem de exibição. */
    public static function catalog(bool $onlyActive = true): array
    {
        $sql = 'SELECT * FROM rh_vaccines' . ($onlyActive ? ' WHERE active = 1' : '') . ' ORDER BY sort_order, name';
        return self::db()->query($sql)->fetchAll();
    }

    /** Registros (doses/dispensa/sorologia) de um funcionário, por vacina. */
    public static function recordsOf(int $employeeId): array
    {
        $stmt = self::db()->prepare(
            'SELECT r.*, u.name AS created_by_name, v.name AS vaccine_name
             FROM rh_employee_vaccines r
             JOIN rh_vaccines v ON v.id = r.vaccine_id
             LEFT JOIN users u ON u.id = r.created_by
             WHERE r.employee_id = ?
             ORDER BY r.applied_at, r.id'
        );
        $stmt->execute([$employeeId]);
        $map = [];
        foreach ($stmt->fetchAll() as $r) {
            $map[(int) $r['vaccine_id']][] = $r;
        }
        return $map;
    }

    /** Registros de vários funcionários de uma vez (painel/cron), agrupados. */
    public static function recordsOfMany(array $employeeIds): array
    {
        $employeeIds = array_values(array_filter(array_map('intval', $employeeIds)));
        if ($employeeIds === []) {
            return [];
        }
        $in = implode(',', array_fill(0, count($employeeIds), '?'));
        $stmt = self::db()->prepare(
            "SELECT * FROM rh_employee_vaccines WHERE employee_id IN ($in) ORDER BY applied_at, id"
        );
        $stmt->execute($employeeIds);
        $map = [];
        foreach ($stmt->fetchAll() as $r) {
            $map[(int) $r['employee_id']][(int) $r['vaccine_id']][] = $r;
        }
        return $map;
    }

    /**
     * Validade de uma dose segundo o catálogo: só a dose que COMPLETA o
     * esquema (ou um reforço) ganha valid_until = aplicação + booster_months
     * (meses de CALENDÁRIO, presos ao último dia do mês: D2).
     * Doses intermediárias ganham o prazo da próxima dose (next_dose_days).
     * Devolve [valid_until, next_due]. Data que não é 'Y-m-d' de calendário
     * real (vazia, 0000-00-00, 2027-02-30, com hora) → [null, null] (D6).
     */
    public static function computeDates(array $vaccine, int $doseNumber, string $appliedAt): array
    {
        if (self::parseDate($appliedAt) === null) {
            return [null, null];
        }
        $total = max(1, (int) $vaccine['doses_total']);
        if ($doseNumber < $total) {
            $days = (int) ($vaccine['next_dose_days'] ?? 0);
            return [null, $days > 0 ? self::addDays($appliedAt, $days) : null];
        }
        $months = (int) ($vaccine['booster_months'] ?? 0);
        return [$months > 0 ? self::addMonths($appliedAt, $months) : null, null];
    }

    /**
     * Avalia UMA vacina para um funcionário a partir dos registros dela.
     * Devolve um array com status, doses, última dose, validade, próxima
     * dose e os próprios registros; quando for o caso, também 'note',
     * 'invalid_doses' (V10), 'serology_due' (V7) e 'prior_scheme' (V13).
     */
    public static function evaluate(array $vaccine, array $records): array
    {
        $hoje = date('Y-m-d');
        $limiteAlerta = date('Y-m-d', strtotime('+' . self::ALERT_DAYS . ' days'));
        $total = max(1, (int) $vaccine['doses_total']);

        // Sorologia só conta para vacina que tem sorologia associada no
        // catálogo (V8): em influenza, COVID-19, dT etc. um "reagente" não diz
        // nada sobre a dose do ano/do reforço. Sorologia OBRIGATÓRIA (V7:
        // anti-HBs do trabalhador da saúde) só vale onde há sorologia e em
        // vacina sem reforço (com reforço, quem decide é a validade).
        $usaSorologia = trim((string) ($vaccine['serology'] ?? '')) !== '';
        $exigeSorologia = $usaSorologia && (int) ($vaccine['serology_required'] ?? 0) === 1
            && (int) ($vaccine['booster_months'] ?? 0) === 0;

        // Só registros VERIFICADOS contam para o status: um comprovante que o
        // funcionário acabou de enviar aparece como "aguardando validação",
        // não como "em dia" — senão a validação do RH seria cosmética.
        $doses = []; $dispensa = null; $sorologia = null; $sorologias = []; $previo = null;
        foreach ($records as $r) {
            if ((int) ($r['verified'] ?? 1) !== 1) { continue; }
            if ($r['kind'] === 'dose')               { $doses[] = $r; }
            elseif ($r['kind'] === 'dispensa')       { $dispensa = $r; }
            elseif ($r['kind'] === 'sorologia')      { if ($usaSorologia) { $sorologia = $r; $sorologias[] = $r; } } // a mais recente vence (ordem por data)
            elseif ($r['kind'] === 'esquema_previo') { $previo = $r; }
        }
        // Dose do esquema inicial aplicada antes do intervalo mínimo não conta
        // (V10). Com o esquema anterior registrado (V13), as doses são reforços.
        [$doses, $invalidas] = $previo ? [$doses, []] : self::splitByMinInterval($vaccine, $doses);

        // Com sorologia obrigatória, uma sorologia não reagente depois do 1º
        // esquema completo abre o 2º esquema: o alvo passa a 2 × doses_total
        // e a próxima dose segue o calendário do 2º esquema (V7). As doses do
        // 2º esquema passam pela mesma conferência do intervalo mínimo, com as
        // posições contadas desde o início dele (antes, qualquer espaçamento
        // valia — e 3 doses em 10 dias levavam a "não respondedor", V14).
        $inicioSegundo = $exigeSorologia ? self::secondSeriesStart($sorologias, $doses, $total, $previo !== null) : null;
        if ($inicioSegundo !== null) {
            $doSegundo = array_filter($doses, fn ($d) => (string) $d['applied_at'] > $inicioSegundo);
            $foraSegundo = self::foraDoIntervaloMinimo($vaccine, $doSegundo);
            if ($foraSegundo !== []) {
                $invalidas = array_merge($invalidas, array_values(array_intersect_key($doses, array_flip($foraSegundo))));
                $doses = array_values(array_diff_key($doses, array_flip($foraSegundo)));
            }
        }
        $ultima = $doses ? $doses[count($doses) - 1] : null;

        $out = [
            'vaccine'    => $vaccine,
            'records'    => $records,
            'doses'      => count($doses),
            'doses_total'=> $total,
            'last'       => $ultima,
            'valid_until'=> $ultima['valid_until'] ?? null,
            'next_due'   => null,
            'status'     => 'pendente',
            'unverified' => count(array_filter($records, fn ($r) => (int) $r['verified'] === 0)),
            'serology'   => $sorologia,
            'inactive'   => (int) ($vaccine['active'] ?? 1) === 0,
        ];
        if ($invalidas) {
            $out['invalid_doses'] = $invalidas;
        }
        if ($previo) {
            $out['prior_scheme'] = $previo;
        }

        if ($dispensa) {
            $out['status'] = 'nao_aplica';
            return $out;
        }
        if ($sorologia && strtolower((string) $sorologia['result']) === 'reagente') {
            $out['status'] = 'em_dia';
            return $out;
        }
        if ($invalidas) {
            self::addNote($out, count($invalidas) . ' dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser repetida(s).');
        }
        // O registro "esquema anterior completo" vale as doses do esquema.
        $contadas = count($doses) + ($previo ? $total : 0);

        $serie = $inicioSegundo === null ? $doses
            : array_values(array_filter($doses, fn ($d) => (string) $d['applied_at'] > $inicioSegundo));
        // 2º esquema já começado e ainda incompleto: uma nova sorologia não
        // reagente no meio dele (ex.: depois de 1 dose extra) não manda
        // "refazer o esquema" — segue o 2º esquema, abaixo.
        $segundoEmCurso = $inicioSegundo !== null && $serie !== [] && $contadas < 2 * $total;

        // Sorologia NÃO reagente depois da última dose = não respondedor:
        // continua cobrando (dose extra + nova sorologia), nunca "em dia".
        // Com sorologia obrigatória, depois de 2 esquemas completos a pessoa é
        // NÃO RESPONDEDORA (V14): suscetível, não se pede mais dose.
        if ($sorologia && strtolower((string) $sorologia['result']) === 'nao_reagente' && !$segundoEmCurso
            && (!$ultima || (string) $sorologia['applied_at'] >= (string) $ultima['applied_at'])) {
            if ($exigeSorologia && $contadas >= 2 * $total) {
                $out['status'] = 'nao_respondedor';
                self::addNote($out, 'Não respondedor: sorologia não reagente depois de 2 esquemas completos. Suscetível — não aplicar mais doses; '
                    . 'em acidente com material biológico, seguir a conduta pós-exposição.');
                return $out;
            }
            $out['status'] = 'incompleta';
            // Data inválida da sorologia (0000-00-00) não inventa data (D6).
            $out['next_due'] = self::shiftDays((string) $sorologia['applied_at'], (int) ($vaccine['next_dose_days'] ?: 30));
            self::addNote($out, $exigeSorologia
                ? 'Sorologia não reagente: ' . ($contadas > 0 ? 'refazer' : 'fazer') . ' o esquema (' . $total . ' doses) e repetir a sorologia ao final.'
                : 'Sorologia não reagente: dose extra e nova sorologia.');
            return $out;
        }
        if (!$doses && !$previo) {
            // Vacina inativada no catálogo não gera pendência; fica só como histórico.
            $out['status'] = ((int) $vaccine['applies_to_all'] === 1 && !$out['inactive']) ? 'pendente' : 'nao_aplica';
            return $out;
        }

        $alvo = $inicioSegundo === null ? $total : 2 * $total;

        // Reforço/anual: cada dose recomeça a contagem — a última decide.
        // "Completa" é contar as doses: um número de dose digitado à mão não
        // encerra o esquema sozinho (uma 2ª dose avulsa não é esquema de 2).
        $months = (int) ($vaccine['booster_months'] ?? 0);
        $completa = $contadas >= $alvo;

        if (!$completa && !$previo && $ultima && (int) ($ultima['dose_number'] ?? 0) > count($doses) + count($invalidas)) {
            self::addNote($out, 'Dose registrada como ' . (int) $ultima['dose_number'] . 'ª sem as anteriores: '
                . 'registre as doses anteriores do comprovante (só doses comprovadas contam).');
        }
        if ($inicioSegundo !== null && !$completa) {
            self::addNote($out, 'Sorologia não reagente após o esquema: complete o 2º esquema (' . count($serie) . ' de ' . $total
                . ' doses) e repita a sorologia ao final.');
        }
        if (!$completa && $months === 0) {
            // Próxima dose pela CONTAGEM (V2: uma dose avulsa digitada como
            // "3ª" não encerra o esquema e também não apaga a data da próxima)
            // e pelo calendário por dose do catálogo, quando houver (V1).
            $out['status'] = 'incompleta';
            $out['next_due'] = self::nextDoseDue($vaccine, $serie, $invalidas, $ultima);
            return $out;
        }
        if (!$completa && $months > 0) {
            // Esquema inicial de várias doses com reforço depois (ex.: dT):
            // ainda incompleto.
            $out['status'] = 'incompleta';
            $out['next_due'] = self::nextDoseDue($vaccine, $serie, $invalidas, $ultima);
            return $out;
        }

        // Esquema completo na vacina de sorologia OBRIGATÓRIA (V7): só fica
        // "em dia" com a sorologia reagente (que já saiu acima). A data da
        // sorologia vai num campo próprio, nunca em "próxima dose".
        if ($exigeSorologia && $months === 0) {
            $out['status'] = 'incompleta';
            $out['valid_until'] = $ultima ? ($ultima['valid_until'] ?: null) : null;
            // Conta da dose MAIS RECENTE (não da última da lista, que pode
            // vir fora de ordem); sem dose com data válida, sem data.
            $datas = self::validDates($doses);
            $out['serology_due'] = $datas ? self::shiftDays(max($datas), self::SEROLOGY_AFTER_DAYS) : null;
            self::addNote($out, 'Esquema completo: falta a sorologia pós-vacinal' . ($inicioSegundo !== null ? ' do 2º esquema' : '')
                . ' — ' . rtrim(trim((string) $vaccine['serology']), '.') . '.');
            return $out;
        }

        // Esquema anterior completo (V13) sem nenhuma dose registrada, numa
        // vacina com reforço: não dá para saber quando vence — cobra a data do
        // último reforço (ou o reforço), sem inventar validade.
        if ($previo && !$ultima && $months > 0) {
            $out['status'] = 'pendente';
            self::addNote($out, 'Esquema anterior completo (sem datas): registre a data do último reforço ou aplique o reforço.');
            return $out;
        }

        $validUntil = $ultima ? ($ultima['valid_until'] ?: null) : null;
        $dataInvalida = false;
        if ($validUntil === null && $months > 0 && !empty($ultima['applied_at'])) {
            $validUntil = self::addMonths((string) $ultima['applied_at'], $months);
            // 0000-00-00 (import/restauração antiga): não inventa validade e
            // não dá "em dia" — continua vencida, como antes, até o RH corrigir (D6).
            $dataInvalida = $validUntil === null;
        }
        $out['valid_until'] = $validUntil;
        // Janela de "vencendo": 60 dias para vacinas anuais; 180 dias para
        // reforços longos (5 e 10 anos — meningo ACWY, dT/dTpa), como a
        // SBIm/PNI orientam, para dar tempo de agendar.
        $janela = $months >= 60 ? self::ALERT_DAYS_LONG : self::ALERT_DAYS;
        $limiteAlerta = date('Y-m-d', strtotime('+' . $janela . ' days'));
        $out['alert_days'] = $janela;
        if ($dataInvalida) {
            $out['status'] = 'vencida';
            self::addNote($out, 'Data da última dose inválida: corrija o registro.');
        } elseif ($validUntil === null) {
            $out['status'] = 'em_dia';
        } elseif ($validUntil < $hoje) {
            $out['status'] = 'vencida';
        } elseif ($validUntil <= $limiteAlerta) {
            $out['status'] = 'vencendo';
        } else {
            $out['status'] = 'em_dia';
        }
        return $out;
    }

    /**
     * Avalia TODO o catálogo para um funcionário: as vacinas ativas e também
     * as INATIVAS em que ele tem registro (o histórico não some ao inativar).
     * @return array<int, array> por vaccine_id
     */
    public static function evaluateEmployee(int $employeeId, ?array $catalog = null, ?array $records = null): array
    {
        $catalog ??= self::catalog();
        $records ??= self::recordsOf($employeeId);
        $out = [];
        $ids = [];
        foreach ($catalog as $v) {
            $ids[(int) $v['id']] = true;
            $out[(int) $v['id']] = self::evaluate($v, $records[(int) $v['id']] ?? []);
        }
        $faltam = array_diff(array_keys($records), array_keys($ids));
        if ($faltam) {
            foreach (self::catalog(false) as $v) {
                if (in_array((int) $v['id'], $faltam, true)) {
                    $out[(int) $v['id']] = self::evaluate($v, $records[(int) $v['id']]);
                }
            }
        }
        return $out;
    }

    /**
     * Soma dias a uma data Y-m-d (dias negativos subtraem).
     *
     * A data inválida devolver a própria conta do strtotime (D7) continua
     * como estava (item "corrigir só no TS" do relatório). O sinal dos dias
     * (D8) é escrito no texto ("+30 days", "-1 days"): o "+{$days} days" de
     * antes virava "+-1 days", que o PHP 8.3 lia como +1 e o 8.4 da produção
     * lê como -1 — a produção já subtraía; agora as duas versões fazem o
     * mesmo (docs/correcoes-php84.md#1-somar-dias-negativos). Todos os
     * chamadores daqui passam data já validada e dias positivos; o motor
     * novo usa shiftDays().
     */
    public static function addDays(string $date, int $days): ?string
    {
        $ts = strtotime($date);
        return $ts ? date('Y-m-d', strtotime(sprintf('%+d days', $days), $ts)) : null;
    }

    /**
     * Soma meses de CALENDÁRIO (D2). Se o dia não existe no mês de destino,
     * fica no último dia dele: 31/08 + 6 meses = 28/02 (29/02 em ano
     * bissexto); 29/02/2028 + 12 meses = 28/02/2029. O "+N months" do
     * strtotime transbordava para março e dava validade alguns dias MAIOR
     * que a regra. É a mesma conta do DATE_ADD(..., INTERVAL N MONTH) do
     * MariaDB e a do calcNextDate da manutenção (D1). Data inválida → null.
     * A conta mora em Core\Datas::somarMeses (a mesma para todo o sistema).
     */
    public static function addMonths(string $date, int $months): ?string
    {
        return Core\Datas::somarMeses($date, $months);
    }

    /**
     * Próxima dose pelo CALENDÁRIO DA VACINA, quando o catálogo o tem (V1).
     *
     * Um prazo único (next_dose_days) não descreve esquemas de intervalos
     * desiguais: hepatite B é 0-1-6 meses e HPV a partir de 15 anos é 0, 1–2 e
     * 6 meses. Três listas por dose (a 1ª posição é a 1ª dose), em dias:
     *   dose_schedule_days        dia RECOMENDADO, contado da 1ª dose (0,30,180)
     *   dose_min_gap_days         intervalo MÍNIMO desde a dose anterior (0,30,60)
     *   dose_min_from_first_days  intervalo MÍNIMO desde a 1ª dose (0,30,120)
     * A próxima dose vence na data recomendada, mas nunca antes de nenhum dos
     * dois mínimos (quem atrasou a 2ª não é chamado cedo demais para a 3ª).
     * Conta as doses registradas, não o número digitado (V2). $invalidas são
     * doses aplicadas antes do mínimo (V10): não contam, mas a repetição
     * também respeita o intervalo mínimo desde elas. Sem o calendário devolve
     * null e vale o prazo único (comportamento antigo).
     */
    public static function scheduledNextDue(array $vaccine, array $doses, array $invalidas = []): ?string
    {
        $plano = self::dayList($vaccine['dose_schedule_days'] ?? null);
        $n = count($doses);
        if ($plano === null || $n === 0 || !isset($plano[$n])) {
            return null;
        }
        $datas = self::validDates($doses);
        if ($datas === []) {
            return null;
        }
        sort($datas);
        $primeira = $datas[0];
        $anterior = max(array_merge($datas, self::validDates($invalidas)));
        $gap    = self::dayList($vaccine['dose_min_gap_days'] ?? null) ?? [];
        $desde1 = self::dayList($vaccine['dose_min_from_first_days'] ?? null) ?? [];
        $candidatas = array_filter([
            self::shiftDays($primeira, $plano[$n] - $plano[0]), // recomendada
            self::shiftDays($anterior, $gap[$n] ?? 0),           // mínimo desde a anterior
            self::shiftDays($primeira, $desde1[$n] ?? 0),        // mínimo desde a 1ª
        ]);
        return $candidatas ? max($candidatas) : null;
    }

    /**
     * Próxima dose de um esquema incompleto: calendário por dose (V1) ou, sem
     * ele, o prazo único pela contagem (V2) — mas nunca antes dos intervalos
     * mínimos da dose seguinte (dose_min_gap_days desde a anterior, inclusive
     * desde uma dose inválida, e dose_min_from_first_days desde a 1ª). O
     * catálogo aceita os mínimos sem o "Dia de cada dose"; antes, sem ele, a
     * data vinha só do prazo único contado da última dose VÁLIDA: a dose
     * aplicada na data indicada caía antes do mínimo contado da inválida, não
     * contava, e a próxima dose continuava na mesma data, já passada (o
     * esquema ficava preso). A data indicada tem de ser uma em que a dose
     * conta.
     */
    private static function nextDoseDue(array $vaccine, array $serie, array $invalidas, ?array $ultima): ?string
    {
        if ($ultima === null) {
            return null;
        }
        $agendada = self::scheduledNextDue($vaccine, $serie, $invalidas);
        if ($agendada !== null) {
            return $agendada;
        }
        [, $next] = self::computeDates($vaccine, count($serie), (string) $ultima['applied_at']);
        $datas = self::validDates($serie);
        if ($next === null || $datas === []) {
            return $next; // sem prazo único, sem data (como antes)
        }
        sort($datas);
        $n        = count($serie);
        $anterior = max(array_merge($datas, self::validDates($invalidas)));
        $gap      = self::dayList($vaccine['dose_min_gap_days'] ?? null) ?? [];
        $desde1   = self::dayList($vaccine['dose_min_from_first_days'] ?? null) ?? [];
        return max(array_filter([
            $next,
            isset($gap[$n]) ? self::shiftDays($anterior, $gap[$n]) : null,
            isset($desde1[$n]) ? self::shiftDays($datas[0], $desde1[$n]) : null,
        ]));
    }

    /**
     * Separa as doses do ESQUEMA INICIAL aplicadas antes do intervalo mínimo
     * (V10) e devolve [válidas, inválidas] na ordem em que chegaram (a do
     * banco: applied_at, id). Ver foraDoIntervaloMinimo().
     */
    private static function splitByMinInterval(array $vaccine, array $doses): array
    {
        $fora = array_flip(self::foraDoIntervaloMinimo($vaccine, $doses));
        return [array_values(array_diff_key($doses, $fora)), array_values(array_intersect_key($doses, $fora))];
    }

    /**
     * Chaves (de $doses) das doses aplicadas antes do intervalo mínimo (V10):
     * dose_min_gap_days desde a dose anterior e dose_min_from_first_days desde
     * a 1ª válida, com a tolerância de MIN_INTERVAL_GRACE_DAYS. Essa dose não
     * conta e precisa ser repetida — e a repetição também tem de respeitar o
     * intervalo mínimo desde a dose inválida (CDC; antes só desde a última
     * válida: uma repetição 21 dias depois da inválida contava). Sem as
     * colunas, todas contam (comportamento antigo). Doses sem data (ou com
     * data inválida) e doses além do esquema não são conferidas: a dose sem
     * data continua contando, mas não ocupa a posição de 1ª/2ª dose na
     * conferência das demais. Confere na ordem das datas; as posições contam
     * desde a 1ª dose da lista recebida (o 2º esquema é conferido à parte,
     * com as doses dele).
     *
     * @return array<int|string>
     */
    private static function foraDoIntervaloMinimo(array $vaccine, array $doses): array
    {
        $gap    = self::dayList($vaccine['dose_min_gap_days'] ?? null);
        $desde1 = self::dayList($vaccine['dose_min_from_first_days'] ?? null);
        if ($gap === null && $desde1 === null) {
            return [];
        }
        $porData = $doses;
        uasort($porData, fn ($x, $y) => [(string) $x['applied_at'], (int) ($x['id'] ?? 0)] <=> [(string) $y['applied_at'], (int) ($y['id'] ?? 0)]);
        $ok = []; $fora = []; $ultimaInvalida = null;
        foreach ($porData as $i => $d) {
            $data = (string) $d['applied_at'];
            if (self::parseDate($data) === null) {
                continue; // sem data: conta, mas não ocupa posição nem serve de base
            }
            $k = count($ok);
            if ($k > 0) {
                $base = (string) $ok[$k - 1]['applied_at'];
                if ($ultimaInvalida !== null && $ultimaInvalida > $base) {
                    $base = $ultimaInvalida;
                }
                $limites = array_filter([
                    isset($gap[$k]) ? self::shiftDays($base, $gap[$k] - self::MIN_INTERVAL_GRACE_DAYS) : null,
                    isset($desde1[$k]) ? self::shiftDays((string) $ok[0]['applied_at'], $desde1[$k] - self::MIN_INTERVAL_GRACE_DAYS) : null,
                ]);
                if ($limites && $data < max($limites)) {
                    $fora[] = $i;
                    $ultimaInvalida = $data;
                    continue;
                }
            }
            $ok[] = $d;
        }
        return $fora;
    }

    /**
     * Data da 1ª sorologia NÃO reagente feita depois de completar o 1º
     * esquema (com o esquema anterior registrado, qualquer uma conta): abre o
     * 2º esquema da vacina de sorologia obrigatória. Sem ela, null.
     */
    private static function secondSeriesStart(array $sorologias, array $doses, int $total, bool $previo): ?string
    {
        $datas = self::validDates($doses);
        sort($datas);
        $fimPrimeiro = $previo ? '' : ($datas[$total - 1] ?? null);
        if ($fimPrimeiro === null) {
            return null;
        }
        $inicio = null;
        foreach ($sorologias as $s) {
            $ds = (string) ($s['applied_at'] ?? '');
            if (self::parseDate($ds) !== null && strtolower((string) $s['result']) === 'nao_reagente' && $ds >= $fimPrimeiro
                && ($inicio === null || $ds < $inicio)) {
                $inicio = $ds;
            }
        }
        return $inicio;
    }

    /** "0,30,180" → [0, 30, 180]; vazio ou fora do formato → null. */
    private static function dayList(mixed $csv): ?array
    {
        if (!is_string($csv) || !preg_match('/^\s*\d{1,4}(\s*,\s*\d{1,4})*\s*$/', $csv)) {
            return null;
        }
        return array_map('intval', explode(',', $csv));
    }

    /** Lista de dias digitada no catálogo → "0,30,180" normalizado; vazio → ''; fora do formato → null. */
    public static function normalizeDayList(string $csv): ?string
    {
        $csv = preg_replace('/\s+/', '', $csv) ?? '';
        if ($csv === '') {
            return '';
        }
        return preg_match('/^\d{1,4}(,\d{1,4}){0,9}$/', $csv) ? implode(',', array_map('intval', explode(',', $csv))) : null;
    }

    /** As datas 'Y-m-d' válidas (applied_at) de uma lista de registros. */
    private static function validDates(array $records): array
    {
        $out = [];
        foreach ($records as $r) {
            $d = (string) ($r['applied_at'] ?? '');
            if (self::parseDate($d) !== null) {
                $out[] = $d;
            }
        }
        return $out;
    }

    /** 'Y-m-d' de calendário real (o que o motor aceita como data)? Usado pela revisão (D6). */
    public static function isCalendarDate(string $date): bool
    {
        return self::parseDate($date) !== null;
    }

    /** 'Y-m-d' de calendário real → data (meia-noite UTC); qualquer outra coisa → null. */
    private static function parseDate(string $date): ?DateTimeImmutable
    {
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $date, new DateTimeZone('UTC'));
        return ($d && $d->format('Y-m-d') === $date && (int) $d->format('Y') >= 1) ? $d : null;
    }

    /** Soma (ou subtrai) dias a uma data 'Y-m-d' de calendário real; qualquer outra coisa → null. */
    private static function shiftDays(string $date, int $days): ?string
    {
        $d = self::parseDate($date);
        return $d ? $d->modify(sprintf('%+d days', $days))->format('Y-m-d') : null;
    }

    /** Acrescenta uma nota à avaliação (mais de uma regra pode comentar a mesma vacina). */
    private static function addNote(array &$out, string $msg): void
    {
        $out['note'] = isset($out['note']) ? $out['note'] . ' ' . $msg : $msg;
    }

    /** Resumo (contagem por status) de uma avaliação. */
    public static function summarize(array $evaluation): array
    {
        $z = array_fill_keys(array_keys(self::STATUS_LABELS), 0);
        foreach ($evaluation as $e) {
            $z[$e['status']]++;
        }
        return $z;
    }

    /** Quantos funcionários ativos têm alguma vacina vencida/vencendo (dashboard). */
    public static function alertCounts(): array
    {
        $emps = self::db()->query("SELECT id FROM rh_employees WHERE status = 'ativo'")->fetchAll(PDO::FETCH_COLUMN);
        $catalog = self::catalog();
        $all = self::recordsOfMany($emps);
        $vencida = 0; $vencendo = 0; $pendente = 0;
        foreach ($emps as $eid) {
            $ev = self::evaluateEmployee((int) $eid, $catalog, $all[(int) $eid] ?? []);
            $s = self::summarize($ev);
            if ($s['vencida'] > 0)  { $vencida++; }
            if ($s['vencendo'] > 0) { $vencendo++; }
            if ($s['pendente'] > 0 || $s['incompleta'] > 0) { $pendente++; }
        }
        return ['vencida' => $vencida, 'vencendo' => $vencendo, 'pendente' => $pendente, 'funcionarios' => count($emps)];
    }
}
