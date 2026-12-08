<?php
/** ENFERMAGEM — ficha de uma cirurgia: ligações, questionário, retornos e CCIH. */

declare(strict_types=1);

use Core\Csrf;
use Core\DB;
use Core\Flash;
use Core\Layout;

core_require('ccih.view');

$id  = (int) ($_GET['id'] ?? 0);
$cir = $id > 0 ? DB::queryOne('SELECT * FROM enf_cirurgias WHERE id = ?', [$id]) : null;
if ($cir === null) {
    Layout::renderError(404, 'Cirurgia não encontrada.');
    exit;
}

$voltar = core_module_url('enfermagem', ['page' => 'paciente', 'id' => $id]);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    Csrf::check();
    $op = (string) ($_POST['op'] ?? '');

    // Helpers de leitura do POST para os campos Sim/Não/vazio e menus.
    $simNao = static function (string $k): ?int {
        $v = $_POST[$k] ?? '';
        return $v === '1' ? 1 : ($v === '0' ? 0 : null);
    };
    $enum = static function (string $k, array $ok): ?string {
        $v = (string) ($_POST[$k] ?? '');
        return in_array($v, $ok, true) ? $v : null;
    };
    // Datas do formulário (contato, tentativa, retornos, diagnóstico): vazia →
    // $padrao (hoje, onde já era assim; null no diagnóstico) — e hoje também
    // não pode ser antes da cirurgia: numa cirurgia marcada para o futuro não
    // há ligação a registrar (a tela já impede, com min > max). Preenchida, tem
    // de ser AAAA-MM-DD de calendário real com ano de enf_ano_minimo() a
    // enf_ano_maximo() (validação única do módulo, enf_data_valida) e, por
    // ser algo que já aconteceu, ficar entre a data da cirurgia e hoje — uma
    // data no futuro ou antes da cirurgia é ano/mês digitado errado e, no
    // contato, fecharia a vigilância sem ninguém ter ligado. Senão, mensagem
    // e nada é gravado.
    $cirurgiaEm = (string) $cir['data_cirurgia'];
    $dataPost = static function (string $k, string $rotulo, ?string $padrao) use ($voltar, $cirurgiaEm): ?string {
        $bruto = trim((string) ($_POST[$k] ?? ''));
        if ($bruto === '') {
            if ($padrao !== null && enf_data_valida($cirurgiaEm) !== null && $padrao < $cirurgiaEm) {
                Flash::set('error', 'A cirurgia está marcada para ' . enf_data_br($cirurgiaEm)
                    . ': ainda não há ligação a registrar. Se a data da cirurgia estiver errada, corrija em Editar.');
                core_redirect($voltar);
            }
            return $padrao;
        }
        $v = enf_data_valida($bruto);
        if ($v === null) {
            Flash::set('error', "Data {$rotulo} inválida ({$bruto}). Confira o dia, o mês e o ano com 4 dígitos (de "
                . enf_ano_minimo() . ' a ' . enf_ano_maximo() . ').');
            core_redirect($voltar);
        }
        if ($v > date('Y-m-d') || (enf_data_valida($cirurgiaEm) !== null && $v < $cirurgiaEm)) {
            Flash::set('error', "Data {$rotulo} fora do período ({$bruto}): precisa estar entre a data da cirurgia ("
                . enf_data_br($cirurgiaEm) . ') e hoje. Se a data da cirurgia estiver errada, corrija em Editar.');
            core_redirect($voltar);
        }
        return $v;
    };

    // Óbito relatado: o alerta vai para AVISAR CCIH (enf_derivar) sempre; a
    // vigilância só é encerrada se o óbito estiver em enf_resultados_terminais.
    $avisoObito = 'Tentativa registrada: PACIENTE FALECEU. AVISAR CCIH no mesmo dia.'
        . (in_array('faleceu', enf_resultados_terminais(), true) ? ' A vigilância deste paciente foi encerrada.' : '');

    if ($op === 'tentativa') {
        core_require('ccih.manage');
        $fase = in_array($_POST['fase'] ?? '', ['d30', 'd60', 'd90'], true) ? (string) $_POST['fase'] : 'd30';
        $res  = (string) ($_POST['resultado'] ?? '');
        if (!isset(enf_resultados()[$res])) {
            Flash::set('error', 'Escolha o resultado da tentativa.');
            core_redirect($voltar);
        }
        // Falou com o paciente? Então é o questionário (que já grava a
        // tentativa de sucesso) ou o formulário do retorno de 60/90 dias. Uma
        // tentativa de sucesso avulsa deixava o status "realizado" sem nenhuma
        // resposta: o paciente saía da fila de ligação e nunca recebia alerta.
        if (enf_resultado_sucesso($res)) {
            Flash::set('error', $fase === 'd30'
                ? 'Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.'
                : 'Conseguiu falar com o paciente? Registre pelo formulário do retorno de ' . substr($fase, 1) . ' dias.');
            core_redirect($voltar);
        }
        $data = $dataPost('data', 'da tentativa', date('Y-m-d'));
        DB::execute(
            'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, observacao, created_by)
             VALUES (?,?,?,?,?,?,?)',
            [$id, $fase, $data, $res, 0,
             mb_substr(trim((string) ($_POST['observacao'] ?? '')), 0, 500) ?: null, enf_uid()]
        );
        if ($res === 'faleceu') {
            Flash::set('warning', $avisoObito);
        } elseif (in_array($res, enf_resultados_terminais(), true)) {
            Flash::set('success', 'Tentativa registrada. A vigilância deste paciente foi encerrada (' . enf_resultados()[$res][0] . '): não é preciso ligar de novo.');
        } else {
            Flash::set('success', 'Tentativa registrada.');
        }
        core_redirect($voltar);
    }

    if ($op === 'questionario') {
        core_require('ccih.manage');
        $res = $enum('contato_resultado', ['atendeu', 'whatsapp']) ?? 'atendeu';
        $cd  = $dataPost('contato_data', 'do contato', date('Y-m-d'));
        $resp = [
            $simNao('febre'), $simNao('vermelhidao'), $simNao('dor'),
            $enum('secrecao', ['nao', 'clara', 'pus']), $simNao('ferida_abriu'), $simNao('antibiotico'),
            $enum('retorno_medico', ['nao', 'rotina', 'extra', 'reinternacao', 'reoperacao']),
        ];
        // O roteiro manda fazer TODAS as perguntas. Pergunta sem resposta
        // (NULL = "não perguntado") contava como "não" e o alerta saía "Sem
        // queixas" sem ter perguntado. Ligação interrompida = tentativa
        // ("PACIENTE DESLIGOU"), não questionário. (Regra configurável pela
        // CCIH: enf_questionario_exige_todas.)
        if (enf_questionario_exige_todas() && in_array(null, $resp, true)) {
            Flash::set('error', 'Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU).');
            core_redirect($voltar);
        }
        // Questionário com data ANTES do marco numa cirurgia cujo contato de 30
        // dias já foi feito a partir do marco: não substitui esse contato (e
        // apagaria as respostas dele). Para corrigir as respostas, usa-se a
        // data do contato realizado.
        $marco = enf_add_dias($cirurgiaEm, 30);
        $antecipado = enf_antes_de($cd, $marco);
        if ($antecipado) {
            $tentsAgora = DB::query('SELECT * FROM enf_tentativas WHERE cirurgia_id = ? ORDER BY data, id', [$id]);
            if (enf_status($cir, $tentsAgora) === 'realizado') {
                $feitoEm = !empty($cir['contato_data']) && !enf_antes_de((string) $cir['contato_data'], $marco)
                    ? (string) $cir['contato_data'] : '';
                foreach ($tentsAgora as $t) {
                    if ($feitoEm === '' && ($t['fase'] ?? '') === 'd30' && (int) $t['sucesso'] === 1
                        && !enf_antes_de((string) $t['data'], $marco)) {
                        $feitoEm = (string) $t['data'];
                    }
                }
                Flash::set('error', 'O contato de 30 dias já foi realizado'
                    . ($feitoEm !== '' && enf_data_valida($feitoEm) !== null ? ' em ' . enf_data_br($feitoEm) : '')
                    . '. Um questionário com data antes do 30º dia (' . enf_data_br($marco)
                    . ') não substitui esse contato; para corrigir as respostas, use a data do contato realizado.');
                core_redirect($voltar);
            }
        }
        DB::execute(
            'UPDATE enf_cirurgias SET contato_data=?, contato_resultado=?, febre=?, vermelhidao=?, dor=?,
                    secrecao=?, ferida_abriu=?, antibiotico=?, retorno_medico=?, observacoes=? WHERE id=?',
            [
                $cd, $res, ...$resp,
                mb_substr(trim((string) ($_POST['observacoes'] ?? '')), 0, 5000) ?: null, $id,
            ]
        );
        // Garante uma tentativa de sucesso na fase d30 (para o histórico e a
        // contagem de ligações do relatório), sem duplicar se já houver uma do
        // mesmo lado do marco de 30 dias: um questionário antecipado não fecha
        // a vigilância (enf_status), e o questionário feito depois do marco
        // precisa da sua própria tentativa.
        $temSucesso = DB::queryOne(
            "SELECT id FROM enf_tentativas WHERE cirurgia_id=? AND fase='d30' AND sucesso=1 AND data "
            . ($antecipado ? '<' : '>=') . ' ? LIMIT 1',
            [$id, $marco]
        );
        if ($temSucesso === null) {
            DB::execute(
                "INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, created_by)
                 VALUES (?, 'd30', ?, ?, 1, ?)", [$id, $cd, $res, enf_uid()]
            );
        }
        Flash::set('success', $antecipado
            ? 'Questionário registrado ANTES do 30º dia: o alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a partir de '
              . enf_data_br($marco) . '.'
            : 'Questionário de 30 dias registrado. Confira o alerta.');
        core_redirect($voltar);
    }

    if ($op === 'c60' || $op === 'c90') {
        core_require('ccih.manage');
        $dias = $op === 'c60' ? 60 : 90;
        // Retornos de 60/90 dias são só da cirurgia com prótese (enf_derivar:
        // 'na' sem prótese); a ficha nem mostra o formulário. Antes, um envio
        // montado à mão gravava o retorno e dizia que ele "continua pendente".
        if ((int) $cir['protese'] !== 1) {
            Flash::set('error', "Cirurgia sem prótese: não há retorno de {$dias} dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.");
            core_redirect($voltar);
        }
        $fase = 'd' . $dias;
        $pref = 'contato' . $dias;
        $res  = $enum('resultado', array_keys(enf_resultados())) ?? 'atendeu';
        $cd   = $dataPost('data', 'do retorno', date('Y-m-d'));
        $falou = enf_resultado_sucesso($res);
        // O retorno só é fechado quando alguém FALOU com o paciente: uma
        // ligação sem sucesso vira só uma tentativa (o retorno continua
        // pendente). Sinais sem resposta gravam NULL ("não perguntado"), não
        // "Não".
        if ($falou) {
            DB::execute(
                "UPDATE enf_cirurgias SET {$pref}_data=?, {$pref}_resultado=?, {$pref}_sinais=? WHERE id=?",
                [$cd, $res, $simNao('sinais'), $id]
            );
        }
        DB::execute(
            'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, created_by) VALUES (?,?,?,?,?,?)',
            [$id, $fase, $cd, $res, $falou ? 1 : 0, enf_uid()]
        );
        $marco = enf_add_dias($cirurgiaEm, $dias);
        if (!$falou) {
            Flash::set($res === 'faleceu' ? 'warning' : 'success', $res === 'faleceu'
                ? $avisoObito
                : "Tentativa registrada; o retorno de {$dias} dias continua pendente.");
        } elseif (enf_antes_de($cd, $marco)) {
            Flash::set('success', "Retorno de {$dias} dias registrado ANTES do {$dias}º dia: continua pendente — ligue de novo a partir de "
                . enf_data_br($marco) . '.');
        } else {
            Flash::set('success', "Retorno de {$dias} dias registrado.");
        }
        core_redirect($voltar);
    }

    if ($op === 'ccih') {
        core_require('ccih.classify');
        DB::execute(
            'UPDATE enf_cirurgias SET classificacao=?, data_diagnostico=?, notificado=?, responsavel_ccih=? WHERE id=?',
            [
                $enum('classificacao', array_keys(enf_classificacoes())),
                $dataPost('data_diagnostico', 'do diagnóstico', null),
                $enum('notificado', ['sim', 'nao', 'na']),
                mb_substr(trim((string) ($_POST['responsavel_ccih'] ?? '')), 0, 160) ?: null,
                $id,
            ]
        );
        Flash::set('success', 'Avaliação da CCIH salva.');
        core_redirect($voltar);
    }

    if ($op === 'excluir') {
        core_require('ccih.manage');
        DB::execute('DELETE FROM enf_cirurgias WHERE id = ?', [$id]);
        Flash::set('success', 'Cirurgia excluída.');
        core_redirect(core_module_url('enfermagem', ['page' => 'pacientes']));
    }

    core_redirect($voltar);
}

