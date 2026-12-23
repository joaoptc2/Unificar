<?php
/**
 * Vínculos apagados ao editar na Manutenção (correção urgente U7 da migração
 * total, 23/12/2026).
 *
 * Até a correção, os formulários de edição da Manutenção só listavam o que
 * estava ativo: o equipamento da OS que não está 'active' (em manutenção,
 * quebrado, inativo), o responsável que perdeu service_orders.edit ou foi
 * desligado, o setor inativo de um local QR ou de um checklist de limpeza.
 * O navegador mandava "Nenhum" e salvar gravava NULL. A OS sumia do
 * histórico, do custo e do MTBF do equipamento.
 *
 * O PHP não guarda o valor anterior (o histórico da OS registra só "OS
 * editada" e o título; a auditoria, só o id). Mas há duas pistas seguras do
 * equipamento com que a OS NASCEU:
 *   - a OS da rotina diária (cron) traz na descrição "Gerado automaticamente
 *     pelo plano de manutenção #N" e nasce sem created_by; o plano não troca
 *     de equipamento (a edição do plano não mexe nele). A rotina escreve a
 *     marca DEPOIS da descrição livre do plano, então vale a ÚLTIMA marca;
 *     a descrição do plano pode trazer o texto da marca de outro plano
 *     (copiado de uma OS antiga) e, com mais de uma marca, a OS só sai como
 *     sugestão, para conferir;
 *   - a OS do botão "Executar" do plano nasce no mesmo instante da auditoria
 *     'execute' do plano, pela mesma pessoa (exige um só par OS/auditoria
 *     nessa janela de 5 segundos).
 *
 * Com --aplicar religa SÓ quando a evidência é inequívoca:
 *   1. a OS está sem equipamento e foi editada UMA vez ("OS editada"): foi
 *      essa edição que tirou o equipamento de nascença (nenhum outro caminho
 *      do PHP mexe em man_service_orders.equipment_id);
 *   2. essa edição é ANTERIOR à publicação da correção (--publicado-em,
 *      obrigatório com --aplicar): depois dela, a tela mostra o equipamento
 *      que saiu da lista, e "Nenhum" foi escolha de quem editou (ajuste da
 *      verificação, rodada 2: sem a data de corte, o script desfazia essa
 *      escolha);
 *   3. o equipamento de nascença existe na mesma unidade, hoje NÃO está ativo
 *      e não tem auditoria (edição ou desativação) desde aquela edição: ele já
 *      estava fora da lista quando a OS foi salva — a pessoa nem o via;
 *   4. pela marca da rotina, a descrição tem UMA marca só.
 * Religar grava o equipamento, uma linha no histórico da OS ("Equipamento
 * religado (correção U7)", com os ids) e a auditoria (action
 * relink_equipment, só ids).
 *
 * O resto sai como lista, para a manutenção conferir à mão:
 *   - OS com equipamento de nascença conhecido sem as duas condições acima
 *     (equipamento sugerido e o motivo; não é aplicado);
 *   - OS sem equipamento, já editadas, sem pista no banco (a consulta da
 *     especificação, webapp/docs/porte-manutencao.md §13 item 4, menos as
 *     do QR com uma edição só — nascem sem equipamento);
 *   - OS sem responsável que podem tê-lo perdido (sem pista no banco);
 *   - locais QR e checklists de limpeza sem setor que já foram editados
 *     (para o checklist, os setores gravados nas execuções dele são a pista).
 *
 * Uso:
 *   php scripts/manutencao-vinculos-perdidos.php --publicado-em='AAAA-MM-DD HH:MM:SS'
 *        SOMENTE LEITURA: contagens e ids (de OS, equipamento, plano, local,
 *        checklist, setor). A data e a hora são as do momento em que a versão
 *        corrigida entrou no ar, no fuso do portal; sem a opção, toda edição
 *        conta como anterior (e a saída avisa);
 *   php scripts/manutencao-vinculos-perdidos.php --publicado-em='…' --aplicar
 *        religa os inequívocos, numa transação (todos ou nenhum). Sem
 *        --publicado-em, recusa e não grava nada.
 *
 * Antes de --aplicar: backup do banco. Saída só com ids, números de OS e
 * contagens: nada de nome, título ou texto livre. Rodar de novo não religa
 * nada a mais. O banco é o do config (o mesmo do portal). A mesma lista, para
 * conferir sem o script, está em
 * sql/consultas/manutencao-vinculos-perdidos-producao.sql.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';

use Core\Audit;
use Core\DB;

const MAN_U7_USO = "Uso: php scripts/manutencao-vinculos-perdidos.php --publicado-em='AAAA-MM-DD HH:MM:SS' [--aplicar]\n";

$aplicar = false;
$publicadoEm = null;   // 'Y-m-d H:i:s' no fuso do portal, ou null
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } elseif (str_starts_with($a, '--publicado-em=')) {
        $valor = trim(substr($a, strlen('--publicado-em=')));
        $data = \DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $valor)
            ?: \DateTimeImmutable::createFromFormat('!Y-m-d H:i', $valor);
        // createFromFormat aceita 2026-02-31 (vira março): a volta tem de bater.
        if ($data === false || !in_array($valor, [$data->format('Y-m-d H:i:s'), $data->format('Y-m-d H:i')], true)) {
            fwrite(STDERR, "Data inválida em --publicado-em (use AAAA-MM-DD HH:MM:SS). Nada foi gravado.\n" . MAN_U7_USO);
            exit(2);
        }
        if ($data > new \DateTimeImmutable('now')) {
            fwrite(STDERR, "--publicado-em está no futuro: use a data e a hora em que a versão corrigida entrou no ar. Nada foi gravado.\n");
            exit(2);
        }
        $publicadoEm = $data->format('Y-m-d H:i:s');
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\n" . MAN_U7_USO);
        exit(2);
    }
}
// Ajuste da verificação (U7, rodada 2): sem a data de corte, uma OS editada
// DEPOIS da publicação (quando a tela já mostrava o equipamento e "Nenhum" foi
// escolha de quem editou) parecia religável, e o --aplicar desfazia a escolha.
if ($aplicar && $publicadoEm === null) {
    fwrite(STDERR, "--aplicar exige --publicado-em='AAAA-MM-DD HH:MM:SS' (a data e a hora em que a versão corrigida entrou no ar). Nada foi gravado.\n");
    exit(2);
}

// Banco errado ou sem as tabelas: diz o motivo e sai com erro. Na gravação,
// a transação já foi desfeita.
set_exception_handler(function (\Throwable $e): void {
    fwrite(STDERR, "Erro: não foi possível ler o banco ou gravar nele (" . $e->getMessage() . "). Nada foi gravado.\n");
    exit(1);
});

const MAN_U7_MARCA = 'Gerado automaticamente pelo plano de manutenção #';
const MAN_U7_QR = "'Criacao via QR Code', 'Solicitacao de limpeza via QR'";

/** As OS sem equipamento já editadas, com o que o script precisa para decidir. */
function man_u7_candidatas(): array
{
    return DB::query(
        "SELECT so.id, so.os_number, so.hospital_id, so.created_by, so.created_at, so.description,
                (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') AS edicoes,
                (SELECT MIN(h.created_at) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') AS primeira_edicao,
                EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action IN (" . MAN_U7_QR . ")) AS pelo_qr,
                EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS criada') AS pela_tela
           FROM man_service_orders so
          WHERE so.equipment_id IS NULL
            AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
          ORDER BY so.id"
    );
}

/**
 * O plano de onde a OS nasceu, ou null: pela marca da rotina na descrição
 * (OS sem created_by) ou pela auditoria 'execute' do plano no mesmo instante,
 * pela mesma pessoa, com um só par OS/auditoria na janela.
 *
 * Pela marca: vale a ÚLTIMA (a rotina a escreve no fim, depois da descrição
 * livre do plano, que pode trazer a marca de outro plano). O terceiro valor é
 * quantas marcas a descrição tem (mais de uma: só sugestão). A mesma regra da
 * consulta de produção (SUBSTRING_INDEX(…, -1) e a contagem por REPLACE).
 *
 * @return array{0:int,1:string,2:int}|null [id do plano, 'rotina'|'executar', marcas]
 */
function man_u7_plano(array $os): ?array
{
    if ($os['pela_tela'] || $os['pelo_qr']) {
        return null;
    }
    if ($os['created_by'] === null) {
        $descricao = (string) $os['description'];
        $marcas = substr_count($descricao, MAN_U7_MARCA);
        if ($marcas === 0) {
            return null;
        }
        $depois = substr($descricao, strrpos($descricao, MAN_U7_MARCA) + strlen(MAN_U7_MARCA));
        if (preg_match('/^[0-9]+/', $depois, $m) !== 1 || (int) $m[0] === 0) {
            return null;
        }
        return [(int) $m[0], 'rotina', $marcas];
    }
    $auds = DB::query(
        "SELECT a.entity_id, a.created_at FROM audit_log a
          WHERE a.module = 'manutencao' AND a.action = 'execute' AND a.entity = 'maintenance_plans'
            AND a.user_id = ? AND a.created_at BETWEEN ? AND DATE_ADD(?, INTERVAL 5 SECOND)",
        [(int) $os['created_by'], $os['created_at'], $os['created_at']]
    );
    if (count($auds) !== 1 || !ctype_digit((string) $auds[0]['entity_id'])) {
        return null;
    }
    $mesmas = (int) (DB::queryOne(
        "SELECT COUNT(*) AS n FROM man_service_orders so
          WHERE so.created_by = ? AND so.created_at BETWEEN DATE_SUB(?, INTERVAL 5 SECOND) AND ?
            AND NOT EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action IN ('OS criada', " . MAN_U7_QR . "))",
        [(int) $os['created_by'], $auds[0]['created_at'], $auds[0]['created_at']]
    )['n'] ?? 0);
    return $mesmas === 1 ? [(int) $auds[0]['entity_id'], 'executar', 0] : null;
}

