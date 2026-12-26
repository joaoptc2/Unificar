/**
 * Diferencial das funções puras da parte (c) do RH (docs/porte-rh-parte-c.md
 * §7.1) contra o PHP de verdade (test/diferencial/php/rh-parte-c.php): a
 * derivação do texto do comunicado (RHC29), o modo visual do cartaz (RHC81),
 * o filtro de CSS do cartaz (RHC80), a expansão dos itens do cartaz (RHC79)
 * e o JSON das opções das perguntas (RHC42), com bordas e sorteio de semente
 * fixa.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import {
  corpoDoVisual,
  cssDoVisual,
  expandirItens,
  sanitizarCssDoCartaz,
  type ConfigCartaz,
  type LinhaAniversariante,
} from '../../src/modulos/rh/aniversariantes';
import { derivarCorpo } from '../../src/modulos/rh/comunicados';
import { jsonOpcoesPhp } from '../../src/modulos/rh/pesquisas';
import { PHP_84 } from '../apoio/documentos2';
import { BANCO_TESTE, sorteador } from '../apoio/nucleo';
import { CONFIG_PHP } from '../apoio/servidorPhp';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/rh-parte-c.php');

function php<T>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
  bin = process.env.PHP_BIN ?? 'php',
): T[] {
  const saida = execFileSync(bin, [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: BANCO_TESTE },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const CORPOS: [string, string][] = [
  ['', ''],
  ['', 'Texto simples\ncom <b>tag</b> & "aspas"'],
  ['<p>Olá <strong>mundo</strong></p><p>Segunda</p>', ''],
  ['<h2>Título</h2><ul><li>um</li><li>dois</li></ul>', 'ignorado'],
  ['<p><br></p>', '  só o simples  '],
  ['<p>&amp; &lt;x&gt; &nbsp; &eacute; &#233; &#x41;</p>', ''],
  ['<script>alert(1)</script><p onclick="x()">limpo</p>', ''],
  ['<div>a</div ><div>b</DIV>', ''],
  ['<p>   </p>', ''],
  ['<img src=x onerror=alert(1)>', 'fallback'],
  ['texto sem tag', ''],
  ['<p>emoji 🎉 e acentuação ÇÃ</p>', ''],
];

/**
 * O sanitizador do porte segue o parser do PHP 8.4 da produção (R82 do
 * piloto): no 8.3 local o libxml dá outra árvore no HTML malformado e o NBSP
 * sai como caractere. Por isso a derivação é comparada com o 8.4 (pulada sem
 * ele); no 8.3, só o HTML bem formado sem entidade de espaço.
 */
const BEM_FORMADOS = CORPOS.filter(([h]) => !h.includes('&nbsp;'));

describe('derivarCorpo x AnnouncementController::formData', () => {
  it('bordas bem formadas (PHP do ambiente)', () => {
    const [esperado] = php<{ html: string; texto: string }[]>([{ tipo: 'corpo', valores: BEM_FORMADOS }]);
    expect(BEM_FORMADOS.map(([h, t]) => derivarCorpo(h, t))).toEqual(esperado);
  });

  it.skipIf(!PHP_84)('bordas (PHP 8.4 da produção)', () => {
    const [esperado] = php<{ html: string; texto: string }[]>([{ tipo: 'corpo', valores: CORPOS }], PHP_84!);
    expect(CORPOS.map(([h, t]) => derivarCorpo(h, t))).toEqual(esperado);
  });

  it.skipIf(!PHP_84)('sorteio, com HTML malformado (PHP 8.4 da produção, semente fixa)', () => {
    const r = sorteador(20261225);
    const pedacos = [
      '<p>',
      '</p>',
      '<br>',
      '<li>',
      '</li>',
      'abc',
      ' ',
      '&amp;',
      '\n',
      'é',
      '<b>',
      '</b>',
      '<div>',
      '</div>',
    ];
    const casos: [string, string][] = [];
    for (let i = 0; i < 60; i++) {
      let h = '';
      const n = 1 + Math.floor(r() * 10);
      for (let j = 0; j < n; j++) h += pedacos[Math.floor(r() * pedacos.length)];
      casos.push([h, r() < 0.3 ? 'simples' : '']);
    }
    const [esperado] = php<{ html: string; texto: string }[]>([{ tipo: 'corpo', valores: casos }], PHP_84!);
    expect(casos.map(([h, t]) => derivarCorpo(h, t))).toEqual(esperado);
  });
});

function visual(
  sobre: Partial<RH.VisualCartaz & { show_photo: boolean }>,
): RH.VisualCartaz & { show_photo: boolean } {
  return { ...RH.PADROES_VISUAIS_CARTAZ, accent: '#0055aa', show_photo: true, ...sobre };
}

