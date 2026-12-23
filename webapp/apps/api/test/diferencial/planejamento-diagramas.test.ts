/**
 * Diferenciais do pacote @unificar/diagramas contra o PHP (lib/diagram.php,
 * plan_template_validate, pdg_file_name, plan_labels_list), com o PHP 8.3
 * local e o 8.4 (o da produção), cada um contra o perfil equivalente:
 *
 *  - documentos bagunçados gerados com semente fixa (números como texto,
 *    is_numeric nas bordas, -0, 1e400, ids repetidos e reservados, ids int e
 *    float, chaves numéricas e repetidas, emoji, U+2028, controles, links
 *    perigosos, pontos como objeto e como lista) → texto canônico, JSON com 4
 *    espaços e o SVG com cinco conjuntos de opções (miniatura, ajustado com
 *    links, exportação, sem id — o prefixo pelo md5 do serialize — e fundo
 *    'none' com classe), byte a byte;
 *  - ida e volta: o texto canônico do app relido pelo PHP devolve o mesmo
 *    texto (o app grava só o que o PHP leria igual), e o do PHP relido pelo app;
 *  - linhas e textos (títulos, notas, nomes), quebra de linhas, números
 *    (number_format, round com 2 casas e o round(round(x, 9)) do progresso)
 *    nas bordas (1,005; 2,675; meios exatos), nomes de arquivo (latinos,
 *    XPL14), modelos de plano/quadro/diagrama e etiquetas.
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  ArrayPhp,
  codificarDiagrama,
  cortarLargura,
  codificarDiagramaBonito,
  decodificarDiagrama,
  decodificarJson,
  deJs,
  ehArray,
  floatJson,
  linhaDiagrama,
  listaEtiquetas,
  nomeArquivoServidor,
  numeroBr,
  numeroSvg,
  quebrarTexto,
  roundPhp,
  svgDoDiagrama,
  textoDiagrama,
  truncarInt,
  validarDiagrama,
  validarModelo,
  type OpcoesSvg,
  type PerfilPhp,
} from '@unificar/diagramas';
import { aleatorio, phpsDoTeste, rodarHarness, type Aleatorio, type CasoPhp } from '../apoio/planejamento';

// ---------------------------------------------------------------- JSON cru com tokens

type No = { cru: string } | null | boolean | number | string | No[] | { entradas: [string, No][] };

function emitir(v: No): string {
  if (v === null || typeof v === 'boolean' || typeof v === 'number') return JSON.stringify(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(emitir).join(',')}]`;
  if ('cru' in v) return v.cru;
  return `{${v.entradas.map(([k, x]) => `${JSON.stringify(k)}:${emitir(x)}`).join(',')}}`;
}

const obj = (o: Record<string, No | undefined>): No => ({
  entradas: Object.entries(o).filter((e): e is [string, No] => e[1] !== undefined),
});

const TEXTOS = [
  'Etapa',
  'Avaliar paciente',
  'Olá, mundo — com acentuação',
  'Linha 1\nLinha 2',
  'CR\r\nLF\rmisto',
  'tab\tno meio',
  'emoji 😀🏥 e 👩‍⚕️',
  'separador\u2028de linha e\u2029parágrafo',
  'zero\u200blargura e\ufeffbom',
  'controle\u0001\u001f\u007f fim',
  'ÁÉÍÓÚ ÇÃÕ çãõ ẞ ß Ǆǅǆ',
  'Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww',
  'iiiiiiiiiiii lllllll jjjj',
  '   espaços   nas   pontas   ',
  'palavraenormesemespaçosquenãocabeemlinhanenhumadoretângulo',
  '<script>alert(1)</script> & "aspas" \'simples\'',
  '',
  ' ',
  '\n\n',
  'só\nquebras\n\n\nno fim\n',
  'Ελληνικά Кириллица 日本語の文章 한국어',
  'x'.repeat(2100),
];

const NUMEROS: No[] = [
  0, 1, 12, 100, 1600, -5, 250, { cru: '12.345' }, { cru: '1.005' }, { cru: '2.675' }, { cru: '0.285' },
  { cru: '-0.004' }, { cru: '-0' }, { cru: '-0.0' }, { cru: '1e2' }, { cru: '1E400' }, { cru: '123456789' },
  { cru: '5.0' }, ' 12 ', '1e2', '5.', '.5', '0x1A', 'abc', '', ' ', '-3.335', '\t7\n', '1_000', true, false,
  null, [], { cru: '99999999999' }, { cru: '-100001' }, { cru: '20001' }, { cru: '9.995' }, { cru: '10.125' },
  { cru: '0.005' }, { cru: '33.335' }, { cru: '4.015' }, { cru: '1.0000000000000002' },
]; // prettier-ignore

const CORES: No[] = [
  '#ABC',
  '#aabbcc',
  '#AABBCC80',
  ' #fff ',
  'none',
  'transparent',
  'NONE',
  'red',
  '#12',
  5,
  null,
  '#1234',
];
const LINKS: No[] = [
  'https://example.com/a?b=1', 'http://example.com', 'mailto:pessoa@example.com', '/index.php?m=planejamento',
  './rel', 'index.php?m=planejamento&page=plans', '?page=plans', '//evil.example', '\\\\evil', '/\\evil',
  'javascript:alert(1)', 'https://example.com/"onmouseover', 'ftp://x', ' https://example.com/espaco ',
  `https://example.com/${'a'.repeat(490)}`, 'https://exa\u0001mple.com', 12, null,
]; // prettier-ignore
const TIPOS = [
  'start',
  'end',
  'process',
  'decision',
  'io',
  'document',
  'database',
  'subprocess',
  'note',
  'text',
  'lane',
  'circle',
  'actor',
];

function gerarNo(r: Aleatorio, ids: No[]): No {
  const tipo = r.chance(0.92) ? r.escolher(TIPOS) : r.escolher<No>(['bogus', 3, null, 'LANE']);
  const o: Record<string, No | undefined> = {
    id: r.chance(0.85) ? r.escolher(ids) : undefined,
    type: tipo,
    x: r.chance(0.8) ? r.inteiro(-200, 1500) + r.inteiro(0, 999) / 1000 : r.escolher(NUMEROS),
    y: r.chance(0.8) ? r.inteiro(-200, 900) + r.inteiro(0, 99) / 100 : r.escolher(NUMEROS),
    w: r.chance(0.6)
      ? r.inteiro(5, 400) + r.inteiro(0, 99) / 100
      : r.chance(0.5)
        ? undefined
        : r.escolher(NUMEROS),
    h: r.chance(0.6)
      ? r.inteiro(5, 260) + r.inteiro(0, 9) / 10
      : r.chance(0.5)
        ? undefined
        : r.escolher(NUMEROS),
    text: r.chance(0.9)
      ? r.escolher(TEXTOS)
      : r.escolher<No>([42, { cru: '1.5e20' }, { cru: '0.1' }, true, false, null, ['a']]),
  };
  if (r.chance(0.3)) o.fill = r.escolher(CORES);
  if (r.chance(0.3)) o.stroke = r.escolher(CORES);
  if (r.chance(0.3)) o.color = r.escolher(CORES);
  if (r.chance(0.3)) o.fontSize = r.escolher<No>([10, 13.7, '18', '13.7', 200, 2, 'x', { cru: '12.0' }]);
  if (r.chance(0.3))
    o.bold = r.escolher<No>([true, false, 'false', 0, '0', 1, '', [], 'sim', { cru: '0.0' }]);
  if (r.chance(0.3)) o.align = r.escolher<No>(['left', 'center', 'right', 'LEFT', 1, null]);
  if (r.chance(0.3)) o.strokeWidth = r.escolher<No>([0, 1.5, '3', 25, -2, { cru: '2.675' }, 'x']);
  if (r.chance(0.25)) o.link = r.escolher(LINKS);
  return obj(o);
}

function gerarAresta(r: Aleatorio, ids: No[]): No {
  const o: Record<string, No | undefined> = {
    id: r.chance(0.6) ? r.escolher<No>(['e1', 'e2', 'e1', 'x y', 7, 'e3', 'aresta-1']) : undefined,
    from: r.escolher(ids),
    to: r.escolher(ids),
  };
  if (r.chance(0.4))
    o.label = r.escolher<No>([
      'Sim',
      'Não',
      '0',
      'rótulo bem comprido que precisa quebrar em várias linhas para caber no retângulo',
      5,
      '',
      'a\nb',
    ]);
  if (r.chance(0.3)) o.fromSide = r.escolher<No>(['top', 'right', 'bottom', 'left', 'TOP', 1]);
  if (r.chance(0.3)) o.toSide = r.escolher<No>(['top', 'right', 'bottom', 'left', 'meio']);
  if (r.chance(0.2)) o.style = r.escolher<No>(['dashed', 'solid', 'DASHED']);
  if (r.chance(0.2)) o.arrow = r.escolher<No>(['end', 'both', 'none', 'start']);
  if (r.chance(0.2)) o.route = r.escolher<No>(['straight', 'ortho']);
  if (r.chance(0.2)) o.color = r.escolher(CORES);
  if (r.chance(0.2)) o.width = r.escolher<No>([1, 0.3, 13, '2.5', { cru: '1.005' }, 'x']);
  if (r.chance(0.3)) {
    const pts: No[] = [];
    const n = r.chance(0.05) ? 60 : r.inteiro(0, 4);
    for (let i = 0; i < n; i++) {
      pts.push(
        r.escolher<No>([
          obj({ x: r.inteiro(-50, 900), y: r.inteiro(-50, 700) + 0.125 }),
          [r.inteiro(0, 900), { cru: '33.335' }],
          obj({ x: '12', y: ' 7 ' }),
          obj({ '0': 5, '1': 6 }),
          obj({ x: 'a', y: 1 }),
          'ponto',
          obj({ x: null, y: 2 }),
        ]),
      );
    }
    o.points = pts;
  }
  return obj(o);
}

function gerarDiagrama(r: Aleatorio): string {
  if (r.chance(0.03))
    return r.escolher(['', 'null', '[]', '"texto"', '{"nodes": "x"}', '{', '[1,2', '{"a":"\\ud800"}']);
  const ids: No[] = [
    'n1',
    'n2',
    'n3',
    'a',
    'b',
    'c',
    'n1',
    7,
    { cru: '8.0' },
    '',
    'id inválido',
    'x'.repeat(41),
    -4,
    'Nó',
    'n5',
  ];
  const nos: No[] = [];
  const quantos = r.chance(0.05) ? r.inteiro(60, 130) : r.inteiro(0, 14);
  for (let i = 0; i < quantos; i++)
    nos.push(r.chance(0.95) ? gerarNo(r, ids) : r.escolher<No>([5, 'no', null, []]));
  const arestas: No[] = [];
  for (let i = 0, n = r.inteiro(0, Math.min(20, quantos * 2)); i < n; i++) arestas.push(gerarAresta(r, ids));
  const canvas = r.chance(0.7)
    ? obj({
        w: r.chance(0.7)
          ? r.escolher<No>([1600, 1200.7, '2000', 150, 30000, { cru: '1599.995' }])
          : undefined,
        h: r.chance(0.7) ? r.escolher<No>([1000, 800.4, '900', 10]) : undefined,
        grid: r.chance(0.5) ? r.escolher<No>([20, 0, 10.9, 500, '15']) : undefined,
        bg: r.chance(0.5) ? r.escolher(CORES) : undefined,
      })
    : r.escolher<No>([null, 'x', []]);
  const entradas: [string, No][] = [
    ['v', 1],
    ['canvas', canvas],
    ['nodes', r.chance(0.08) ? obj({ k1: nos[0] ?? null, '3': nos[1] ?? null }) : nos],
    ['edges', arestas],
  ];
  if (r.chance(0.1)) entradas.push(['nodes', nos.slice().reverse()]);
  return emitir({ entradas });
}

const OPCOES_SVG: OpcoesSvg[] = [
  { thumb: true, links: false, id: 'pdt7' },
  { fit: true, width: '100%', height: '100%', links: true, id: 'pdv' },
  { fit: true, links: true, id: 'pd' },
  {},
  { bg: 'none', padding: 5, class: 'a"b', id: '9x', width: '<w>' },
];

// ---------------------------------------------------------------- os testes

const phps = phpsDoTeste();

describe.each(phps)('diagramas contra o PHP $perfil.versao', ({ perfil, bin }) => {
  const r = aleatorio(perfil.versao === '8.3' ? 20261222 : 20261223);
  const brutos = Array.from({ length: 260 }, () => gerarDiagrama(r));

  it('validação, texto canônico, JSON com 4 espaços e SVG (5 opções) iguais byte a byte', () => {
    const casos: CasoPhp[] = brutos.map((bruto) => ({ tipo: 'diagrama', bruto, svg: OPCOES_SVG }));
    const php = rodarHarness<{ canonico: string; bonito: string; svgs: string[]; decodificado: string }>(
      bin,
      casos,
    );
    let svgsConferidos = 0;
    brutos.forEach((bruto, i) => {
      const d = decodificarJson(bruto, 32);
      const arr = d !== undefined && ehArray(d) ? d : new ArrayPhp();
      const v = validarDiagrama(arr, perfil);
      expect(codificarDiagrama(v), `canônico do caso ${i}: ${bruto.slice(0, 200)}`).toBe(php[i]!.canonico);
      expect(codificarDiagramaBonito(v), `bonito do caso ${i}`).toBe(php[i]!.bonito);
      expect(codificarDiagrama(decodificarDiagrama(bruto, perfil)), `decode do caso ${i}`).toBe(
        php[i]!.decodificado,
      );
      OPCOES_SVG.forEach((op, j) => {
        expect(svgDoDiagrama(arr, op, perfil), `svg ${j} do caso ${i}: ${bruto.slice(0, 200)}`).toBe(
          php[i]!.svgs[j],
        );
        svgsConferidos++;
      });
    });
    expect(svgsConferidos).toBe(brutos.length * OPCOES_SVG.length);
  });

  it('ida e volta: o texto canônico do app é lido igual pelo PHP e pelo app (e pelo caminho do editor)', () => {
    // O PHP não é idempotente com o -0: o canônico de um -0.0 sai "-0", e relido
    // (json_decode("-0") é int 0) sai "0". O que vale é ler igual nos dois lados.
    const textos = brutos.map((b) => codificarDiagrama(decodificarDiagrama(b, perfil)));
    const doEditor = textos.map((t) => codificarDiagrama(validarDiagrama(deJs(JSON.parse(t)), perfil)));
    const php = rodarHarness<string>(bin, [
      ...textos.map((texto) => ({ tipo: 'reler', texto })),
      ...doEditor.map((texto) => ({ tipo: 'reler', texto })),
    ]);
    textos.forEach((t, i) =>
      expect(codificarDiagrama(decodificarDiagrama(t, perfil)), `releitura ${i}`).toBe(php[i]),
    );
    doEditor.forEach((t, i) => {
      expect(codificarDiagrama(decodificarDiagrama(t, perfil)), `editor ${i}`).toBe(php[textos.length + i]);
      // o objeto do editor validado de novo é estável: gravar de novo não muda nada
      expect(t, `editor estável ${i}`).toBe(php[textos.length + i]);
    });
  });

  it('linhas, textos e quebra de linhas', () => {
    const valores: unknown[] = [...TEXTOS, 12, 1.5, true, false, null, ['x'], 1e20, 0.1, -0];
    const casos: CasoPhp[] = [];
    for (const v of valores) {
      for (const max of [5, 200, 255])
        casos.push({ tipo: 'linha', valor: v, max }, { tipo: 'texto', valor: v, max });
    }
    for (const t of TEXTOS)
      for (const largura of [10, 60, 133.5, 220])
        casos.push({ tipo: 'quebra', texto: t, largura, fs: 12 + (largura % 3) });
    // carga1-01: a largura acumulada da linha (quebra linear) dá as mesmas linhas
    // que medir a tentativa inteira, mesmo com centenas de palavras na mesma linha,
    // larguras de todo tipo e somas em ponto flutuante longas
    const rq = aleatorio(perfil.versao === '8.3' ? 9183 : 9184);
    const silabas = ['a', 'iW', 'mé', 'ç', 'lj', 'Ãõ', 'f-t', 'MW@', 'x', '😀', '日本', "i'.", 'Ω'];
    for (let i = 0; i < 40; i++) {
      const palavras = Array.from({ length: rq.inteiro(50, 450) }, () =>
        Array.from({ length: rq.inteiro(1, 6) }, () => rq.escolher(silabas)).join(''),
      );
      const texto = palavras.join(rq.chance(0.2) ? '  ' : ' ') + (rq.chance(0.3) ? '\nfim de parágrafo' : '');
      for (const largura of [7.5, 133.5, 2000, 20000])
        casos.push({ tipo: 'quebra', texto, largura, fs: rq.escolher([9, 11.5, 14, 22.25]) });
    }
    casos.push({ tipo: 'quebra', texto: 'a '.repeat(1000), largura: 19984, fs: 14 });
    const php = rodarHarness<unknown>(bin, casos);
    casos.forEach((c, i) => {
      const v = deJs(c.valor);
      const ts =
        c.tipo === 'linha'
          ? linhaDiagrama(v, c.max as number, perfil)
          : c.tipo === 'texto'
            ? textoDiagrama(v, c.max as number, perfil)
            : quebrarTexto(c.texto as string, c.largura as number, c.fs as number, perfil);
      expect(ts, `${c.tipo} ${JSON.stringify(c).slice(0, 120)}`).toEqual(php[i]);
    });
  });

  it('fid1-01: os cortes com mb_strimwidth (36, 40, 60, 90, 110) com emoji, CJK e símbolos, iguais ao PHP', () => {
    const rc = aleatorio(perfil.versao === '8.3' ? 3101 : 3102);
    // um representante de cada faixa larga do mbstring e vizinhos estreitos (o 8.3 e o 8.4 diferem
    // em 2630-2637 e 268a-268f), além do que os revisores acharam: ✅ ⭐ ❌ ⚡ 🚀 ⌚
    const amostra = [
      '✅', '⭐', '❌', '⚡', '🚀', '⌚', '⌛', '☰', '⚊', '☔', '♈', '⚓', '⛔', '⬛', '〇', 'ぁ', '日', '한', '𠀀',
      '𖿠', '🀄', '🃏', '🆎', '🌀', '🧀', '🫠', 'a', 'Á', 'ç', '—', '…', '·', '☀', '♥', '✓', '☺', '€', ' ',
    ]; // prettier-ignore
    const casos: CasoPhp[] = [];
    const textos = [
      '✅ Revisar protocolos ' + '🚀'.repeat(30),
      'Sonda-RV1 ⭐ ' + '⭐'.repeat(30),
      'Ação ' + '🚀'.repeat(20),
      'Plano 日本語の文章と한국어 ' + '❌⚡⌚'.repeat(10),
      ...TEXTOS,
    ];
    for (let i = 0; i < 120; i++) {
      textos.push(Array.from({ length: rc.inteiro(10, 80) }, () => rc.escolher(amostra)).join(''));
    }
    for (const texto of textos)
      for (const largura of [36, 40, 60, 90, 110]) casos.push({ tipo: 'corte', texto, largura });
    const php = rodarHarness<string>(bin, casos);
    casos.forEach((c, i) => {
      expect(
        cortarLargura(c.texto as string, c.largura as number, '…', perfil),
        `${String(c.largura)}: ${c.texto as string}`,
      ).toBe(php[i]);
    });
  });

  it('números: number_format, round(·, 2) e round(round(·, 9)) nas bordas', () => {
    const r2 = aleatorio(77);
    const vs: number[] = [
      1.005,
      2.675,
      0.285,
      1.955,
      5.055,
      -1.005,
      -0.285,
      40.49999999999999,
      0.5,
      1.5,
      2.5,
      -2.5,
      125.325,
      1e15 + 0.3,
      0.1 + 0.2,
      -0.004,
      1234567.895,
      99.995,
    ];
    for (let i = 0; i < 1500; i++) {
      const a = r2.inteiro(-100000, 100000) / 100;
      const b = r2.inteiro(0, 2000000) / 100;
      vs.push(a + b / 2, a * 0.7, a / 2, (a + b) / 3, a - b * 0.225);
    }
    const php = rodarHarness<[string, string, string, number]>(
      bin,
      vs.map((v) => ({ tipo: 'numero', v })),
    );
    vs.forEach((v, i) => {
      const ts = [
        numeroSvg(v, perfil),
        numeroBr(v, perfil),
        floatJson(roundPhp(v, 2, perfil)),
        truncarInt(roundPhp(roundPhp(v, 9, perfil), 0, perfil)),
      ];
      expect(ts, `número ${v}`).toEqual(php[i]);
    });
  });

  it('nomes de arquivo (latinos: XPL14), etiquetas e modelos', () => {
    const titulos = [
      'Relatório de admissão',
      'Ação e Reação',
      'Fluxo — paciente “grave”',
      'Ünïcödé ß æ œ ø ł đ',
      '',
      '---',
      'Plano 2025/2026 (v2)',
      'Crème brûlée à la façon',
    ];
    const etiquetas = [
      '"a, b , a,,c"',
      '["x", " y ", "x", 3, true, null, ["z"]]',
      `"${Array.from({ length: 40 }, (_, i) => `e${i}`).join(',')}"`,
      `"${'w'.repeat(41)},ok"`,
      '12',
      'null',
    ];
    const modelos: [string, string][] = [
      [
        'plan',
        JSON.stringify({
          kind: 'pdca',
          items: [
            {
              title: ' Objetivo ',
              children: [
                {
                  title: 'Meta',
                  kind: 'x',
                  cost: '12.345',
                  priority: 'high',
                  children: [
                    { title: 'Ação', children: [{ title: 'T', children: [{ title: 'fundo demais' }] }] },
                  ],
                },
              ],
            },
            { title: '' },
            5,
          ],
        }),
      ],
      ['plan', JSON.stringify({ items: [] })],
      [
        'plan',
        '{"items": [{"title": ["lista"]}, {"title": 1.5, "cost": 2.675, "where_text": "' +
          'o'.repeat(250) +
          '"}]}',
      ],
      [
        'board',
        JSON.stringify({
          kind: 'scrum',
          columns: [
            { name: 'A', color: '#ABCDEF', wip_limit: '1500' },
            { name: ' ' },
            { name: 'B', is_done: 'sim', wip_limit: -3 },
          ],
          labels: 'x,y',
          points: 1,
          sprint_days: '400',
        }),
      ],
      ['board', JSON.stringify({ columns: [] })],
      ['board', '{"columns": "x", "labels": ["a"]}'],
      ['diagram', '{"edges": []}'],
      ['diagram', JSON.stringify({ nodes: Array.from({ length: 401 }, () => ({})) })],
      ['diagram', JSON.stringify({ nodes: [{}], edges: Array.from({ length: 801 }, () => ({})) })],
      ['diagram', '{"nodes": {"a": {}, "b": 5}}'],
      ['diagram', '{"nodes": [{}], "edges": 7}'],
      [
        'diagram',
        JSON.stringify({ nodes: [{ id: 'a', text: 'x' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] }),
      ],
      ['diagram', 'não é json'],
      ['plan', `{"items": [{"title": "x"}], "pad": "${'a'.repeat(524300)}"}`],
    ];
    const casos: CasoPhp[] = [
      ...titulos.map((titulo) => ({ tipo: 'nome', titulo, ext: 'svg' })),
      ...etiquetas.map((valor) => ({ tipo: 'etiquetas', valor })),
      ...modelos.map(([kind, bruto]) => ({ tipo: 'modelo', kind, bruto })),
    ];
    const php = rodarHarness<unknown>(bin, casos);
    titulos.forEach((t, i) => expect(nomeArquivoServidor(t, 'svg'), t).toBe(php[i]));
    etiquetas.forEach((e, i) => {
      const v = decodificarJson(e, 512);
      expect(listaEtiquetas(v === undefined ? null : v), e).toEqual(php[titulos.length + i]);
    });
    modelos.forEach(([kind, bruto], i) => {
      const ts = validarModelo(kind, bruto, perfil);
      const esperado = php[titulos.length + etiquetas.length + i] as { json: string; erro: string };
      expect(
        'erro' in ts ? { json: '', erro: ts.erro } : { json: ts.json, erro: '' },
        `${kind} ${bruto.slice(0, 80)}`,
      ).toEqual(esperado);
    });
  });
});

describe('perfis', () => {
  it('o 8.3 e o 8.4 arredondam diferente nas bordas (por isso o perfil padrão é o da produção)', () => {
    const p83: PerfilPhp = { versao: '8.3' };
    const p84: PerfilPhp = { versao: '8.4' };
    let diferentes = 0;
    const r = aleatorio(5);
    for (let i = 0; i < 5000; i++) {
      const a = r.inteiro(-100000, 100000) / 100;
      const b = r.inteiro(0, 2000000) / 100;
      if (numeroSvg(a + b / 2, p83) !== numeroSvg(a + b / 2, p84)) diferentes++;
    }
    expect(diferentes).toBeGreaterThan(0);
  });
});

describe('revisão, rodada 2', () => {
  it('fid2-04: cada PHP do teste leva o perfil da versão que ele é (também com PHP_BIN=/opt/php84/bin/php)', async () => {
    const { phpsDoTeste: lista, versaoDoPhp } = await import('../apoio/planejamento');
    const phps = lista();
    expect(phps.length).toBeGreaterThan(0);
    for (const php of phps) expect(versaoDoPhp(php.bin)).toBe(php.perfil.versao);
  });

  it('fid2-02: o id do nó casa como o preg_match do PHP (o `$` sem D aceita um "\\n" final)', async () => {
    const { phpsDoTeste: lista } = await import('../apoio/planejamento');
    const { idDiagrama } = await import('@unificar/diagramas');
    const ids = ['a\n', `${'x'.repeat(40)}\n`, 'a\n\n', 'a', 'x'.repeat(41), '\na', 'a b', 'a\r'];
    const codigo =
      "$r=[];foreach(json_decode(stream_get_contents(STDIN),true) as $s){$r[]=preg_match('/^[A-Za-z0-9_\\-]{1,40}$/',$s);}echo json_encode($r);";
    for (const php of lista()) {
      const saida = JSON.parse(
        execFileSync(php.bin, ['-r', codigo], { input: JSON.stringify(ids), encoding: 'utf8' }),
      ) as number[];
      expect(saida, php.perfil.versao).toEqual(ids.map((s) => (idDiagrama(s) !== '' ? 1 : 0)));
    }
  });
});
