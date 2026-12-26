/**
 * Endereços antigos e menu do RH, parte (a) (docs/porte-rh.md RHA108,
 * RHA1): cada padrão do index.php?m=rh desta parte vai para a tela
 * equivalente; o canal de denúncias não tem destino; o tradutor NUNCA leva
 * para fora do domínio, nem com entradas sorteadas; o menu tem as mesmas
 * seções, itens, rótulos, ícones e chaves que o closure 'menu' do
 * module.php para os itens desta parte, em cada preset.
 */
import { describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { rh } from '../../src/modulos/rh/modulo';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { escolher, sorteador } from '../apoio/nucleo';
import { consultarPhp } from '../apoio/php';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const DO_LINK = { ...OPCOES, appUrl: 'https://portal.exemplo.test' };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

describe('endereços antigos do RH (parte a)', () => {
  const casos: [string, string | null, boolean?][] = [
    ['m=rh', '/app/rh', true],
    // Parte (d): o Dashboard ganhou tela (antes caía na entrada, não exato).
    ['m=rh&page=dashboard', '/app/rh/painel', true],
    // Parte (b): as férias ganharam tela (antes caía na entrada, não exato).
    ['m=rh&page=vacations', '/app/rh/ferias', true],
    ['m=rh&page=employees', '/app/rh/funcionarios', true],
    [
      'm=rh&page=employees&search=+Pessoa+&status=ativo&department=3&contract=CLT&p=2',
      '/app/rh/funcionarios?busca=Pessoa&situacao=ativo&departamento=3&contrato=CLT&pagina=2',
      true,
    ],
    ['m=rh&page=employees&action=show&id=12', '/app/rh/funcionarios/12', true],
    ['m=rh&page=employees&action=show&id=R%24+12', '/app/rh/funcionarios/12', true],
    ['m=rh&page=employees&action=show', '/app/rh/funcionarios', false],
    ['m=rh&page=employees&action=edit&id=12', '/app/rh/funcionarios/12/editar', true],
    ['m=rh&page=employees&action=create', '/app/rh/funcionarios/novo', true],
    ['m=rh&page=employees&action=print&id=12', '/app/rh/funcionarios/12/impressao', true],
    ['m=rh&page=employees&action=SHOW&id=12', '/app/rh/funcionarios', false],
    ['m=rh&page=users', '/app/rh/funcionarios', false],
    [
      'm=rh&page=documents&action=create&employee_id=7&type=ASO',
      '/app/rh/funcionarios/7/documentos/novo?tipo=ASO',
      true,
    ],
    ['m=rh&page=documents&action=create', '/app/rh/funcionarios', false],
    ['m=rh&page=certificates&action=create&employee_id=7', '/app/rh/funcionarios/7/atestados/novo', true],
    ['m=rh&page=trainings', '/app/rh/treinamentos', true],
    ['m=rh&page=files&action=get&type=document&id=5', '/app/api/rh/arquivos/document/5', true],
    ['m=rh&page=files&action=get&type=certificate&id=5', '/app/api/rh/arquivos/certificate/5', true],
    // Parte (c) (XR225 substitui a XR22): os tipos novos e o canal com destino.
    ['m=rh&page=files&action=get&type=complaint&id=5', '/app/api/rh/arquivos/complaint/5', true],
    ['m=rh&page=files&action=get&type=constructor&id=5', null],
    ['m=rh&page=complaints&action=show&id=5', '/app/rh/denuncias/5', true],
    ['m=rh&page=complaint_track', '/app/canal/acompanhar', true],
    ['m=rh&page=departments', '/app/admin/rh/departamentos', true],
    // fid2-06 (revisão 2): a ação e o id vão junto, como o roteador do PHP (RHA6).
    ['m=rh&page=departments&action=edit&id=2', '/app/admin/rh/departamentos/2/editar', true],
    ['m=rh&page=departments&action=create', '/app/admin/rh/departamentos/novo', true],
    ['m=rh&page=positions&action=edit&id=9', '/app/admin/rh/cargos/9/editar', true],
    ['m=rh&page=positions&action=edit', '/app/admin/rh/cargos', false],
    ['m=rh&page=departments&action=edit&id=abc', '/app/admin/rh/departamentos', false],
    ['m=rh&page=positions', '/app/admin/rh/cargos', true],
    ['m=admin&a=module&slug=rh', '/app/admin/rh', true],
    ['m=admin&a=module&slug=rh&tab=departments', '/app/admin/rh/departamentos', true],
    ['m=admin&a=module&slug=rh&tab=positions&action=create', '/app/admin/rh/cargos/novo', true],
    [
      'm=admin&a=module&slug=rh&tab=departments&action=edit&id=3',
      '/app/admin/rh/departamentos/3/editar',
      true,
    ],
    ['m=admin&a=module&slug=rh&tab=departments&action=edit', '/app/admin/rh/departamentos', false],
    ['m=admin&a=module&slug=rh&tab=access', '/app/admin/rh/acessos', true],
    ['m=admin&a=module&slug=rh&tab=access&action=reenvio', '/app/admin/rh/acessos/reenvio', true],
    // A ação passa pelo strtolower do PHP 8, que só baixa A–Z (junção da 6a, como a int5r-04 da
    // Manutenção): o sinal de Kelvin (U+212A) e o İ (U+0130) não viram "k"/"i" e caem no filtro.
    ['m=admin&a=module&slug=rh&tab=access&action=reenvio%E2%84%AA', '/app/admin/rh/acessos/reenvio', true],
    ['m=admin&a=module&slug=rh&tab=access&action=%C4%B0ndex', '/app/admin/rh/acessos', false],
    [
      'm=admin&a=module&slug=rh&tab=access&action=reenvio&escopo=todos',
      '/app/admin/rh/acessos/reenvio?escopo=todos',
      true,
    ],
    ['m=admin&a=module&slug=rh&tab=birthdays', '/app/admin/rh/aniversariantes', true],
    ['m=rh&page=logout', '/app/', false],
  ];
  for (const [q, caminho, exato] of casos) {
    it(q, () => {
      const d = t(q);
      if (caminho === null) expect(d).toBeNull();
      else expect(d).toEqual({ caminho, exato });
    });
  }

  it('nunca devolve endereço para fora do domínio, nem com entradas sorteadas', () => {
    const r = sorteador(6108);
    const pedacos = [
      'm=rh&',
      'm=admin&a=module&slug=rh&',
      'page=employees&',
      'page=documents&',
      'page=certificates&',
      'page=files&',
      'page=departments&',
      'tab=access&',
      'tab=',
      'action=show&',
      'action=create&',
      'action=reenvio&',
      'type=document&',
      'type=',
      'id=',
      'employee_id=',
      'search=',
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

describe('endereços antigos do RH (parte b, docs/porte-rh.md §21.3)', () => {
  const casos: [string, string | null, boolean?][] = [
    ['m=rh&page=expirations', '/app/rh/vencimentos', true],
    [
      'm=rh&page=expirations&search=+ASO+&type=aso_periodico&status=vencido&p=3',
      '/app/rh/vencimentos?busca=ASO&tipo=aso_periodico&situacao=vencido&pagina=3',
      true,
    ],
    ['m=rh&page=expirations&action=create', '/app/rh/vencimentos/novo', true],
    ['m=rh&page=expirations&action=create&employee_id=7', '/app/rh/vencimentos/novo?funcionario=7', true],
    // O link dos avisos da rotina (cron/check_expirations.php:82).
    ['m=rh&page=expirations&action=edit&id=12', '/app/rh/vencimentos/12', true],
    ['m=rh&page=expirations&action=edit', '/app/rh/vencimentos', false],
    ['m=rh&page=expirations&action=export', '/app/rh/vencimentos', false],
    ['m=rh&page=schedules', '/app/rh/agenda', true],
    ['m=rh&page=schedules&action=create&date=2026-03-10', '/app/rh/agenda/novo?data=2026-03-10', true],
    ['m=rh&page=schedules&action=create&date=10/3/2026', '/app/rh/agenda/novo?data=2026-03-10', true],
    ['m=rh&page=schedules&action=create&date=2026-02-30', '/app/rh/agenda/novo', true],
    ['m=rh&page=schedules&action=edit&id=4', '/app/rh/agenda/4', true],
    ['m=rh&page=vacations&status=aprovada&p=2', '/app/rh/ferias?status=aprovada&pagina=2', true],
    ['m=rh&page=vacations&action=create', '/app/rh/ferias/nova', true],
    ['m=rh&page=vacations&action=edit&id=8', '/app/rh/ferias/8', true],
    ['m=rh&page=vacations&action=edit', '/app/rh/ferias', false],
    ['m=rh&page=shifts', '/app/rh/escalas', true],
    [
      'm=rh&page=shifts&department=3&week=2026-03-09',
      '/app/rh/escalas?departamento=3&semana=2026-03-09',
      true,
    ],
    [
      'm=rh&page=shifts&action=monthly&mes=2026-03&department=3',
      '/app/rh/escalas/mensal?mes=2026-03&departamento=3',
      true,
    ],
    ['m=rh&page=shifts&action=monthly&mes=2026-3', '/app/rh/escalas/mensal', true],
    [
      'm=rh&page=shifts&action=monthly_print&mes=2026-03',
      '/app/rh/escalas/mensal/imprimir?mes=2026-03',
      true,
    ],
    ['m=rh&page=vaccines', '/app/rh/vacinas', true],
    [
      'm=rh&page=vaccines&status=vencida&vaccine_id=2&department_id=5',
      '/app/rh/vacinas?situacao=vencida&vacina=2&departamento=5',
      true,
    ],
    ['m=rh&page=vaccines&action=requests&status=aberta', '/app/rh/vacinas/solicitacoes?status=aberta', true],
    // A rota GET do catálogo no roteador do PHP (C/VaccineController.php:359-369).
    ['m=rh&page=vaccines&action=catalog', '/app/admin/rh/vacinas', true],
    ['m=rh&page=vaccines&action=catalog&id=4', '/app/admin/rh/vacinas?editar=4', true],
    ['m=rh&page=vaccines&action=catalog&id=0', '/app/admin/rh/vacinas', true],
    ['m=rh&page=files&action=get&type=expiration&id=5', '/app/api/rh/arquivos/expiration/5', true],
    ['m=rh&page=files&action=get&type=vaccine&id=5', '/app/api/rh/arquivos/vaccine/5', true],
  ];
  for (const [q, caminho, exato] of casos) {
    it(q, () => {
      const d = t(q);
      if (caminho === null) expect(d).toBeNull();
      else expect(d).toEqual({ caminho, exato });
    });
  }

  it('o link dos avisos de vacina abre a ficha na aba Vacinas (fragmento da tela)', () => {
    const d = destinoDoLink('index.php?m=rh&page=employees&action=show&id=12#tabVacinas', DO_LINK);
    expect(d?.caminho).toBe('/app/rh/funcionarios/12#vacinas');
    // Outro fragmento não segue (só o que a tela entende).
    expect(destinoDoLink('index.php?m=rh&page=employees&action=show&id=12#x', DO_LINK)?.caminho).toBe(
      '/app/rh/funcionarios/12',
    );
  });

  it('a aba vaccines da Administração (o catálogo; com id, a vacina em edição)', () => {
    expect(destinoDoLink('index.php?m=admin&a=module&slug=rh&tab=vaccines', DO_LINK)?.caminho).toBe(
      '/app/admin/rh/vacinas',
    );
    expect(destinoDoLink('index.php?m=admin&a=module&slug=rh&tab=vaccines&id=3', DO_LINK)?.caminho).toBe(
      '/app/admin/rh/vacinas?editar=3',
    );
  });
});

describe('menu do RH × module.php (itens das partes a, b, c e d)', () => {
  const DA_PARTE_A = new Set([
    'employees',
    'trainings',
    'expirations',
    'vacations',
    'shifts',
    'schedules',
    'vaccines',
    // parte (c) (RHC3), nas posições do manifesto
    'birthdays',
    'recruitment',
    'talent_pool',
    'announcements',
    'surveys',
    'onboarding',
    'complaints',
    // parte (d): início
    'my',
    'dashboard',
    'requests',
    'rewards',
    // parte (d): fim
  ]);
  const conjuntos: Record<string, string[]> = {
    nenhuma: [],
    'só funcionários': ['employees.view'],
    'só treinamentos': ['trainings.view'],
    'só vencimentos': ['expirations.view'],
    'só férias': ['vacations.view'],
    'só escalas': ['shifts.view'],
    'só agenda': ['schedules.view'],
    'só vacinas': ['vaccines.view'],
    // parte (d): início
    'só Minha Área': ['my.view'],
    'só painel': ['dashboard.view'],
    'só solicitações': ['requests.view'],
    'só brindes': ['rewards.view'],
    // parte (d): fim
    ...Object.fromEntries(
      Object.entries(presetsDoModulo('rh')).map(([k, p]) => [`preset ${k}`, expandir('rh', p.chaves)]),
    ),
  };

  it('mesmas seções, itens, rótulos, ícones e chaves para cada conjunto de permissões', () => {
    const nomes = Object.keys(conjuntos);
    const php = consultarPhp<{ titulo: string; itens: { rotulo: string; icone: string; chave: string }[] }[]>(
      nomes.map((n) => ({ tipo: 'menu', module: 'rh', granted: conjuntos[n] })),
    );
    for (const [i, n] of nomes.entries()) {
      const concedidas = new Set(conjuntos[n]);
      const ts = rh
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

  it('a seção Configuração só com departamentos, cargos, acessos, catálogo de vacinas ou aniversariantes', () => {
    const titulos = (chaves: string[]) => rh.menu((k) => chaves.includes(k)).map((s) => s.titulo);
    expect(titulos(['departments.view'])).toContain('Configuração');
    expect(titulos(['positions.view'])).toContain('Configuração');
    expect(titulos(['employee_access.view'])).toContain('Configuração');
    expect(titulos(['vaccines.config'])).toContain('Configuração');
    expect(titulos(['birthdays.configure'])).toContain('Configuração');
    expect(titulos(['employees.view'])).not.toContain('Configuração');
  });
});