$c = enf_derivar($cir);
$podeMexer   = core_can('ccih.manage');
$podeCcih    = core_can('ccih.classify');
$statusMeta  = enf_status_meta();
$alertaMeta  = enf_alerta_meta();
$temContato  = !empty($c['contato_data']);
// Contato gravado antes do marco de 30 dias não fecha a vigilância
// (enf_status): a ficha avisa e o campo de data volta para hoje, para a
// ligação nova não herdar a data antiga.
$contatoAntecipado = $temContato && enf_antes_de((string) $c['contato_data'], (string) $c['_ligar_a_partir']);
$exige7      = enf_questionario_exige_todas();
// Limites dos campos de data de algo que já aconteceu (contato, tentativa,
// retornos, diagnóstico): da data da cirurgia até hoje — o navegador já avisa
// ano digitado com 2 dígitos ou no futuro; o servidor confere de novo.
$dataMin = enf_data_valida((string) $c['data_cirurgia']) ?? (enf_ano_minimo() . '-01-01');
$limData = 'min="' . core_e($dataMin) . '" max="' . date('Y-m-d') . '"';

$selNota = static function (?int $v, string $name, bool $enabled, bool $obrigatorio = false): string {
    $dis = ($enabled ? '' : 'disabled') . ($obrigatorio ? ' required' : '');
    $o = static fn ($val, $lbl) => '<option value="' . $val . '"' . ($v === ($val === '' ? null : (int) $val) ? ' selected' : '') . '>' . $lbl . '</option>';
    return '<select class="form-select form-select-sm" name="' . $name . '" ' . $dis . '>'
        . $o('', '—') . $o('1', 'Sim') . $o('0', 'Não') . '</select>';
};