describe('cartaz visual x BirthdayPoster::buildItemHtml/buildCss', () => {
  it('modelos, formas, colunas, tamanhos e opções', () => {
    const casos: (RH.VisualCartaz & { show_photo: boolean })[] = [];
    for (const model of Object.keys(RH.MODELOS_CARTAZ) as RH.ModeloCartaz[]) {
      for (const photo_shape of Object.keys(RH.FORMAS_FOTO) as RH.FormaFoto[]) {
        casos.push(visual({ model, photo_shape }));
      }
      casos.push(
        visual({
          model,
          columns: 1,
          font_size: 6,
          title_size: 48,
          photo_size: 60,
          border: false,
          show_day: false,
          show_date: true,
          show_emoji: false,
          show_position: false,
          show_department: false,
          show_age: true,
          show_photo: false,
          accent: '#ffcc00',
        }),
      );
      casos.push(
        visual({ model, columns: 4, font_size: 24, photo_size: 8, accent: '#123456', card_bg: '#000000' }),
      );
    }
    const [esperado] = php<{ item: string; css: string }[]>([{ tipo: 'cartaz', valores: casos }]);
    expect(casos.map((c) => ({ item: corpoDoVisual(c), css: cssDoVisual(c, c.accent) }))).toEqual(esperado);
  });
});

describe('filtro de CSS do cartaz x BirthdayPoster::sanitizeCss', () => {
  it('bordas', () => {
    const css = [
      '',
      '  .a{color:red}  ',
      '</style><script>alert(1)</script>',
      '</STYLE><SCRIPT>',
      'a{background:expression (alert(1))}',
      '@import url(x.css); @IMPORT "y";',
      'a{b:url(javascript:alert(1))} JAVASCRIPT:x',
      '<scr<scriptipt>',
      '\t\n.x{}\0',
    ];
    const [esperado] = php<string[]>([{ tipo: 'cssCartaz', valores: css }]);
    expect(css.map(sanitizarCssDoCartaz)).toEqual(esperado);
  });
});

describe('expansão dos itens x BirthdayPoster::expandItems', () => {
  it('{{#cada}}, {{lista}} e marcadores, sem foto', async () => {
    const rows: LinhaAniversariante[] = [
      {
        id: 1,
        full_name: 'Ana <Teste>',
        birth_year: 1990,
        birth_day: 3,
        photo: null,
        department_name: 'UTI & Cia',
        position_title: 'Enfermeira',
      },
      {
        id: 2,
        full_name: 'Bruno Ficticio',
        birth_year: 2001,
        birth_day: 21,
        photo: null,
        department_name: null,
        position_title: null,
      },
    ];
    const rowsPhp = rows.map((r) => ({
      full_name: r.full_name,
      birth_date: `${r.birth_year}-07-${String(r.birth_day).padStart(2, '0')}`,
      photo: null,
      birth_day: r.birth_day,
      department_name: r.department_name,
      position_title: r.position_title,
    }));
    const tpls = [
      '<div>{{#cada}}<p>{{nome}}|{{dia}}|{{data}}|{{departamento}}|{{cargo}}|{{foto}}|{{idade}}</p>{{/cada}}</div>',
      '{{lista}}',
      'antes {{lista}} meio {{#cada}}[{{nome}}]{{/cada}} fim {{lista}}',
      '{{#cada}}a{{/cada}}{{#cada}}b{{/cada}}',
      'sem marcadores',
    ];
    const flags: Partial<RH.VisualCartaz & { show_photo: boolean }>[] = [
      {},
      { show_date: true, show_age: true, show_position: false },
      { show_day: false, show_date: false, show_department: false, show_photo: false },
    ];
    const casos = tpls.flatMap((tpl) => flags.map((f) => ({ tpl, f })));
    const [esperado] = php<string[]>([
      {
        tipo: 'expandir',
        valores: casos.map(({ tpl, f }) => {
          const v = visual(f);
          return { tpl, rows: rowsPhp, mes: 7, ano: 2026, foto: v.show_photo, cfg: v };
        }),
      },
    ]);
    const obtido: string[] = [];
    for (const { tpl, f } of casos) {
      const c = { ...visual(f) } as unknown as ConfigCartaz;
      obtido.push(await expandirItens(tpl, rows, 7, 2026, c, { uploads: null, storage: null }));
    }
    expect(obtido).toEqual(esperado);
  });
});

describe('JSON das opções das perguntas x json_encode(JSON_UNESCAPED_UNICODE)', () => {
  it('escolha e escala', () => {
    const opcoes: (RH.OpcoesPergunta | null)[] = [
      null,
      { options: ['Sim', 'Não', 'a/b', 'aspas "x"', 'emoji 😀', '\u2028sep'] },
      { min: 0, max: 10, min_label: 'Péssimo', max_label: 'Ótimo/top' },
      { min: -5, max: 95, min_label: '', max_label: '' },
    ];
    const [esperado] = php<(string | null)[]>([{ tipo: 'opcoesJson', valores: opcoes }]);
    expect(opcoes.map(jsonOpcoesPhp)).toEqual(esperado);
  });
});