// ----------------------------------------------------------------- OS: equipamento
$religaveis = [];   // os_id => [equipamento, plano, pista, os_number]
$sugeridas  = [];   // os_id => [equipamento, plano, motivo, os_number]
$semPista   = [];   // os_id => os_number
foreach (man_u7_candidatas() as $os) {
    $id = (int) $os['id'];
    // Nascida no QR (sem equipamento) e editada uma vez só: não perdeu nada.
    if ($os['pelo_qr'] && (int) $os['edicoes'] < 2) {
        continue;
    }
    $origem = man_u7_plano($os);
    $eq = null;
    if ($origem !== null) {
        $eq = DB::queryOne(
            "SELECT e.id, e.status FROM man_maintenance_plans p
               JOIN man_equipment e ON e.id = p.equipment_id AND e.hospital_id = p.hospital_id
              WHERE p.id = ? AND p.hospital_id = ?",
            [$origem[0], (int) $os['hospital_id']]
        );
    }
    if ($eq === null) {
        $semPista[$id] = (string) $os['os_number'];
        continue;
    }
    $mexido = (int) (DB::queryOne(
        "SELECT COUNT(*) AS n FROM audit_log
          WHERE module = 'manutencao' AND entity = 'equipment' AND entity_id = ? AND created_at >= ?",
        [(string) $eq['id'], $os['primeira_edicao']]
    )['n'] ?? 0);
    $motivo = match (true) {
        $origem[2] > 1             => 'descrição com ' . $origem[2] . ' marcas de plano (vale a última)',
        (int) $os['edicoes'] !== 1 => 'editada ' . (int) $os['edicoes'] . ' vezes',
        // A única edição foi depois da publicação: a tela corrigida mostrava o
        // equipamento, e "Nenhum" foi escolha de quem editou.
        $publicadoEm !== null && (string) $os['primeira_edicao'] >= $publicadoEm
                                   => 'editada depois da correção',
        $eq['status'] === 'active' => 'equipamento ativo hoje',
        $mexido > 0                => 'equipamento alterado depois da edição',
        default                    => null,
    };
    if ($motivo === null) {
        $religaveis[$id] = [(int) $eq['id'], $origem[0], $origem[1], (string) $os['os_number']];
    } else {
        $sugeridas[$id] = [(int) $eq['id'], $origem[0], $motivo, (string) $os['os_number']];
    }
}

