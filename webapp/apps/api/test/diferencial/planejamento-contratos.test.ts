/**
 * Diferenciais dos contratos do Planejamento (@unificar/shared →
 * Planejamento): os catálogos, os tipos de nó, o diagrama em branco, as cores
 * dos selos e os limites copiados do PHP, conferidos contra o PHP de verdade
 * (modules/planejamento/lib.php e lib/diagram.php, carregados sem banco e sem
 * sessão), e os textos dos avisos procurados literalmente no código do PHP e
 * nos scripts do módulo. Plano completo em docs/porte-planejamento.md, §8.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Planejamento as P } from '@unificar/shared';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const MODULO = join(RAIZ, 'modules/planejamento');

interface RespostaPhp {
  tiposItem: Record<string, string>;
  statusItem: Record<string, string>;
  prioridades: Record<string, string>;
  prioridadesCartao: Record<string, string>;
  tiposPlano: Record<string, string>;
  statusPlano: Record<string, string>;
  tiposQuadro: Record<string, string>;
  tiposModelo: Record<string, string>;
  tiposDiagrama: Record<string, string>;
  tiposNo: Record<string, { label: string; w: number; h: number; fill: string; stroke: string }>;
  emBranco: unknown;
  maxBytes: number;
  selosStatus: Record<string, string>;
  selosPrioridade: Record<string, string>;
}

/** Carrega só as funções do módulo (sem banco, sem sessão) e devolve o que o teste compara. */
function consultarModulo(): RespostaPhp {
  const codigo = `
    function core_e($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }
    require $argv[1] . '/lib.php';
    require $argv[1] . '/lib/diagram.php';
    $classe = fn (string $html) => preg_match('/text-bg-([a-z ]+)"/', $html, $m) ? $m[1] : '';
    $selosStatus = [];
    foreach (array_merge(array_keys(plan_item_statuses()), array_keys(plan_plan_statuses())) as $s) {
      $selosStatus[$s] = $classe(plan_status_badge($s));
    }
    $selosPrioridade = [];
    foreach (array_keys(plan_card_priorities()) as $p) { $selosPrioridade[$p] = $classe(plan_priority_badge($p)); }
    echo json_encode([
      'tiposItem' => plan_item_kinds(),
      'statusItem' => plan_item_statuses(),
      'prioridades' => plan_priorities(),
      'prioridadesCartao' => plan_card_priorities(),
      'tiposPlano' => plan_plan_kinds(),
      'statusPlano' => plan_plan_statuses(),
      'tiposQuadro' => plan_board_kinds(),
      'tiposModelo' => plan_template_kinds(),
      'tiposDiagrama' => plan_diagram_kinds(),
      'tiposNo' => plan_diagram_node_types(),
      'emBranco' => plan_diagram_default(),
      'maxBytes' => PLAN_DIAGRAM_MAX_BYTES,
      'selosStatus' => $selosStatus,
      'selosPrioridade' => $selosPrioridade,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  `;
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', ['-r', codigo, MODULO], { encoding: 'utf8' });
  return JSON.parse(saida) as RespostaPhp;
}

/** Todo o código do módulo (PHP e os scripts do navegador), para procurar os textos. */
function fonteDoModulo(): string {
  const arquivos: string[] = [];
  const andar = (pasta: string) => {
    for (const e of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = join(pasta, e.name);
      if (e.isDirectory()) andar(caminho);
      else if (/\.(php|js)$/.test(e.name)) arquivos.push(caminho);
    }
  };
  andar(MODULO);
  andar(join(RAIZ, 'assets/planejamento'));
  return arquivos.map((a) => readFileSync(a, 'utf8')).join('\n');
}

describe('catálogos × modules/planejamento/lib.php e lib/diagram.php', () => {
  const php = consultarModulo();

  it('rótulos de item, status, prioridades, planos, quadros, modelos e diagramas (mesma ordem)', () => {
    const pares: [Record<string, string>, Record<string, string>][] = [
      [P.ROTULOS_TIPO_ITEM, php.tiposItem],
      [P.ROTULOS_STATUS_ITEM, php.statusItem],
      [P.ROTULOS_PRIORIDADE_ITEM, php.prioridades],
      [P.ROTULOS_PRIORIDADE_CARTAO, php.prioridadesCartao],
      [P.ROTULOS_TIPO_PLANO, php.tiposPlano],
      [P.ROTULOS_STATUS_PLANO, php.statusPlano],
      [P.ROTULOS_TIPO_QUADRO, php.tiposQuadro],
      [P.ROTULOS_TIPO_MODELO, php.tiposModelo],
      [P.ROTULOS_TIPO_DIAGRAMA, php.tiposDiagrama],
    ];
    for (const [nosso, dele] of pares) {
      expect(Object.entries(nosso)).toEqual(Object.entries(dele));
    }
  });

  it('tipos de nó: rótulo, tamanho e cores (plan_diagram_node_types)', () => {
    const nossos = Object.fromEntries(
      Object.entries(P.TIPOS_NO).map(([t, d]) => [
        t,
        { label: d.rotulo, w: d.w, h: d.h, fill: d.fill, stroke: d.stroke },
      ]),
    );
    expect(Object.entries(nossos)).toEqual(Object.entries(php.tiposNo));
  });

  it('o diagrama em branco e o limite de 2 MB', () => {
    expect(P.DIAGRAMA_EM_BRANCO).toEqual(php.emBranco);
    expect(P.LIMITES_PLANEJAMENTO.diagramaMaxBytes).toBe(php.maxBytes);
  });

  it('cores dos selos de status e de prioridade', () => {
    expect(P.CORES_SELO_STATUS).toEqual(php.selosStatus);
    expect(P.CORES_SELO_PRIORIDADE).toEqual(php.selosPrioridade);
  });
});

