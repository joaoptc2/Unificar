<?php
/**
 * Harness dos diferenciais da ENFERMAGEM (Busca Fonada da CCIH): executa as
 * funções de modules/enfermagem/lib.php de verdade, com o núcleo e o banco de
 * testes (UNIFICAR_DB_NAME), e devolve o resultado em JSON para o Vitest
 * comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Nada aqui grava no banco. O "hoje" é o relógio do processo (o mesmo dia do
 * teste, no fuso do config de teste).
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require $raiz . '/modules/enfermagem/lib.php';

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // enf_derivar de uma cirurgia gravada (as chaves derivadas).
        case 'derivar':
            $d = enf_cirurgia((int) $c['id']);
            $saida[] = $d === null ? null : [
                'protese'      => $d['_protese'],
                'ligarAPartir' => $d['_ligar_a_partir'],
                'vigiarAte'    => $d['_vigiar_ate'],
                'ligar60'      => $d['_ligar_60'],
                'ligar90'      => $d['_ligar_90'],
                'status'       => $d['_status'],
                'alerta'       => $d['_alerta'],
                'r60'          => $d['_r60'],
                'r90'          => $d['_r90'],
            ];
            break;

        // Sugestões de médicos (enf_medicos) e procedimentos (enf_procedimentos).
        case 'medicos':
            $saida[] = enf_medicos();
            break;
        case 'procedimentos':
            $saida[] = array_map(
                static fn (array $p): array => ['nome' => (string) $p['nome'], 'protesePadrao' => (int) $p['protese_padrao'] === 1],
                enf_procedimentos((bool) $c['ativos'])
            );
            break;

        // Configuração lida de settings (EF8, EF9).
        case 'configuracao':
            $saida[] = [
                'validos'     => enf_resultados_terminais(),
                'ignorados'   => enf_resultados_terminais_ignorados(),
                'rotulo'      => enf_rotulo_encerrado(),
                'exigeTodas'  => enf_questionario_exige_todas(),
            ];
            break;

        // Percentual formatado (enf_pct).
        case 'pct':
            $saida[] = array_map(static fn ($v): string => enf_pct((float) $v), (array) $c['valores']);
            break;

        default:
            throw new RuntimeException('consulta desconhecida: ' . $c['tipo']);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
