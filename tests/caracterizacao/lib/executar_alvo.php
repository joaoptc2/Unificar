<?php
/**
 * Executor de UM alvo numa data de referência — sempre num subprocesso.
 *
 * Quem chama é o gerar.php, um processo por (alvo, data). O isolamento não é
 * luxo: o config.php da manutenção declara funções globais (redirect, url,
 * paginate...) e constantes, o Perms guarda cache estático, e o relógio da
 * libfaketime é fixado na partida do processo. Rodar dois alvos no mesmo
 * processo faria um contaminar o outro — e o golden registraria a
 * contaminação como se fosse comportamento.
 *
 * Uso (interno):  php executar_alvo.php <alvo> <hoje> <arquivo_saida>
 *   O pai já vem com LD_PRELOAD=libfaketime, FAKETIME (epoch congelado),
 *   CARAC_EPOCH (o epoch esperado), UNIFICAR_CONFIG e UNIFICAR_DB_NAME.
 * O resultado vai serializado para <arquivo_saida>, e não para a saída
 * padrão: um echo esquecido no código legado não pode corromper o resultado.
 */

declare(strict_types=1);

[$alvo, $hoje, $arquivoSaida] = array_slice($argv, 1) + [null, null, null];
if (!is_string($alvo) || !preg_match('/^[a-z0-9_]+$/', $alvo) || !is_string($hoje) || !is_string($arquivoSaida)) {
    fwrite(STDERR, "uso interno: php executar_alvo.php <alvo> <hoje> <arquivo_saida>\n");
    exit(2);
}

require __DIR__ . '/comum.php';
require __DIR__ . '/ajudantes.php';

// ---- 1. O relógio está mesmo congelado? -----------------------------------
// Sem esta conferência, uma máquina sem libfaketime geraria o golden com a
// data REAL — e ele passaria a falhar no dia seguinte, ou pior, passaria
// hoje por coincidência. Melhor recusar já.
$esperado = (int) getenv('CARAC_EPOCH');
if ($esperado <= 0 || time() !== $esperado) {
    fwrite(STDERR, "relógio não congelado: time()=" . time() . ", esperado={$esperado}. "
        . "A libfaketime não foi carregada (LD_PRELOAD) neste subprocesso.\n");
    exit(3);
}
if (\Carac\epoch_de($hoje) !== $esperado) {
    fwrite(STDERR, "data de referência {$hoje} não corresponde ao epoch {$esperado}.\n");
    exit(3);
}

// ---- 2. Núcleo, como os scripts/ fazem ------------------------------------
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
require Carac\raiz_app() . '/scripts/_cli.php';
require Carac\raiz_app() . '/core/bootstrap.php';

// O bootstrap manda os erros para storage/logs; aqui eles têm de aparecer
// para quem rodou o gerador (o pai mostra o stderr quando o filho falha).
ini_set('display_errors', 'stderr');
ini_set('log_errors', '0');

if (date_default_timezone_get() !== Carac\FUSO_APP) {
    fwrite(STDERR, 'fuso do app é ' . date_default_timezone_get() . ', esperado ' . Carac\FUSO_APP
        . ". Confira app.timezone em " . CONFIG_FILE . "\n");
    exit(3);
}

$def = require Carac\raiz_carac() . "/alvos/{$alvo}.php";

// ---- 3. Banco congelado na mesma hora, dentro de uma transação ------------
// SET timestamp congela NOW()/CURDATE()/CURRENT_TIMESTAMP da conexão. A
// transação desfeita no fim deixa o banco como estava: as fixtures de uma
// data não vazam para a próxima, e a ordem dos alvos não importa.
$pdo = null;
if (!empty($def['banco'])) {
    $pdo = Core\DB::pdo();
    $pdo->exec('SET timestamp = ' . time());
    $agoraBanco = $pdo->query('SELECT NOW()')->fetchColumn();
    if ($agoraBanco !== date('Y-m-d H:i:s')) {
        fwrite(STDERR, "relógio do banco ({$agoraBanco}) diferente do PHP (" . date('Y-m-d H:i:s') . ").\n");
        exit(3);
    }
    $pdo->beginTransaction();
}

$resultado = [
    'descricao' => (string) ($def['descricao'] ?? ''),
    'largura'   => (int) ($def['largura'] ?? Carac\LARGURA_PADRAO),
    'fixtures'  => null,
    'meta'      => null,
    'casos'     => [],
];

try {
    if (isset($def['preparar'])) {
        ($def['preparar'])($hoje);
    }
    if (isset($def['fixtures'])) {
        $resultado['fixtures'] = Carac\normalizar(($def['fixtures'])());
    }
    if (isset($def['meta'])) {
        $resultado['meta'] = Carac\normalizar(($def['meta'])());
    }

    $vistos = [];
    foreach (($def['casos'])($hoje) as $caso) {
        $id = (string) $caso['id'];
        if (isset($vistos[$id])) {
            throw new RuntimeException("id de caso repetido no alvo {$alvo}: {$id}");
        }
        $vistos[$id] = true;

        // A entrada é fotografada ANTES de rodar: é ela que o porte recebe.
        $entrada = Carac\normalizar($caso['entrada']);
        if (isset($caso['antes'])) {
            ($caso['antes'])();
        }
        $saida = Carac\executar_capturando($caso['executar']);
        if (isset($caso['observar'])) {
            $saida['estado_depois'] = ($caso['observar'])();
        }
        if (isset($def['pos_saida'])) {
            $saida = ($def['pos_saida'])($saida, $caso['entrada']);
        }
        $resultado['casos'][] = [$id, $entrada, Carac\normalizar($saida)];

        if (isset($def['entre_casos'])) {
            ($def['entre_casos'])();
        }
    }
} finally {
    // O relógio continuou PARADO até o último caso? A conferência do início
    // não pega um relógio que volta a andar no meio (uma variável da
    // libfaketime como FAKETIME_STOP_AFTER_SECONDS, ou uma versão que não
    // congela alguma chamada): os primeiros casos sairiam na data certa e os
    // últimos na data real. Conferir de novo no fim fecha essa porta.
    $relogioFinal = time();
    $bancoFinal = $pdo !== null ? $pdo->query('SELECT NOW()')->fetchColumn() : null;
    if ($pdo !== null && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
}

if ($relogioFinal !== $esperado || date_default_timezone_get() !== Carac\FUSO_APP) {
    fwrite(STDERR, "o relógio andou durante a execução do alvo {$alvo}: time()={$relogioFinal}, esperado={$esperado}, "
        . 'fuso=' . date_default_timezone_get() . ". O resultado foi descartado.\n");
    exit(3);
}
if ($bancoFinal !== null && $bancoFinal !== date('Y-m-d H:i:s', $esperado)) {
    fwrite(STDERR, "o relógio do banco andou durante a execução do alvo {$alvo}: NOW()={$bancoFinal}. "
        . "Algum código trocou o SET timestamp da conexão? O resultado foi descartado.\n");
    exit(3);
}

if (file_put_contents($arquivoSaida, serialize($resultado)) === false) {
    fwrite(STDERR, "não consegui gravar {$arquivoSaida}\n");
    exit(1);
}
exit(0);
