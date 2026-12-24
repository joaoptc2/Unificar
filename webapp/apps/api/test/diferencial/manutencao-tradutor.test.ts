/**
 * Endereços antigos e menu da Manutenção (docs/porte-manutencao.md
 * MA100–MA103, MA5; §7.1, §7.3):
 *
 *  - cada padrão do index.php?m=manutencao (telas, etiqueta, exportação,
 *    QR dos locais, links anônimo e de rastreamento, a aba da Administração)
 *    vai para a tela equivalente do app; os tokens só levam [a-f0-9];
 *  - os links que a rotina do PHP grava em notifications.link abrem a OS, a
 *    calibração filtrada, a peça ou as preventivas (parte b, MA267, MA268);
 *  - o tradutor NUNCA leva para fora do domínio, nem com entradas sorteadas
 *    (barras duplas, esquemas, barra invertida, CRLF, codificação);
 *  - o menu tem as mesmas seções, itens, rótulos, ícones e chaves que o
 *    closure 'menu' do module.php (partes a e b, MA6 e MA265), em cada
 *    preset e em conjuntos parciais (a seção Configuração é do app: no PHP
 *    ela mora na Administração central).
 */
import { describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { manutencao } from '../../src/modulos/manutencao/modulo';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { escolher, sorteador } from '../apoio/nucleo';
import { consultarPhp } from '../apoio/php';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const DO_LINK = { ...OPCOES, appUrl: 'https://portal.exemplo.test' };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);
const TOKEN = 'abcdef0123456789abcdef0123456789';

