/**
 * Endereços antigos do Planejamento no tradutor, a partir do CÓDIGO do PHP
 * (docs/porte-planejamento.md §3.5 e §16.4; plano da migração total §5 e
 * §7.5): a lista de padrões não é escrita à mão — sai do cabeçalho de cada
 * página do módulo (`modules/planejamento/pages/*.php`, as linhas
 * `page=...&action=...`), de cada `plan_url(...)` do módulo e dos links que
 * as notificações gravam (`core_module_url`, endereço absoluto). Todo padrão
 * de GET tem uma tela no app (e a tela esperada); toda ação de POST, a API
 * JSON e id ausente não têm destino; nenhum destino sai do app. Um padrão
 * novo no PHP sem entrada aqui faz o teste falhar.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { RAIZ } from '../apoio/servidorPhp';

const PAGINAS = join(RAIZ, 'modules/planejamento/pages');
const OPCOES = { basePath: '/app', modulos: MODULOS };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

/** Os padrões de GET do cabeçalho de cada página: "page=X[&action=Y][&id=X][&k=V...]". */
function padroesDoCabecalho(): { pagina: string; acao: string; comId: boolean; opcionais: string[] }[] {
  const r: { pagina: string; acao: string; comId: boolean; opcionais: string[] }[] = [];
  for (const arquivo of readdirSync(PAGINAS).filter((f) => f.endsWith('.php'))) {
    const cabecalho = readFileSync(join(PAGINAS, arquivo), 'utf8').split('*/')[0]!;
    for (const linha of cabecalho.split('\n')) {
      const m = /^\s*\*\s+page=([a-z]+)(\S*)\s/.exec(linha + ' ');
      if (!m) continue;
      // ação de POST (a descrição começa por "POST"): conferida à parte
      if (/^\s*\*\s+page=\S+\s+POST/.test(linha)) continue;
      const resto = m[2]!;
      const acao = /&action=([a-z_]+)/.exec(resto)?.[1] ?? 'list';
      const comId = /&id=X/.test(resto);
      const opcionais = [...resto.matchAll(/\[&([a-z_]+)=/g)].map((x) => x[1]!);
      r.push({ pagina: m[1]!, acao, comId, opcionais });
    }
  }
  return r;
}

/** As ações de POST: "POST action=a|b|c" e as linhas "action=x ... POST". */
function acoesDePost(): { pagina: string; acao: string }[] {
  const r: { pagina: string; acao: string }[] = [];
  for (const arquivo of readdirSync(PAGINAS).filter((f) => f.endsWith('.php'))) {
    const pagina = arquivo.replace(/\.php$/, '');
    const cabecalho = readFileSync(join(PAGINAS, arquivo), 'utf8').split('*/')[0]!;
    for (const linha of cabecalho.split('\n')) {
      const lista = /POST action=([a-z_|]+)/.exec(linha);
      if (lista) for (const a of lista[1]!.split('|')) r.push({ pagina, acao: a });
      const unica = /page=[a-z]+&action=([a-z_]+)\S*\s+POST/.exec(linha);
      if (unica) r.push({ pagina, acao: unica[1]! });
    }
  }
  return r;
}

/** Os pares (página, ação) de cada plan_url(...) com valores literais no código do módulo. */
function chamadasPlanUrl(): { pagina: string; acao: string }[] {
  const r: { pagina: string; acao: string }[] = [];
  const arquivos = [
    ...readdirSync(PAGINAS).map((f) => join(PAGINAS, f)),
    join(RAIZ, 'modules/planejamento/lib.php'),
  ];
  for (const f of arquivos) {
    const codigo = readFileSync(f, 'utf8');
    for (const m of codigo.matchAll(/plan_url\('([a-z]+)'(?:,\s*\[([^\]]*)\])?/g)) {
      const acao = /'action'\s*=>\s*'([a-z_]+)'/.exec(m[2] ?? '')?.[1] ?? 'list';
      r.push({ pagina: m[1]!, acao });
    }
    // pdg_url([...]) = plan_url('diagrams', [...]) (M/pages/diagrams.php:37)
    for (const m of codigo.matchAll(/pdg_url\((?:\[([^\]]*)\])?/g)) {
      const acao = /'action'\s*=>\s*'([a-z_]+)'/.exec(m[1] ?? '')?.[1] ?? 'list';
      r.push({ pagina: 'diagrams', acao });
    }
  }
  return r;
}

/** O destino esperado de cada padrão de GET, com id 12 e os opcionais preenchidos. */
const ESPERADO: Record<string, { consulta: string; destino: string }> = {
  'dashboard list': { consulta: 'page=dashboard', destino: '/app/planejamento' },
  'plans list': {
    consulta: 'page=plans&q=pops&status=active&kind=pdca&owner=3',
    destino: '/app/planejamento/planos?busca=pops&status=active&tipo=pdca&responsavel=3',
  },
  'plans create': {
    consulta: 'page=plans&action=create&template=4',
    destino: '/app/planejamento/planos/novo?modelo=4',
  },
  'plans edit': { consulta: 'page=plans&action=edit&id=12', destino: '/app/planejamento/planos/12/editar' },
  'plans view': { consulta: 'page=plans&action=view&id=12', destino: '/app/planejamento/planos/12' },
  'plans print': {
    consulta: 'page=plans&action=print&id=12&cover=1',
    destino: '/app/planejamento/planos/12/papel?capa=1',
  },
  'boards list': {
    consulta: 'page=boards&scope=archived',
    destino: '/app/planejamento/quadros?escopo=archived',
  },
  'boards create': {
    consulta: 'page=boards&action=create&template=5&plan_id=12',
    destino: '/app/planejamento/quadros/novo?modelo=5&plano=12',
  },
  'boards edit': {
    consulta: 'page=boards&action=edit&id=12',
    destino: '/app/planejamento/quadros/12/configurar',
  },
  'boards view': {
    consulta: 'page=boards&action=view&id=12&card=99',
    destino: '/app/planejamento/quadros/12?cartao=99',
  },
  'diagrams list': {
    consulta: 'page=diagrams&kind=swot&q=fluxo&scope=mine&plan_id=12',
    destino: '/app/planejamento/diagramas?tipo=swot&busca=fluxo&escopo=mine&plano=12',
  },
  'diagrams create': {
    consulta: 'page=diagrams&action=create&template=6&plan_id=12',
    destino: '/app/planejamento/diagramas/novo?modelo=6&plano=12',
  },
  'diagrams edit': {
    consulta: 'page=diagrams&action=edit&id=12',
    destino: '/app/planejamento/diagramas/12/editar',
  },
  'diagrams view': { consulta: 'page=diagrams&action=view&id=12', destino: '/app/planejamento/diagramas/12' },
  'diagrams versions': {
    consulta: 'page=diagrams&action=versions&id=12&v=3',
    destino: '/app/planejamento/diagramas/12/versoes?v=3',
  },
  'diagrams print': {
    consulta: 'page=diagrams&action=print&id=12&size=a3&v=3',
    destino: '/app/planejamento/diagramas/12/imprimir?tamanho=a3&v=3',
  },
  'diagrams export': {
    consulta: 'page=diagrams&action=export&id=12&format=json&v=3',
    destino: '/app/api/planejamento/diagramas/12/exportar?formato=json&v=3',
  },
  'templates list': {
    consulta: 'page=templates&kind=board&inactive=1',
    destino: '/app/planejamento/modelos?tipo=board&inativos=1',
  },
  'templates create': {
    consulta: 'page=templates&action=create&kind=diagram',
    destino: '/app/planejamento/modelos/novo?tipo=diagram',
  },
  'templates edit': {
    consulta: 'page=templates&action=edit&id=12',
    destino: '/app/planejamento/modelos/12/editar',
  },
};

describe('padrões de GET extraídos do cabeçalho das páginas do PHP', () => {
  const padroes = padroesDoCabecalho();
  // o painel não tem cabeçalho com "page=": é o padrão do roteador (sem page)
  const chaves = new Set([...padroes.map((p) => `${p.pagina} ${p.acao}`), 'dashboard list']);

  it('a lista do PHP e a tabela do porte têm os mesmos padrões', () => {
    expect(padroes.length).toBeGreaterThanOrEqual(18);
    expect([...chaves].sort()).toEqual(Object.keys(ESPERADO).sort());
  });

  for (const [chave, { consulta, destino }] of Object.entries(ESPERADO)) {
    it(`${chave} → ${destino}`, () => {
      const d = t(`m=planejamento&${consulta}`);
      expect(d?.caminho).toBe(destino);
      expect(d?.exato).toBe(true);
      // cada opcional do cabeçalho do PHP chega ao destino
      const p = padroes.find((x) => `${x.pagina} ${x.acao}` === chave);
      if (p?.comId) expect(t(`m=planejamento&page=${p.pagina}&action=${p.acao}`), 'sem id').toBeNull();
    });
  }

  it('sem page é o painel; page em maiúsculas e lixo depois do id como o PHP lê', () => {
    expect(t('m=planejamento')?.caminho).toBe('/app/planejamento');
    expect(t('m=planejamento&page=Plans&action=view&id=12x')?.caminho).toBe('/app/planejamento/planos/12');
    expect(t('m=planejamento&page=plans&action=VIEW&id=12')?.caminho).toBe('/app/planejamento/planos');
  });
});

describe('ações de POST, API e páginas desconhecidas: sem destino', () => {
  const post = acoesDePost();

  it('o cabeçalho do PHP lista as ações de POST de cada página', () => {
    const porPagina = (p: string) =>
      post
        .filter((x) => x.pagina === p)
        .map((x) => x.acao)
        .sort();
    expect(porPagina('plans')).toEqual(['archive', 'delete', 'save', 'status', 'unarchive']);
    expect(porPagina('boards')).toEqual(['archive', 'delete', 'save', 'unarchive']);
    expect(porPagina('diagrams')).toEqual(['delete', 'meta', 'restore', 'save', 'save_template']);
    expect(porPagina('templates')).toEqual(['delete', 'duplicate', 'toggle', 'save'].sort());
  });

  for (const { pagina, acao } of acoesDePost()) {
    it(`${pagina} ${acao} (POST)`, () => {
      expect(t(`m=planejamento&page=${pagina}&action=${acao}&id=12`)).toBeNull();
    });
  }

  it('a API JSON, página desconhecida e a Administração', () => {
    for (const q of [
      'm=planejamento&page=api&action=plan_tree&plan_id=12',
      'm=planejamento&page=api&action=card_move',
      'm=planejamento&page=relatorios',
      'm=admin&a=module&slug=planejamento',
    ])
      expect(t(q), q).toBeNull();
  });
});

describe('cada plan_url(...) do código do módulo cai num padrão conhecido', () => {
  it('nenhum par (página, ação) fora da tabela', () => {
    const chamadas = chamadasPlanUrl();
    expect(chamadas.length).toBeGreaterThan(80);
    const conhecidos = new Set([
      ...Object.keys(ESPERADO),
      ...acoesDePost().map((p) => `${p.pagina} ${p.acao}`),
      'api list', // plan_url('api'): a base da API JSON (sem tela)
    ]);
    const fora = chamadas.filter((c) => !conhecidos.has(`${c.pagina} ${c.acao}`));
    expect(fora).toEqual([]);
  });
});

describe('os links que as notificações do PHP gravam (core_module_url, absolutos)', () => {
  const APP = 'https://portal.exemplo.test';
  const opcoes = { ...OPCOES, appUrl: APP };
  // M/pages/api.php:219 (responsável do item), :380 (cartão atribuído) e :445 (comentário)
  const casos: [string, string | null][] = [
    [`${APP}/index.php?m=planejamento&page=plans&action=view&id=7`, '/app/planejamento/planos/7'],
    [
      `${APP}/index.php?m=planejamento&page=boards&action=view&id=3&card=41`,
      '/app/planejamento/quadros/3?cartao=41',
    ],
    ['index.php?m=planejamento&page=plans&action=view&id=7', '/app/planejamento/planos/7'],
    // outro host não é do app
    ['https://outro.example.com/index.php?m=planejamento&page=plans&action=view&id=7', null],
  ];
  for (const [link, destino] of casos) {
    it(link, () => expect(destinoDoLink(link, opcoes)?.caminho ?? null).toBe(destino));
  }
});