// ----------------------------------------------------------------- OS: responsável
// Nascida na tela (pode ter nascido com responsável) e editada, ou editada
// duas vezes ou mais (a primeira edição pode ter posto um responsável).
$semResponsavel = DB::query(
    "SELECT so.id, so.os_number FROM man_service_orders so
      WHERE so.assigned_to IS NULL
        AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
        AND (EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS criada')
             OR (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') >= 2)
      ORDER BY so.id"
);

// ----------------------------------------------------------------- setores
$locais = DB::query(
    "SELECT ql.id FROM man_qr_locations ql
      WHERE ql.sector_id IS NULL
        AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'qr_locations'
                       AND a.action = 'update' AND a.entity_id = ql.id)
      ORDER BY ql.id"
);
$checklists = DB::query(
    "SELECT cs.id,
            (SELECT GROUP_CONCAT(DISTINCT ce.sector_id ORDER BY ce.sector_id)
               FROM man_cleaning_executions ce WHERE ce.schedule_id = cs.id AND ce.sector_id IS NOT NULL) AS setores
       FROM man_cleaning_schedules cs
      WHERE cs.sector_id IS NULL
        AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'cleaning_schedules'
                       AND a.action = 'update' AND a.entity_id = cs.id)
      ORDER BY cs.id"
);