describe('endereços antigos da Manutenção', () => {
  const casos: [string, string | null, boolean?][] = [
    // Parte (b) (§18.3.4, MA267): cada página com o seu destino; o exato: false fica para a desconhecida.
    ['m=manutencao', '/app/manutencao', true],
    ['m=manutencao&page=dashboard', '/app/manutencao', true],
    ['m=manutencao&page[]=x', '/app/manutencao', true],
    ['m=manutencao&page=nao-existe', '/app/manutencao', false],
    ['m=manutencao&page=maintenance', '/app/manutencao/preventivas', true],
    ['m=manutencao&page=maintenance&id=7', '/app/manutencao/preventivas?plano=7', true],
    ['m=manutencao&page=maintenance&id=-7', '/app/manutencao/preventivas', true],
    ['m=manutencao&page=maintenance&action=add', '/app/manutencao/preventivas?novo=1', true],
    [
      'm=manutencao&page=maintenance&action=add&equipment_id=12',
      '/app/manutencao/preventivas?novo=1&equipamento=12',
      true,
    ],
    ['m=manutencao&page=maintenance&action=xyz&id=3', '/app/manutencao/preventivas?plano=3', false],
    ['m=manutencao&page=calibration', '/app/manutencao/calibracao', true],
    ['m=manutencao&page=calibration&status=overdue', '/app/manutencao/calibracao?status=overdue', true],
    ['m=manutencao&page=calibration&status=due_soon', '/app/manutencao/calibracao?status=due_soon', true],
    ['m=manutencao&page=calibration&status=ok', '/app/manutencao/calibracao?status=ok', true],
    ['m=manutencao&page=calibration&status=all', '/app/manutencao/calibracao', true],
    ['m=manutencao&page=calibration&status=%3Cx%3E', '/app/manutencao/calibracao', true],
    [
      'm=manutencao&page=calibration&status=overdue&equipment_id=5',
      '/app/manutencao/calibracao?status=overdue&equipamento=5',
      true,
    ],
    [
      'm=manutencao&page=calibration&action=execute&equipment_id=5',
      '/app/manutencao/calibracao/executar?equipamento=5',
      true,
    ],
    ['m=manutencao&page=calibration&action=execute', '/app/manutencao/calibracao', false],
    ['m=manutencao&page=calendar', '/app/manutencao/calendario', true],
    ['m=manutencao&page=calendar&month=2027-02', '/app/manutencao/calendario?mes=2027-02', true],
    ['m=manutencao&page=calendar&month=2027-2', '/app/manutencao/calendario', true],
    ['m=manutencao&page=calendar&month=%2F%2Fx', '/app/manutencao/calendario', true],
    ['m=manutencao&page=stock', '/app/manutencao/estoque', true],
    [
      'm=manutencao&page=stock&filter=+fus%C3%ADvel+&filter_stock=low&pg=2',
      '/app/manutencao/estoque?busca=fus%C3%ADvel&saldo=low&pagina=2',
      true,
    ],
    ['m=manutencao&page=stock&filter_stock=todas', '/app/manutencao/estoque', true],
    ['m=manutencao&page=stock&action=edit&id=3', '/app/manutencao/estoque/3', true],
    ['m=manutencao&page=stock&action=edit&id=0', '/app/manutencao/estoque', false],
    ['m=manutencao&page=technicians', '/app/manutencao/tecnicos', true],
    ['m=manutencao&page=cleaning', '/app/manutencao/limpeza', true],
    [
      'm=manutencao&page=cleaning&sector_id=4&type=terminal&from=2027-01-01&to=2027-01-31',
      '/app/manutencao/limpeza?setor=4&tipo=terminal&de=2027-01-01&ate=2027-01-31',
      true,
    ],
    // fid1-01: from/to presentes e vazios ou inválidos = sem limite (cleaning.php:499-504), não o padrão de 30 dias.
    ['m=manutencao&page=cleaning&type=outro&from=31%2F01%2F2027', '/app/manutencao/limpeza?de=todas', true],
    ['m=manutencao&page=cleaning&from=', '/app/manutencao/limpeza?de=todas', true],
    ['m=manutencao&page=cleaning&from=&to=', '/app/manutencao/limpeza?de=todas&ate=todas', true],
    ['m=manutencao&page=cleaning&to=2027-02-30', '/app/manutencao/limpeza?ate=todas', true],
    ['m=manutencao&page=cleaning&from=+2027-01-01', '/app/manutencao/limpeza?de=todas', true],
    ['m=manutencao&page=cleaning&from=2027-01-01', '/app/manutencao/limpeza?de=2027-01-01', true],
    // fid1-01 (correção das correções): from/to em forma de lista — o is_string do PHP falha, sem limite.
    ['m=manutencao&page=cleaning&from[]=2026-11-01', '/app/manutencao/limpeza?de=todas', true],
    ['m=manutencao&page=cleaning&to[x]=2026-11-30', '/app/manutencao/limpeza?ate=todas', true],
    [
      'm=manutencao&page=cleaning&from[]=2026-11-01&to=2026-11-30',
      '/app/manutencao/limpeza?de=todas&ate=2026-11-30',
      true,
    ],
    // `from[` sem fechar não é lista: o PHP registra "from_" e o from fica ausente (o padrão de 30 dias).
    ['m=manutencao&page=cleaning&from[=2026-11-01', '/app/manutencao/limpeza', true],
    ['m=manutencao&page=cleaning&action=plans', '/app/manutencao/limpeza/checklists', true],
    // fid2-01: as páginas da parte (b) comparam o `action` cru (só equipment.php normaliza):
    // outra caixa ou caracteres a mais mostram a lista no PHP.
    ['m=manutencao&page=cleaning&action=PLANS', '/app/manutencao/limpeza', false],
    ['m=manutencao&page=cleaning&action=re-cord', '/app/manutencao/limpeza', false],
    ['m=manutencao&page=inspections&action=Routes', '/app/manutencao/inspecoes', false],
    ['m=manutencao&page=inspections&action=EXECUTE', '/app/manutencao/inspecoes', false],
    [
      'm=manutencao&page=calibration&action=EXECUTE&equipment_id=3',
      '/app/manutencao/calibracao?equipamento=3',
      false,
    ],
    ['m=manutencao&page=stock&action=EDIT&id=4', '/app/manutencao/estoque', false],
    ['m=manutencao&page=maintenance&action=ADD', '/app/manutencao/preventivas', false],
    ['m=manutencao&page=service-orders&action=EDIT&id=1', '/app/manutencao/os', false],
    ['m=manutencao&page=cleaning&action=record', '/app/manutencao/limpeza/registrar', true],
    [
      'm=manutencao&page=cleaning&action=record&schedule_id=9',
      '/app/manutencao/limpeza/registrar?checklist=9',
      true,
    ],
    ['m=manutencao&page=inspections', '/app/manutencao/inspecoes', true],
    ['m=manutencao&page=inspections&action=routes', '/app/manutencao/inspecoes/rotas', true],
    ['m=manutencao&page=inspections&action=execute', '/app/manutencao/inspecoes/executar', true],
    [
      'm=manutencao&page=inspections&action=execute&route_id=2',
      '/app/manutencao/inspecoes/executar?rota=2',
      true,
    ],
    ['m=manutencao&page=indicators', '/app/manutencao/indicadores', true],
    ['m=manutencao&page=heatmap', '/app/manutencao/mapa-de-calor', true],
    ['m=manutencao&page=heatmap&period=90', '/app/manutencao/mapa-de-calor?periodo=90', true],
    ['m=manutencao&page=heatmap&period=365', '/app/manutencao/mapa-de-calor?periodo=365', true],
    ['m=manutencao&page=heatmap&period=7', '/app/manutencao/mapa-de-calor', true],
    // fid1-02: o (int) do PHP (heatmap.php:16).
    ['m=manutencao&page=heatmap&period=090', '/app/manutencao/mapa-de-calor?periodo=90', true],
    ['m=manutencao&page=heatmap&period=90abc', '/app/manutencao/mapa-de-calor?periodo=90', true],
    ['m=manutencao&page=heatmap&period=90.5', '/app/manutencao/mapa-de-calor?periodo=90', true],
    ['m=manutencao&page=heatmap&period=9e1', '/app/manutencao/mapa-de-calor?periodo=90', true],
    ['m=manutencao&page=heatmap&period=+365', '/app/manutencao/mapa-de-calor?periodo=365', true],
    ['m=manutencao&page=heatmap&period=0x5A', '/app/manutencao/mapa-de-calor', true],
    ['m=manutencao&page=heatmap&period=', '/app/manutencao/mapa-de-calor', true],
    ['m=manutencao&page=anvisa-report', '/app/manutencao/anvisa', true],
    ['m=manutencao&page=export&type=calibrations', '/app/api/manutencao/calibracoes/csv', true],
    [
      'm=manutencao&page=export&type=calibrations&status=overdue&format=print',
      '/app/api/manutencao/calibracoes/impressao?status=overdue',
      true,
    ],
    [
      'm=manutencao&page=export&type=calibrations&status=xyz&equipment_id=3',
      '/app/api/manutencao/calibracoes/csv',
      true,
    ],
    ['m=manutencao&page=export&type=cleaning', '/app/api/manutencao/limpeza/csv', true],
    ['m=manutencao&page=export&type=cleaning&format=print', '/app/api/manutencao/limpeza/impressao', true],
    ['m=manutencao&page=equipment', '/app/manutencao/equipamentos', true],
    [
      'm=manutencao&page=equipment&filter=+bomba+&filter_status=active&filter_criticality=high&filter_sector=3&filter_category=x&pg=2',
      '/app/manutencao/equipamentos?busca=bomba&status=active&criticidade=high&setor=3&pagina=2',
      true,
    ],
    [
      'm=manutencao&page=EQUIPMENT&action=lookup&code=1000+0000+0008',
      '/app/manutencao/equipamentos/buscar?codigo=1000%200000%200008',
      true,
    ],
    ['m=manutencao&page=equipment&action=history&id=12', '/app/manutencao/equipamentos/12', true],
    ['m=manutencao&page=equipment&action=history&id=12abc', '/app/manutencao/equipamentos/12', true],
    ['m=manutencao&page=equipment&action=history&id=abc', '/app/manutencao/equipamentos', false],
    ['m=manutencao&page=equipment&action=edit&id=5', '/app/manutencao/equipamentos/5/editar', true],
    [
      'm=manutencao&page=equipment&action=label&ids=1,2&size=a4&hide=org',
      '/app/api/manutencao/equipamentos/etiquetas?ids=1%2C2&tamanho=a4&ocultar=org',
      true,
    ],
    ['m=manutencao&page=equipment&action=categories', '/app/admin/manutencao/categorias', true],
    ['m=manutencao&page=service-orders&action=edit&id=9', '/app/manutencao/os/9', true],
    ['m=manutencao&page=service-orders&action=edit&id=0', '/app/manutencao/os', false],
    ['m=manutencao&page=service-orders&equipment_id=4', '/app/manutencao/os?nova=1&equipamento=4', true],
    [
      'm=manutencao&page=service-orders&filter_status=open&filter_type=corrective&pg=3',
      '/app/manutencao/os?status=open&tipo=corrective&pagina=3',
      true,
    ],
    ['m=manutencao&page=qr-locations', '/app/manutencao/locais-qr', true],
    ['m=manutencao&page=notifications', '/app/manutencao/notificacoes', true],
    ['m=manutencao&page=search&q=bomba%20infus%C3%A3o', '/app/manutencao/busca?q=bomba%20infus%C3%A3o', true],
    ['m=manutencao&page=export&type=service_orders', '/app/api/manutencao/os/csv', true],
    ['m=manutencao&page=export&type=service_orders&format=print', '/app/api/manutencao/os/impressao', true],
    ['m=manutencao&page=export&type=equipment', '/app/manutencao', false],
    ['m=manutencao&page=admin', '/app/admin/manutencao/setores', true],
    ['m=manutencao&page=admin&tab=categories', '/app/admin/manutencao/categorias', true],
    ['m=manutencao&page=qr-scan&token=' + TOKEN, `/app/publico/manutencao/local?token=${TOKEN}`, true],
    [
      'm=manutencao&page=qr-scan&token=' + TOKEN + '&v=manutencao',
      `/app/publico/manutencao/local?token=${TOKEN}&v=manutencao`,
      true,
    ],
    ['m=manutencao&page=qr-scan&token=ZZZ', null],
    ['m=manutencao&page=qr-scan', null],
    ['m=manutencao&page=qr-scan&token=ab%2F%2Fcd%3Cx%3E', '/app/publico/manutencao/local?token=abcd', true],
    ['m=manutencao&page=anonymous-os&token=' + TOKEN, `/app/publico/manutencao/os?token=${TOKEN}`, true],
    ['m=manutencao&page=anonymous-os&token=', null],
    ['m=manutencao&page=track-os&token=' + TOKEN, `/app/publico/manutencao/rastrear?token=${TOKEN}`, true],
    ['m=manutencao&page=login', '/app/', false],
    ['m=admin&a=module&slug=manutencao', '/app/admin/manutencao', true],
    ['m=admin&a=module&slug=manutencao&tab=sectors', '/app/admin/manutencao/setores', true],
    ['m=admin&a=module&slug=manutencao&tab=categories', '/app/admin/manutencao/categorias', true],
    ['m=admin&a=module&slug=manutencao&tab=hospital', '/app/admin/manutencao', false],
    // strtolower do PHP 8 só troca A–Z (junção da 7b com a 5, int5r-04): o "K" do Kelvin
    // (U+212A) e o "İ" (U+0130) ficam e o preg_replace os tira — "stoc", "nspections",
    // "looup", "hstory" e "cleanng" no PHP 8.3 e 8.4, páginas e ações desconhecidas; o
    // toLowerCase do JS as levava a Estoque, Inspeções, busca por código, histórico e CSV.
    ['m=manutencao&page=stoc%E2%84%AA', '/app/manutencao', false],
    ['m=manutencao&page=%C4%B0nspections', '/app/manutencao', false],
    ['m=manutencao&page=STOCK', '/app/manutencao/estoque', true],
    ['m=manutencao&page=equipment&action=loo%E2%84%AAup&code=1', '/app/manutencao/equipamentos', false],
    ['m=manutencao&page=equipment&action=h%C4%B0story&id=3', '/app/manutencao/equipamentos', false],
    ['m=manutencao&page=equipment&action=HISTORY&id=3', '/app/manutencao/equipamentos/3', true],
    ['m=manutencao&page=export&type=clean%C4%B0ng', '/app/manutencao', false],
    [
      'm=manutencao&page=qr-scan&token=%E2%84%AA' + TOKEN,
      `/app/publico/manutencao/local?token=${TOKEN}`,
      true,
    ],
  ];
  for (const [q, caminho, exato] of casos) {
    it(q, () => {
      const d = t(q);
      if (caminho === null) expect(d).toBeNull();
      else expect(d).toEqual({ caminho, exato });
    });
  }

  it('os links que a rotina do PHP grava (M/cron/run.php) e os do app', () => {
    const links: [string, string | null][] = [
      ['index.php?m=manutencao&page=service-orders&action=edit&id=41', '/app/manutencao/os/41'],
      // Os da parte (b) (MA218–MA225, MA268): cada um na sua tela.
      ['index.php?m=manutencao&page=calibration&status=overdue', '/app/manutencao/calibracao?status=overdue'],
      [
        'index.php?m=manutencao&page=calibration&status=due_soon',
        '/app/manutencao/calibracao?status=due_soon',
      ],
      [
        'index.php?m=manutencao&page=calibration&status=overdue&equipment_id=8',
        '/app/manutencao/calibracao?status=overdue&equipamento=8',
      ],
      ['index.php?m=manutencao&page=stock&action=edit&id=7', '/app/manutencao/estoque/7'],
      ['index.php?m=manutencao&page=maintenance&id=3', '/app/manutencao/preventivas?plano=3'],
      // O link absoluto que o GET antigo de notifications.php gravava (url('maintenance')).
      ['https://portal.exemplo.test/index.php?m=manutencao&page=maintenance', '/app/manutencao/preventivas'],
      ['/index.php?m=manutencao&page=service-orders&action=edit&id=41#x', '/app/manutencao/os/41'],
      [
        'https://portal.exemplo.test/index.php?m=manutencao&page=service-orders&action=edit&id=41',
        '/app/manutencao/os/41',
      ],
      ['https://atacante.test/index.php?m=manutencao&page=service-orders&action=edit&id=41', null],
      ['https://portal.exemplo.test@atacante.test/index.php?m=manutencao', null],
      ['javascript:alert(1)//index.php?m=manutencao', null],
    ];
    for (const [link, caminho] of links)
      expect(destinoDoLink(link, DO_LINK)?.caminho ?? null, link).toBe(caminho);
  });

  it('nunca devolve endereço para fora do domínio, nem com entradas sorteadas', () => {
    const r = sorteador(7104);
    const pedacos = [
      'm=manutencao&',
      'page=equipment&',
      'page=service-orders&',
      'page=qr-scan&',
      'page=anonymous-os&',
      'page=track-os&',
      'page=search&',
      'page=export&',
      'action=lookup&',
      'action=label&',
      'action=history&',
      'action=edit&',
      'type=service_orders&',
      'format=print&',
      'token=',
      'code=',
      'q=',
      'ids=',
      'id=',
      'equipment_id=',
      'filter=',
      '//',
      '%2F%2F',
      '\\',
      '%5C',
      'http://x/',
      'javascript:',
      '\r\n',
      '%0D%0A',
      ' ',
      '..',
      '@',
      '#',
      '?',
      '9',
      'ab',
      'm=admin&a=module&slug=manutencao&tab=',
      // parte (b)
      'page=maintenance&',
      'page=calibration&',
      'page=calendar&',
      'page=stock&',
      'page=cleaning&',
      'page=inspections&',
      'page=heatmap&',
      'action=add&',
      'action=execute&',
      'action=record&',
      'action=plans&',
      'action=routes&',
      'type=calibrations&',
      'type=cleaning&',
      'status=overdue&',
      'month=',
      'period=',
      'schedule_id=',
      'route_id=',
      'sector_id=',
      'from=',
      'filter_stock=',
    ];
    for (let i = 0; i < 3000; i++) {
      const e = Array.from({ length: 2 + Math.floor(r() * 8) }, () => escolher(r, pedacos)).join('');
      for (const d of [t(e), destinoDoLink(`index.php?${e}`, DO_LINK)]) {
        if (d === null) continue;
        expect(d.caminho.startsWith('/app/'), e).toBe(true);
        expect(d.caminho, e).not.toMatch(/^\/\/|\\|\s|^[a-z]+:|\/\//i);
        expect(new URL(d.caminho, 'https://portal.exemplo.test').origin).toBe('https://portal.exemplo.test');
      }
    }
  });
});

describe('menu da Manutenção × module.php (partes a e b, MA6 e MA265)', () => {
  const conjuntos: Record<string, string[]> = {
    nenhuma: [],
    'só equipamentos': ['equipment.view'],
    'só OS': ['service_orders.view'],
    'só QR': ['qr_locations.view'],
    'só notificações': ['notifications.view'],
    'só painel': ['dashboard.view'],
    'só calendário': ['calendar.view'],
    'só estoque e técnicos': ['stock.view', 'technicians.view'],
    'só preventivas e calibração': ['maintenance.view', 'calibration.view'],
    'só limpeza e inspeções': ['cleaning.view', 'inspections.view'],
    'só relatórios': ['indicators.view', 'heatmap.view', 'anvisa.view'],
    'só ANVISA': ['anvisa.view'],
    ...Object.fromEntries(
      Object.entries(presetsDoModulo('manutencao')).map(([k, p]) => [
        `preset ${k}`,
        expandir('manutencao', p.chaves),
      ]),
    ),
  };

  it('mesmas seções, itens, rótulos, ícones e chaves para cada conjunto de permissões', () => {
    const nomes = Object.keys(conjuntos);
    const php = consultarPhp<{ titulo: string; itens: { rotulo: string; icone: string; chave: string }[] }[]>(
      nomes.map((n) => ({ tipo: 'menu', module: 'manutencao', granted: conjuntos[n] })),
    );
    for (const [i, n] of nomes.entries()) {
      const concedidas = new Set(conjuntos[n]);
      const ts = manutencao
        .menu((k) => concedidas.has(k))
        .filter((s) => s.titulo !== 'Configuração')
        .map((s) => ({
          titulo: s.titulo,
          itens: s.itens.map((it) => ({ rotulo: it.rotulo, icone: it.icone, chave: it.chave })),
        }));
      // Com a parte (b), o menu inteiro do closure do PHP (o filtro dos itens da parte a saiu).
      const esperado = php[i]!.map((s) => ({
        titulo: s.titulo,
        itens: s.itens.map((it) => ({ rotulo: it.rotulo, icone: it.icone, chave: it.chave })),
      }));
      expect(ts, n).toEqual(esperado);
    }
  });

  it('a seção Configuração só com setores ou categorias (o admin global tem tudo)', () => {
    const titulos = (chaves: string[]) => manutencao.menu((k) => chaves.includes(k)).map((s) => s.titulo);
    expect(titulos(['sectors.view'])).toContain('Configuração');
    expect(titulos(['categories.view'])).toContain('Configuração');
    expect(titulos(['equipment.view'])).not.toContain('Configuração');
  });
});
