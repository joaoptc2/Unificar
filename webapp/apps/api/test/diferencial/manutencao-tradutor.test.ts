/**
 * Endereços antigos e menu da Manutenção (docs/porte-manutencao.md
 * MA100–MA103, MA5; §7.1, §7.3):
 *
 *  - cada padrão do index.php?m=manutencao (telas, etiqueta, exportação,
 *    QR dos locais, links anônimo e de rastreamento, a aba da Administração)
 *    vai para a tela equivalente do app; os tokens só levam [a-f0-9];
 *  - os links que a rotina do PHP grava em notifications.link abrem a OS ou
 *    a entrada do módulo;
 *  - o tradutor NUNCA leva para fora do domínio, nem com entradas sorteadas
 *    (barras duplas, esquemas, barra invertida, CRLF, codificação);
 *  - o menu tem as mesmas seções, itens, rótulos, ícones e chaves que o
 *    closure 'menu' do module.php para os itens desta parte, em cada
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
    ['m=manutencao', '/app/manutencao', false],
    ['m=manutencao&page=dashboard', '/app/manutencao', false],
    ['m=manutencao&page=maintenance', '/app/manutencao', false],
    ['m=manutencao&page=stock&action=edit&id=3', '/app/manutencao', false],
    ['m=manutencao&page[]=x', '/app/manutencao', false],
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
      ['index.php?m=manutencao&page=calibration&status=overdue', '/app/manutencao'],
      ['index.php?m=manutencao&page=calibration&status=due_soon', '/app/manutencao'],
      ['index.php?m=manutencao&page=stock&action=edit&id=7', '/app/manutencao'],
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

describe('menu da Manutenção × module.php (itens da parte a)', () => {
  const DA_PARTE_A = new Set([
    'equipment',
    'service-orders',
    'equipment-lookup',
    'qr-locations',
    'notifications',
  ]);
  const conjuntos: Record<string, string[]> = {
    nenhuma: [],
    'só equipamentos': ['equipment.view'],
    'só OS': ['service_orders.view'],
    'só QR': ['qr_locations.view'],
    'só notificações': ['notifications.view'],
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
      const esperado = php[i]!.map((s) => ({
        titulo: s.titulo,
        itens: s.itens.filter((it) => DA_PARTE_A.has(it.chave)),
      })).filter((s) => s.itens.length > 0);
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