// ----------------------------------------------------------------- saída
$rotulo = static fn (int $id, string $numero): string => "{$id} ({$numero})";
$total = count($religaveis) + count($sugeridas) + count($semPista);
if ($publicadoEm === null) {
    echo "Atenção: sem --publicado-em, toda edição conta como anterior à correção. Depois de publicar,\n"
       . "passe a data e a hora em que a versão corrigida entrou no ar (o --aplicar exige).\n";
} else {
    echo "Correção publicada em: {$publicadoEm} (OS editada a partir daí não é religada).\n";
}
echo "OS sem equipamento já editadas (candidatas): {$total}\n";
echo "  religáveis (evidência inequívoca): " . count($religaveis) . "\n";
foreach ($religaveis as $id => [$eq, $plano, $pista, $numero]) {
    echo "    os " . $rotulo($id, $numero) . ": equipamento {$eq} (plano {$plano}, pista: {$pista})\n";
}
echo "  equipamento de nascença conhecido, para conferir: " . count($sugeridas) . "\n";
foreach ($sugeridas as $id => [$eq, $plano, $motivo, $numero]) {
    echo "    os " . $rotulo($id, $numero) . ": equipamento sugerido {$eq} (plano {$plano}) — {$motivo}\n";
}
echo "  sem pista no banco, para conferir à mão: " . count($semPista) . "\n";
if ($semPista) {
    echo "    os: " . implode(', ', array_map($rotulo, array_keys($semPista), $semPista)) . "\n";
}
echo "OS sem responsável que podem tê-lo perdido (conferir à mão): " . count($semResponsavel) . "\n";
if ($semResponsavel) {
    echo "    os: " . implode(', ', array_map(fn ($l) => $rotulo((int) $l['id'], (string) $l['os_number']), $semResponsavel)) . "\n";
}
echo "Locais QR sem setor já editados (conferir à mão): " . count($locais) . "\n";
if ($locais) {
    echo "    locais: " . implode(', ', array_map(fn ($l) => (string) $l['id'], $locais)) . "\n";
}
echo "Checklists de limpeza sem setor já editados (conferir à mão): " . count($checklists) . "\n";
foreach ($checklists as $c) {
    echo "    checklist {$c['id']}: setores nas execuções: " . ($c['setores'] ?? 'nenhum') . "\n";
}

if (!$religaveis) {
    echo "\nNada a religar automaticamente.\n";
    exit(0);
}
if (!$aplicar) {
    echo "\nNada foi gravado. Para religar as " . count($religaveis) . " OS inequívocas, depois do backup: --aplicar\n";
    exit(0);
}

$feitas = DB::transaction(function () use ($religaveis): array {
    $feitas = [];
    foreach ($religaveis as $id => [$eq, $plano, $pista]) {
        $n = DB::execute(
            'UPDATE man_service_orders SET equipment_id = ? WHERE id = ? AND equipment_id IS NULL',
            [$eq, $id]
        );
        if ($n !== 1) {
            continue;
        }
        DB::execute(
            "INSERT INTO man_os_history (os_id, user_id, user_name, action, details) VALUES (?, NULL, 'Sistema', ?, ?)",
            [$id, 'Equipamento religado (correção U7)', "Equipamento #{$eq} (plano #{$plano}, pista: {$pista})"]
        );
        Audit::log('relink_equipment', 'service_orders', (string) $id,
            ['equipment_id' => $eq, 'plano_id' => $plano, 'pista' => $pista, 'correcao' => 'U7'], null, 'manutencao');
        $feitas[] = $id;
    }
    return $feitas;
});

echo "\nReligadas: " . count($feitas) . " OS (" . implode(', ', $feitas) . "). Rode de novo: a lista de religáveis deve vir vazia.\n";