ob_start(); ?>
<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
    <div class="d-flex align-items-center gap-2 min-w-0">
        <a class="btn btn-outline-secondary btn-sm" href="<?= core_module_url('enfermagem', ['page' => 'pacientes']) ?>"><i class="bi bi-arrow-left"></i></a>
        <h1 class="h4 mb-0 text-truncate"><?= core_e($c['paciente']) ?></h1>
    </div>
    <div class="d-flex gap-2">
        <?php if ($podeMexer): ?>
            <a class="btn btn-outline-secondary btn-sm" href="<?= core_module_url('enfermagem', ['page' => 'editar', 'id' => $id]) ?>"><i class="bi bi-pencil me-1"></i>Editar</a>
        <?php endif; ?>
    </div>
</div>

<div class="row g-3">
    <!-- Coluna esquerda: identificação + status -->
    <div class="col-12 col-lg-4">
        <div class="card mb-3">
            <div class="card-body">
                <div class="d-flex flex-wrap gap-2 mb-3">
                    <span class="badge <?= $statusMeta[$c['_status']][1] ?>"><?= $statusMeta[$c['_status']][0] ?></span>
                    <span class="badge <?= $alertaMeta[$c['_alerta']][1] ?>"><?= $alertaMeta[$c['_alerta']][0] ?></span>
                    <?php if ($c['_protese']): ?><span class="badge text-bg-dark"><i class="bi bi-shield-plus me-1"></i>Prótese · 90 dias</span><?php endif; ?>
                </div>
                <dl class="row mb-0 small">
                    <dt class="col-5 text-muted">Cirurgia</dt><dd class="col-7"><?= enf_data_br($c['data_cirurgia']) ?></dd>
                    <dt class="col-5 text-muted">Procedimento</dt><dd class="col-7"><?= core_e($c['procedimento']) ?></dd>
                    <dt class="col-5 text-muted">Médico</dt><dd class="col-7"><?= core_e($c['medico']) ?></dd>
                    <dt class="col-5 text-muted">Celular</dt><dd class="col-7">
                        <?php if ($c['celular']): ?><a href="tel:<?= core_e($c['celular']) ?>"><?= core_e($c['celular']) ?></a><?php else: ?><span class="text-muted">—</span><?php endif; ?>
                    </dd>
                    <dt class="col-5 text-muted">E-mail</dt><dd class="col-7 text-truncate"><?= $c['email'] ? core_e($c['email']) : '<span class="text-muted">—</span>' ?></dd>
                    <dt class="col-5 text-muted">Ligar a partir de</dt><dd class="col-7"><?= enf_data_br($c['_ligar_a_partir']) ?></dd>
                    <dt class="col-5 text-muted">Vigiar até</dt><dd class="col-7"><?= enf_data_br($c['_vigiar_ate']) ?></dd>
                </dl>
            </div>
        </div>

        <!-- Histórico de tentativas -->
        <div class="card mb-3">
            <div class="card-header d-flex justify-content-between align-items-center">
                <span><i class="bi bi-clock-history me-1"></i>Tentativas</span>
                <span class="badge text-bg-light border"><?= count($c['_tentativas']) ?></span>
            </div>
            <?php if (!$c['_tentativas']): ?>
                <div class="card-body text-muted small text-center py-3">Nenhuma ligação registrada ainda.</div>
            <?php else: ?>
            <ul class="list-group list-group-flush small">
                <?php foreach ($c['_tentativas'] as $t):
                    $lbl = enf_resultados()[$t['resultado']][0] ?? $t['resultado']; ?>
                    <li class="list-group-item">
                        <div class="d-flex justify-content-between">
                            <span><?= enf_data_br($t['data']) ?>
                                <span class="badge text-bg-light border ms-1"><?= strtoupper((string) $t['fase']) ?></span>
                            </span>
                            <span class="<?= (int) $t['sucesso'] === 1 ? 'text-success' : 'text-muted' ?>">
                                <i class="bi <?= (int) $t['sucesso'] === 1 ? 'bi-check-circle' : 'bi-dash-circle' ?>"></i>
                            </span>
                        </div>
                        <div class="text-muted"><?= core_e($lbl) ?></div>
                        <?php if ($t['observacao']): ?><div class="fst-italic"><?= core_e($t['observacao']) ?></div><?php endif; ?>
                    </li>
                <?php endforeach; ?>
            </ul>
            <?php endif; ?>

            <?php if ($podeMexer && $c['_status'] !== 'realizado'): ?>
            <div class="card-body border-top">
                <form method="post" class="row g-2">
                    <?= Csrf::field() ?>
                    <input type="hidden" name="op" value="tentativa">
                    <input type="hidden" name="fase" value="d30">
                    <div class="col-5">
                        <label class="form-label small mb-1">Data</label>
                        <input type="date" class="form-control form-control-sm" name="data" <?= $limData ?> value="<?= date('Y-m-d') ?>">
                    </div>
                    <div class="col-7">
                        <label class="form-label small mb-1">Resultado</label>
                        <select class="form-select form-select-sm" name="resultado">
                            <?php foreach (enf_resultados() as $k => $r): if ($r[1]) { continue; } /* falou? use o questionário */ ?>
                                <option value="<?= $k ?>"><?= core_e($r[0]) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div class="col-12">
                        <input class="form-control form-control-sm" name="observacao" maxlength="500" placeholder="Observação (opcional)">
                    </div>
                    <div class="col-12">
                        <button class="btn btn-outline-primary btn-sm w-100"><i class="bi bi-telephone-plus me-1"></i>Registrar tentativa</button>
                        <div class="form-text">Não conseguiu falar? Registre a tentativa. Se falou, use o questionário ao lado.</div>
                    </div>
                </form>
            </div>
            <?php endif; ?>
        </div>
    </div>

    <!-- Coluna direita: questionário + retornos + CCIH -->
    <div class="col-12 col-lg-8">
        <!-- Questionário de 30 dias -->
        <div class="card mb-3">
            <div class="card-header d-flex justify-content-between align-items-center">
                <span><i class="bi bi-card-checklist me-1"></i>Questionário de 30 dias</span>
                <?php if ($contatoAntecipado): ?><span class="badge text-bg-warning">Contato antecipado em <?= enf_data_br($c['contato_data']) ?> — ligar de novo a partir de <?= enf_data_br($c['_ligar_a_partir']) ?></span>
                <?php elseif ($temContato): ?><span class="badge text-bg-success">Contato em <?= enf_data_br($c['contato_data']) ?></span><?php endif; ?>
            </div>
            <div class="card-body">
                <form method="post" class="row g-3">
                    <?= Csrf::field() ?>
                    <input type="hidden" name="op" value="questionario">
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">Data do contato</label>
                        <input type="date" class="form-control form-control-sm" name="contato_data" <?= $limData ?> <?= $podeMexer ? '' : 'disabled' ?>
                               value="<?= core_e($contatoAntecipado ? date('Y-m-d') : ($c['contato_data'] ?: date('Y-m-d'))) ?>">
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">Como falou</label>
                        <select class="form-select form-select-sm" name="contato_resultado" <?= $podeMexer ? '' : 'disabled' ?>>
                            <option value="atendeu"  <?= ($c['contato_resultado'] ?? '') === 'atendeu' ? 'selected' : '' ?>>Atendeu (telefone)</option>
                            <option value="whatsapp" <?= ($c['contato_resultado'] ?? '') === 'whatsapp' ? 'selected' : '' ?>>WhatsApp / e-mail</option>
                        </select>
                    </div>
                    <div class="col-12"><hr class="my-1"></div>

                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">1. Febre ≥ 37,8 °C</label>
                        <?= $selNota($c['febre'] !== null ? (int) $c['febre'] : null, 'febre', $podeMexer, $exige7) ?>
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">2. Vermelhidão/calor/inchaço</label>
                        <?= $selNota($c['vermelhidao'] !== null ? (int) $c['vermelhidao'] : null, 'vermelhidao', $podeMexer, $exige7) ?>
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">3. Dor piorando</label>
                        <?= $selNota($c['dor'] !== null ? (int) $c['dor'] : null, 'dor', $podeMexer, $exige7) ?>
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">4. Secreção (líquido)</label>
                        <select class="form-select form-select-sm" name="secrecao" <?= $exige7 ? 'required' : '' ?> <?= $podeMexer ? '' : 'disabled' ?>>
                            <option value="">—</option>
                            <?php foreach (enf_secrecao_opcoes() as $k => $lbl): ?>
                                <option value="<?= $k ?>" <?= ($c['secrecao'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">5. Ferida abriu</label>
                        <?= $selNota($c['ferida_abriu'] !== null ? (int) $c['ferida_abriu'] : null, 'ferida_abriu', $podeMexer, $exige7) ?>
                    </div>
                    <div class="col-6 col-md-4">
                        <label class="form-label small fw-semibold">6. Usou antibiótico</label>
                        <?= $selNota($c['antibiotico'] !== null ? (int) $c['antibiotico'] : null, 'antibiotico', $podeMexer, $exige7) ?>
                    </div>
                    <div class="col-12 col-md-8">
                        <label class="form-label small fw-semibold">7. Voltou ao médico</label>
                        <select class="form-select form-select-sm" name="retorno_medico" <?= $exige7 ? 'required' : '' ?> <?= $podeMexer ? '' : 'disabled' ?>>
                            <option value="">—</option>
                            <?php foreach (enf_retorno_opcoes() as $k => $lbl): ?>
                                <option value="<?= $k ?>" <?= ($c['retorno_medico'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div class="col-12">
                        <label class="form-label small fw-semibold">Observações (nas palavras do paciente)</label>
                        <textarea class="form-control form-control-sm" name="observacoes" rows="2" <?= $podeMexer ? '' : 'disabled' ?>><?= core_e($c['observacoes'] ?? '') ?></textarea>
                    </div>
                    <?php if ($podeMexer): ?>
                    <div class="col-12">
                        <button class="btn btn-primary btn-sm"><i class="bi bi-check-lg me-1"></i>Salvar questionário</button>
                        <span class="text-muted small ms-2">O alerta é calculado automaticamente a partir das respostas.</span>
                    </div>
                    <?php endif; ?>
                </form>
            </div>
        </div>

        <?php if ($c['_protese']): ?>
        <!-- Retornos 60/90 dias (prótese) -->
        <div class="row g-3 mb-1">
            <?php foreach (['c60' => ['60', $c['_r60'], 'contato60'], 'c90' => ['90', $c['_r90'], 'contato90']] as $op => [$dias, $estado, $pref]): ?>
            <div class="col-12 col-md-6">
                <div class="card h-100">
                    <div class="card-header d-flex justify-content-between align-items-center">
                        <span>Retorno de <?= $dias ?> dias</span>
                        <?php
                        [$txt, $badge] = [
                            'realizado' => ['Realizado', 'text-bg-success'],
                            'vencido'   => ['Vencido — ligar', 'text-bg-warning'],
                            'encerrado' => ['Encerrado', 'text-bg-dark'],
                        ][$estado] ?? ['Aguardando', 'text-bg-light border'];
                        ?>
                        <span class="badge <?= $badge ?>"><?= $txt ?></span>
                    </div>
                    <div class="card-body">
                        <form method="post" class="row g-2">
                            <?= Csrf::field() ?>
                            <input type="hidden" name="op" value="<?= $op ?>">
                            <div class="col-12 small text-muted">Ligar a partir de <?= enf_data_br($op === 'c60' ? $c['_ligar_60'] : $c['_ligar_90']) ?></div>
                            <div class="col-6">
                                <label class="form-label small mb-1">Data do contato</label>
                                <input type="date" class="form-control form-control-sm" name="data" <?= $limData ?> <?= $podeMexer ? '' : 'disabled' ?>
                                       value="<?= core_e($estado === 'realizado' && $c[$pref . '_data'] ? $c[$pref . '_data'] : date('Y-m-d')) ?>">
                            </div>
                            <div class="col-6">
                                <label class="form-label small mb-1">Resultado</label>
                                <select class="form-select form-select-sm" name="resultado" <?= $podeMexer ? '' : 'disabled' ?>>
                                    <?php foreach (enf_resultados() as $k => $r): ?>
                                        <option value="<?= $k ?>" <?= ($estado === 'realizado' ? ($c[$pref . '_resultado'] ?? 'atendeu') : 'atendeu') === $k ? 'selected' : '' ?>><?= core_e($r[0]) ?></option>
                                    <?php endforeach; ?>
                                </select>
                            </div>
                            <div class="col-12">
                                <label class="form-label small mb-1">Sinais de infecção relatados?</label>
                                <?= $selNota($estado === 'realizado' && $c[$pref . '_sinais'] !== null ? (int) $c[$pref . '_sinais'] : null, 'sinais', $podeMexer) ?>
                            </div>
                            <?php if ($podeMexer): ?>
                            <div class="col-12"><button class="btn btn-outline-primary btn-sm w-100">Salvar retorno de <?= $dias ?> dias</button></div>
                            <?php endif; ?>
                        </form>
                    </div>
                </div>
            </div>
            <?php endforeach; ?>
        </div>
        <?php endif; ?>

        <!-- Avaliação da CCIH -->
        <div class="card mb-3 border-primary-subtle">
            <div class="card-header bg-primary-subtle"><i class="bi bi-clipboard2-pulse me-1"></i>Avaliação da CCIH</div>
            <div class="card-body">
                <?php if (!$podeCcih): ?>
                    <p class="small text-muted mb-2">Preenchida apenas pela enfermeira ou médico da CCIH.</p>
                <?php endif; ?>
                <form method="post" class="row g-3">
                    <?= Csrf::field() ?>
                    <input type="hidden" name="op" value="ccih">
                    <div class="col-12 col-md-6">
                        <label class="form-label small fw-semibold">Classificação (ANVISA)</label>
                        <select class="form-select form-select-sm" name="classificacao" <?= $podeCcih ? '' : 'disabled' ?>>
                            <option value="">—</option>
                            <?php foreach (enf_classificacoes() as $k => $lbl): ?>
                                <option value="<?= $k ?>" <?= ($c['classificacao'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div class="col-6 col-md-3">
                        <label class="form-label small fw-semibold">Data do diagnóstico</label>
                        <input type="date" class="form-control form-control-sm" name="data_diagnostico" <?= $limData ?> <?= $podeCcih ? '' : 'disabled' ?>
                               value="<?= core_e($c['data_diagnostico'] ?? '') ?>">
                    </div>
                    <div class="col-6 col-md-3">
                        <label class="form-label small fw-semibold">Notificado?</label>
                        <select class="form-select form-select-sm" name="notificado" <?= $podeCcih ? '' : 'disabled' ?>>
                            <option value="">—</option>
                            <?php foreach (enf_notificacao_opcoes() as $k => $lbl): ?>
                                <option value="<?= $k ?>" <?= ($c['notificado'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <div class="col-12 col-md-8">
                        <label class="form-label small fw-semibold">Responsável na CCIH</label>
                        <input class="form-control form-control-sm" name="responsavel_ccih" maxlength="160" <?= $podeCcih ? '' : 'disabled' ?>
                               value="<?= core_e($c['responsavel_ccih'] ?? '') ?>">
                    </div>
                    <?php if ($podeCcih): ?>
                    <div class="col-12"><button class="btn btn-primary btn-sm"><i class="bi bi-check-lg me-1"></i>Salvar avaliação</button></div>
                    <?php endif; ?>
                </form>
            </div>
        </div>

        <?php if ($podeMexer): ?>
        <form method="post" class="text-end">
            <?= Csrf::field() ?>
            <input type="hidden" name="op" value="excluir">
            <button class="btn btn-outline-danger btn-sm" data-confirm="Excluir esta cirurgia e todo o histórico de ligações? Não dá para desfazer.">
                <i class="bi bi-trash me-1"></i>Excluir cirurgia
            </button>
        </form>
        <?php endif; ?>
    </div>
</div>
<?php
Layout::render(['title' => $c['paciente'], 'content' => (string) ob_get_clean(), 'active' => 'pacientes']);