describe('limites e padrões no código do PHP', () => {
  const fonte = fonteDoModulo();

  it('limites dos modelos e da miniatura (templates.php, diagrams.php)', () => {
    const L = P.LIMITES_PLANEJAMENTO;
    expect(fonte).toContain(`const PLAN_TPL_MAX_BYTES = ${L.modeloMaxBytes};`);
    expect(fonte).toContain(`const PLAN_TPL_MAX_NODES = ${L.modeloMaxNos};`);
    expect(fonte).toContain(`const PLAN_TPL_MAX_EDGES = ${L.modeloMaxArestas};`);
    expect(fonte).toContain(`const PDG_THUMB_MAX_BYTES = ${L.miniaturaMaxBytes};`);
  });

  it('colunas padrão do quadro em branco e o próximo tipo (lib.php, api.php)', () => {
    for (const c of P.COLUNAS_PADRAO_QUADRO) {
      expect(fonte).toContain(
        c.is_done
          ? `['name' => '${c.name}', 'color' => '${c.color}', 'is_done' => 1]`
          : `['name' => '${c.name}', 'color' => '${c.color}']`,
      );
    }
    const proximo = Object.entries(P.PROXIMO_TIPO)
      .map(([de, para]) => `'${de}' => '${para}'`)
      .join(', ');
    expect(fonte).toContain(`$next = [${proximo}];`);
  });

  it('pesos da prioridade (lib.php:497)', () => {
    expect(fonte).toContain("$weights = ['low' => 1, 'medium' => 2, 'high' => 3];");
  });
});

describe('textos dos avisos × código do PHP', () => {
  const fonte = fonteDoModulo();
  const M = P.MENSAGENS_PLANEJAMENTO;

  /** Os que só existem no app novo (divergências XPL). */
  const NOVOS = new Set<string>([
    'confirmeExclusaoQuadro',
    'erroGravarDiagrama',
    'custoGrande',
    'ordemGrande',
    // Revisão, rodada 1: tetos dos diagramas grandes (XPL31), "salvar como novo" do
    // conflito (XPL5) e a regra de outra pessoa no navegador (web1-01).
    'diagramaPesadoEmAndamento',
    'diagramasPesadosOcupado',
    'diagramaSalvoComoNovo',
    'outraPessoaNaTela',
    // Revisão, rodada 2: Propriedades depois de um desenho não salvo (web2-03).
    'propriedadesDesenhoNaoSalvo',
    // Correção das correções: outro salvamento da mesma pessoa em andamento (vc-carga-01).
    'salvamentoEmAndamento',
  ]);
  /** Os que o PHP monta com uma constante ou com marcação (o texto pronto não aparece literal). */
  const MONTADOS = new Set<string>(['modeloGrande', 'modeloDiagramaArestasDemais', 'semBurndown']);

  const fixos: [string, string][] = [];
  for (const [chave, texto] of Object.entries(M) as [string, unknown][]) {
    if (typeof texto === 'string' && !NOVOS.has(chave) && !MONTADOS.has(chave)) fixos.push([chave, texto]);
  }

  it.each(fixos)('%s aparece literalmente no PHP', (_chave, texto) => {
    expect(fonte).toContain(texto);
  });

  it('os montados: as partes literais e as constantes', () => {
    expect(fonte).toContain(
      "'O conteúdo do modelo é grande demais (máximo de ' . (int) (PLAN_TPL_MAX_BYTES / 1024) . ' KB).'",
    );
    expect(fonte).toContain(
      "'O diagrama tem conexões demais — o máximo por modelo é ' . PLAN_TPL_MAX_EDGES . '.'",
    );
    // A tela do PHP põe "início" e "duração da sprint" em negrito.
    expect(
      M.semBurndown
        .replace('início', '<strong>início</strong>')
        .replace('duração da sprint', '<strong>duração da sprint</strong>'),
    ).toBe(
      'Defina o <strong>início</strong> e a <strong>duração da sprint</strong> em Configurar para ver o burndown.',
    );
    expect(fonte).toContain(
      'Defina o <strong>início</strong> e a <strong>duração da sprint</strong> em Configurar para ver o burndown.',
    );
  });

  it('os que recebem valores: as partes literais', () => {
    const partes: string[] = [
      'Plano criado a partir do modelo "',
      'Status alterado para "',
      "' e seus ' + n + ' subitem(ns)'",
      'Quadro criado a partir do modelo "',
      "'Limite WIP da coluna \"' . $column['name'] . '\" excedido ('",
      "'A coluna tem ' . $count . ' cartão(ões). Escolha a coluna de destino para movê-los.'",
      "'Versão ' . $v . ' restaurada como versão ' . $version . '.'",
      "'Restaurado da versão ' . $v",
      "'Criado a partir do modelo \"' . $tpl['name'] . '\"'",
      "'Modelo \"' . $name . '\" atualizado com o diagrama atual.'",
      "'Modelo \"' . $name . '\" criado a partir deste diagrama.'",
      "Restaurar a versão <?= (int) $v['version'] ?>? Uma nova versão será criada.",
      "'Diagrama salvo (versão ' + resp.version + ').'",
      "'O diagrama tem ' . count($data['nodes']) . ' elementos — o máximo por modelo é ' . PLAN_TPL_MAX_NODES . '.'",
      "'O elemento nº ' . ((int) $i + 1) . ' do diagrama é inválido.'",
      "'A conexão nº ' . ((int) $i + 1) . ' do diagrama é inválida.'",
      "Nenhum quadro<?= $scope === 'archived' ? ' arquivado' : '' ?>.",
    ];
    for (const p of partes) expect(fonte).toContain(p);
  });
});
