<?php
/**
 * Desacopla dos horários as respostas já gravadas das pesquisas anônimas do
 * RH (correção urgente U4 da migração total, 12/12/2026).
 *
 * Até a correção, a resposta (rh_survey_responses, sem user_id) e a
 * participação (rh_survey_participations, com user_id) eram gravadas no
 * mesmo segundo, e os ids das respostas seguiam a ordem de chegada: um JOIN
 * pelo horário (ou a ordem dos ids com a ordem das participações) dizia quem
 * respondeu o quê. O código novo grava a resposta com a data fixa da
 * pesquisa e id aleatório, e a participação só com o dia. Este script deixa
 * as linhas já gravadas do mesmo jeito:
 *
 *   resposta SEM usuário (user_id NULL), em qualquer pesquisa — também na que
 *   foi respondida anônima e trocada para identificada depois:
 *                 created_at   → o dia em que a pesquisa foi criada (00:00:00),
 *                 id           → aleatório (Survey::ID_ANONIMO_MAX);
 *   participação das pesquisas que têm resposta sem usuário:
 *                 completed_at → só o dia (00:00:00).
 *
 * Resposta COM usuário não é tocada (foi dada identificada; nem a hora nem o
 * id mudam). Antes de gravar, sobe o contador de ids acima da faixa dos ids
 * aleatórios (Survey::garantirContador, o mesmo da migração 023). As
 * estatísticas da tela de resultados não mudam (contam por pergunta, não usam
 * horário nem id).
 *
 * Uso:
 *   php scripts/rh-pesquisas-anonimas.php            SOMENTE LEITURA:
 *        contagens por pesquisa (ids de pesquisa);
 *   php scripts/rh-pesquisas-anonimas.php --aplicar  corrige, numa transação
 *        (tudo ou nada).
 *
 * Antes de --aplicar: backup do banco (e lembrar que os backups antigos
 * continuam com os horários até saírem do rodízio). Saída só com ids de
 * pesquisa e contagens: nada de quem respondeu nem do que respondeu. Rodar
 * de novo não muda nada. O banco é o do config (o mesmo do portal). As
 * contagens também estão em sql/consultas/rh-pesquisas-anonimas-producao.sql.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

use Core\DB;

$aplicar = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/rh-pesquisas-anonimas.php [--aplicar]\n");
        exit(2);
    }
}

// Pela resposta sem usuário, não pela marca de hoje da pesquisa (s.anonymous):
// a pesquisa pode ter sido trocada para identificada depois das respostas, e
// a resposta com usuário (dada identificada) não é deste script.
const RH_PA_RESPOSTAS = "FROM rh_survey_responses r JOIN rh_surveys s ON s.id = r.survey_id
                          WHERE r.user_id IS NULL AND r.created_at <> TIMESTAMP(DATE(s.created_at))";
const RH_PA_PARTICIPACOES = "FROM rh_survey_participations p
                              WHERE TIME(p.completed_at) <> '00:00:00'
                                AND EXISTS (SELECT 1 FROM rh_survey_responses r
                                             WHERE r.survey_id = p.survey_id AND r.user_id IS NULL)";

// Banco errado ou sem as tabelas: diz o motivo e sai com erro (antes: rc 255
// sem mensagem no terminal). Na gravação, a transação já foi desfeita.
set_exception_handler(function (\Throwable $e): void {
    fwrite(STDERR, "Erro: não foi possível ler o banco ou gravar nele (" . $e->getMessage() . "). Nada foi gravado.\n");
    exit(1);
});

/** O contador de ids (AUTO_INCREMENT) de rh_survey_responses. */
function rh_pa_contador(): int
{
    return (int) (DB::queryOne(
        "SELECT AUTO_INCREMENT AS a FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'"
    )['a'] ?? 0);
}

$porPesquisa = [];
foreach (DB::query('SELECT r.survey_id, COUNT(*) AS n ' . RH_PA_RESPOSTAS . ' GROUP BY r.survey_id') as $l) {
    $porPesquisa[(int) $l['survey_id']]['respostas'] = (int) $l['n'];
}
foreach (DB::query('SELECT p.survey_id, COUNT(*) AS n ' . RH_PA_PARTICIPACOES . ' GROUP BY p.survey_id') as $l) {
    $porPesquisa[(int) $l['survey_id']]['participacoes'] = (int) $l['n'];
}
ksort($porPesquisa);
$totResp = array_sum(array_column($porPesquisa, 'respostas'));
$totPart = array_sum(array_column($porPesquisa, 'participacoes'));

$contadorBaixo = rh_pa_contador() <= Survey::ID_ANONIMO_MAX;

echo "Pesquisas com resposta sem usuário e horário que a liga à participação: " . count($porPesquisa) . "\n";
echo "  respostas a corrigir: {$totResp}; participações com hora: {$totPart}\n";
foreach ($porPesquisa as $id => $n) {
    printf("  pesquisa %d: %d resposta(s), %d participação(ões)\n", $id, $n['respostas'] ?? 0, $n['participacoes'] ?? 0);
}
echo $contadorBaixo
    ? "  contador de ids: NA FAIXA dos ids anônimos (migração 023 não aplicada) — o script o sobe antes de gravar\n"
    : "  contador de ids: acima da faixa dos ids anônimos (ok)\n";

if (!$porPesquisa && !$contadorBaixo) {
    echo "\nNada a fazer.\n";
    exit(0);
}
if (!$aplicar) {
    echo "\nNada foi gravado. Para corrigir, depois do backup: --aplicar\n";
    exit(0);
}

// Fora da transação (ALTER TABLE encerra a transação aberta) e ANTES dos ids
// aleatórios: com o contador baixo, um id sorteado acima dele o empurraria.
Survey::garantirContador(DB::pdo());

$feito = DB::transaction(function (): array {
    $partes = DB::execute(
        "UPDATE rh_survey_participations p
            SET p.completed_at = TIMESTAMP(DATE(p.completed_at))
          WHERE TIME(p.completed_at) <> '00:00:00'
            AND EXISTS (SELECT 1 FROM rh_survey_responses r
                         WHERE r.survey_id = p.survey_id AND r.user_id IS NULL)"
    );
    $linhas = DB::query('SELECT r.id, s.created_at AS pesquisa_criada ' . RH_PA_RESPOSTAS . ' FOR UPDATE');
    shuffle($linhas);
    $resp = 0;
    foreach ($linhas as $l) {
        $dia = Survey::diaDasRespostasAnonimas(['created_at' => $l['pesquisa_criada']]);
        for ($tentativa = 1; ; $tentativa++) {
            try {
                $resp += DB::execute(
                    'UPDATE rh_survey_responses SET id = ?, created_at = ? WHERE id = ?',
                    [random_int(1, Survey::ID_ANONIMO_MAX), $dia, (int) $l['id']]
                );
                break;
            } catch (PDOException $e) {
                // id sorteado já usado (chave duplicada, 1062): sorteia outro
                if ($tentativa >= 5 || (int) ($e->errorInfo[1] ?? 0) !== 1062) {
                    throw $e;
                }
            }
        }
    }
    return [$resp, $partes];
});

echo "\nCorrigidas: {$feito[0]} resposta(s) e {$feito[1]} participação(ões). Rode de novo (ou a consulta, bloco 1): deve dar 0.\n";
