/**
 * Diferencial das LISTAS e dos FILTROS do Planejamento contra a tela do PHP
 * (docs/porte-planejamento.md §16.4, etapa Integrar; PL18–PL20, PL69, PL70,
 * PL108, PL109, PL142). Pendente desde a etapa API (§14.4).
 *
 * Numa cópia do banco do ambiente de testes (scripts/ambiente-testes.php)
 * com volume fictício por cima — 420 planos (tipos, status, setores,
 * responsáveis, excluídos, ações atrasadas), 420 quadros (privados,
 * arquivados, membros, cartões em coluna concluída), 150 diagramas
 * (privados, excluídos, vinculados a planos) e 30 modelos (ativos e
 * desativados) —, a mesma pessoa abre a mesma lista com os mesmos filtros
 * no PHP vivo (o HTML da tela) e no app (a API que a tela do app mostra). Se
 * comparam, na ordem: quais linhas aparecem (o teto de 300/120 incluído) e o
 * que cada linha mostra (título, setor, tipo, responsável, período,
 * progresso, ações feitas/total e atrasadas, status; cadeado, descrição com
 * 90, plano, cartões feitos/total, membros, criador e atualização; versão,
 * autor; grupo, "sistema"/criador, "desativado", "Usar modelo").
 *
 * Duas pessoas: a gestora (todas as permissões: vê os privados) e a
 * colaboradora (só ver, criar quadro e diagrama: a privacidade e os "meus"
 * valem). Dados fictícios (e-mails @example.com).
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Planejamento } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, nomeDaCopia } from '../apoio/nucleo';
import { gerarDiagramas, gerarModelos, gerarPlanos, gerarQuadros } from '../apoio/planejamentoVolume';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const BANCO = nomeDaCopia('plalis');
/**
 * A porta da faixa da etapa (8933); com FAIXA_PORTAS_PHP_TESTE (cada frente com a sua faixa
 * numa máquina compartilhada), a primeira livre dela.
 */
const OPCOES_PHP = process.env.FAIXA_PORTAS_PHP_TESTE ? {} : { porta: 8933 };
const P = 'dflis_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const PHP = 'index.php?m=planejamento';
const exec = promisify(execFile);
const { ROTULOS_STATUS_PLANO, ROTULOS_TIPO_DIAGRAMA, ROTULOS_TIPO_PLANO, ROTULOS_TIPO_QUADRO } = Planejamento;
const TODAS = [
  'dashboard.view',
  'plans.view', 'plans.create', 'plans.edit', 'plans.delete', 'plans.export',
  'boards.view', 'boards.create', 'boards.edit', 'boards.delete', 'boards.cards',
  'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.delete', 'diagrams.export',
  'templates.view', 'templates.create', 'templates.edit', 'templates.delete',
]; // prettier-ignore
const COLAB = [
  'dashboard.view',
  'plans.view',
  'boards.view',
  'boards.create',
  'diagrams.view',
  'diagrams.create',
  'templates.view',
];

type Quem = 'gestora' | 'colab';
let amb: AmbienteTeste;
let php: ServidorPhp;
const sessoes = {} as Record<Quem, Sessao>;
const clientes = {} as Record<Quem, ClientePhp>;
const ids = { gestora: 0, colab: 0, planoComDiagramas: 0 };

async function api<T>(quem: Quem, url: string): Promise<T> {
  const s = comSessao(sessoes[quem]);
  const r = await amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: s.headers });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<T>();
}
async function tela(quem: Quem, caminho: string): Promise<string> {
  const r = await clientes[quem].get(caminho);
  expect(r.status).toBe(200);
  return r.corpo;
}
const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

const des = (s: string) => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); // prettier-ignore
const br = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const brHora = (d: string) => `${br(d)} ${d.slice(11, 16)}`;
/** mb_strimwidth(s, 0, 90, '…') (texto latino: largura = caracteres). */
const largura = (s: string, n: number) => ([...s].length <= n ? s : `${[...s].slice(0, n - 1).join('')}…`);
const um = (re: RegExp, s: string) => {
  const m = re.exec(s);
  return m ? des(m[1]!) : null;
};
/** Os blocos de cada linha: do marcador até o próximo. */
function blocos(html: string, marcador: string): string[] {
  return html.split(marcador).slice(1);
}

beforeAll(async () => {
  apagarBanco(BANCO);
  await exec(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), BANCO], {
    cwd: RAIZ,
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
  amb = await montarAmbiente({ extra: { DB_NAME: BANCO } });
  const db = amb.deps.banco.db;
  const hash = await gerarHashSenha(SENHA);
  ids.gestora = await criarUsuario(db, {
    username: `${P}gestora`,
    hash,
    email: `${P}gestora@example.com`,
    nome: 'Pessoa Gestora da Lista',
  });
  ids.colab = await criarUsuario(db, {
    username: `${P}colab`,
    hash,
    email: `${P}colab@example.com`,
    nome: 'Pessoa Colaboradora da Lista',
  });
  await conceder(db, 'user', ids.gestora, 'planejamento', TODAS);
  await conceder(db, 'user', ids.colab, 'planejamento', COLAB);
  const [semeados] = (await db.execute(
    sql`SELECT id FROM users WHERE active = 1 ORDER BY id LIMIT 6`,
  )) as unknown as [{ id: number }[]];
  const usuarios = [ids.gestora, ids.colab, ...semeados.map((u) => u.id)];
  const { planos } = await gerarPlanos(db, {
    semente: 7301,
    quantos: 420,
    itens: [0, 8],
    profundidade: 3,
    usuarios,
    marca: 'Plano fictício da lista',
    excluidos: 0.05,
    atrasados: 0.15,
  });
  await gerarQuadros(db, {
    semente: 7302,
    quantos: 420,
    cartoes: [0, 6],
    usuarios,
    marca: 'Quadro fictício da lista',
    privados: 0.3,
    arquivados: 0.15,
    planos: planos.slice(0, 40),
  });
  ids.planoComDiagramas = planos[3]!;
  await gerarDiagramas(db, {
    semente: 7303,
    quantos: 150,
    nos: [1, 6],
    usuarios,
    marca: 'Diagrama fictício da lista',
    privados: 0.3,
    excluidos: 0.05,
    planos: [ids.planoComDiagramas, planos[5]!, planos[8]!],
    miniatura: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  });
  await gerarModelos(db, { semente: 7304, quantos: 30, usuarios, marca: 'Modelo fictício da lista' });
  await limparTentativas(amb.deps);
  php = await ServidorPhp.iniciar(BANCO, {}, OPCOES_PHP);
  for (const quem of ['gestora', 'colab'] as const) {
    const e = await entrar(amb.app, `${P}${quem}`, SENHA);
    if (!e.sessao) throw new Error(`login no app falhou (${quem})`);
    sessoes[quem] = e.sessao;
    clientes[quem] = new ClientePhp(php.url);
    await clientes[quem].entrar(`${P}${quem}`, SENHA);
  }
}, 300_000);

afterAll(async () => {
  await php?.parar();
  await amb?.encerrar();
  apagarBanco(BANCO);
});

// ------------------------------------------------------------------ planos

describe('planos (PL18–PL20)', () => {
  /** [filtros do PHP, filtros da API] */
  const casos = (): [Record<string, string>, Record<string, string>][] => [
    [{}, {}],
    [{ status: '' }, { status: '' }],
    ...(['draft', 'active', 'completed', 'archived', 'open', 'xyz'] as const).map(
      (s) => [{ status: s }, { status: s }] as [Record<string, string>, Record<string, string>],
    ),
    ...(['work_plan', 'strategic', 'operational', 'project', 'pdca', 'other', 'xyz'] as const).map(
      (k) =>
        [
          { status: '', kind: k },
          { status: '', tipo: k },
        ] as [Record<string, string>, Record<string, string>],
    ),
    [{ owner: String(ids.gestora) }, { responsavel: String(ids.gestora) }],
    [
      { status: '', owner: String(ids.colab) },
      { status: '', responsavel: String(ids.colab) },
    ],
    [
      { status: '', owner: '-3' },
      { status: '', responsavel: '-3' },
    ],
    [
      { status: '', q: 'Treinar' },
      { status: '', busca: 'Treinar' },
    ],
    [
      { status: '', q: '  qualidade  ' },
      { status: '', busca: '  qualidade  ' },
    ],
    [
      { status: '', q: 'acao' },
      { status: '', busca: 'acao' },
    ],
    [
      { status: '', q: 'fict_cio' },
      { status: '', busca: 'fict_cio' },
    ],
    [{ q: '%' }, { busca: '%' }],
    [{ q: 'nada-que-exista-XYZ' }, { busca: 'nada-que-exista-XYZ' }],
    [
      { status: 'active', kind: 'pdca', q: 'equipe' },
      { status: 'active', tipo: 'pdca', busca: 'equipe' },
    ],
  ];

  it('as mesmas linhas, na mesma ordem e com o mesmo conteúdo, em cada filtro', async () => {
    let comTeto = 0;
    let comAtrasadas = 0;
    for (const quem of ['gestora', 'colab'] as const) {
      for (const [f, a] of casos()) {
        const h = await tela(quem, `${PHP}&page=plans&${qs(f)}`);
        const corpo = h.slice(h.indexOf('<tbody>'), h.indexOf('</tbody>'));
        const doPhp = blocos(corpo, '<tr>')
          .filter((b) => b.includes('fw-semibold'))
          .map((b) => {
            const tds = [...b.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!);
            return [
              Number(/[;&]id=(\d+)"/.exec(tds[0]!)![1]),
              um(/fw-semibold text-decoration-none" href="[^"]*">([^<]*)<\/a>/, tds[0]!),
              um(/<div class="small text-muted">([^<]*)<\/div>/, tds[0]!),
              des(tds[1]!),
              des(tds[2]!),
              des(tds[3]!),
              Number(/(\d+)%<\/div>/.exec(tds[4]!)![1]),
              tds[5]!.replace(/<span[^>]*>(\d+)<\/span>/, '[$1]').trim(),
              um(/<span class="badge[^"]*">([^<]*)<\/span>/, tds[6]!),
            ];
          });
        const r = await api<Planejamento.ListaPlanosResposta>(quem, `${PL}/planos?${qs(a)}`);
        const doApp = r.planos.map((p) => {
          const periodo = [br(p.inicio), br(p.fim)].filter(Boolean).join(' a ') || '—';
          return [
            p.id,
            p.titulo,
            p.setor || null,
            ROTULOS_TIPO_PLANO[p.tipo],
            p.responsavel || '—',
            periodo,
            p.progresso,
            `${p.acoesFeitas}/${p.acoesTotal}${p.atrasados ? ` [${p.atrasados}]` : ''}`,
            ROTULOS_STATUS_PLANO[p.status],
          ];
        });
        expect(doApp, `${quem} ${JSON.stringify(f)}`).toEqual(doPhp);
        if (h.includes('Nenhum plano encontrado.')) expect(doApp).toEqual([]);
        if (doApp.length === 300) comTeto++;
        comAtrasadas += r.planos.filter((p) => p.atrasados > 0).length;
      }
    }
    // o volume chegou ao teto e há atrasadas (a comparação não foi trivial)
    expect(comTeto).toBeGreaterThan(0);
    expect(comAtrasadas).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ quadros

describe('quadros (PL69, PL70)', () => {
  it('cada aba, para quem vê os privados e para quem não vê', async () => {
    const vistos = { privados: 0, arquivados: 0, teto: 0 };
    for (const quem of ['gestora', 'colab'] as const) {
      for (const escopo of ['all', 'mine', 'public', 'archived', 'xyz', '']) {
        const h = await tela(quem, `${PHP}&page=boards${escopo ? `&scope=${escopo}` : ''}`);
        const corpo = h.slice(h.indexOf('<tbody>'), h.indexOf('</tbody>'));
        const doPhp = blocos(corpo, '<tr>')
          .filter((b) => b.includes('fw-semibold'))
          .map((b) => {
            const tds = [...b.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!);
            const divs = [...tds[0]!.matchAll(/<div class="small text-muted">([\s\S]*?)<\/div>/g)].map(
              (m) => m[1]!,
            );
            const plano = divs.find((d) => d.includes('bi-clipboard2-check'));
            const descricao = divs.find((d) => !d.includes('bi-clipboard2-check'));
            return [
              Number(/[;&]id=(\d+)"/.exec(tds[0]!)![1]),
              um(/fw-semibold text-decoration-none" href="[^"]*">([^<]*)<\/a>/, tds[0]!),
              tds[0]!.includes('title="Privado"'),
              descricao === undefined ? null : des(descricao),
              plano === undefined ? null : des(plano.replace(/^<i[^>]*><\/i> /, '')),
              des(tds[1]!),
              tds[2],
              Number(tds[3]),
              des(tds[4]!),
              tds[5],
              tds[6]!.includes('title="Configurar"'),
              tds[6]!.includes('title="Desarquivar"'),
            ];
          });
        const r = await api<Planejamento.ListaQuadrosResposta>(
          quem,
          `${PL}/quadros${escopo ? `?escopo=${escopo}` : ''}`,
        );
        const doApp = r.quadros.map((q) => [
          q.id,
          q.nome,
          q.privado,
          q.descricao ? largura(q.descricao, 90) : null,
          q.planoTitulo || null,
          ROTULOS_TIPO_QUADRO[q.tipo],
          `${q.cartoesFeitos}/${q.cartoesTotal}`,
          q.membros,
          q.criador || '—',
          brHora(q.atualizadoEm),
          r.pode.configurar && !q.arquivado,
          r.pode.arquivarExcluir && q.arquivado,
        ]);
        expect(doApp, `${quem} ${escopo}`).toEqual(doPhp);
        const vazio = escopo === 'archived' ? 'Nenhum quadro arquivado.' : 'Nenhum quadro.';
        expect(h.includes(vazio)).toBe(doApp.length === 0);
        vistos.privados += r.quadros.filter((q) => q.privado).length;
        vistos.arquivados += r.quadros.filter((q) => q.arquivado).length;
        if (doApp.length === 300) vistos.teto++;
      }
    }
    expect(vistos.privados).toBeGreaterThan(0);
    expect(vistos.arquivados).toBeGreaterThan(0);
    expect(vistos.teto).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ diagramas

describe('diagramas (PL108, PL109)', () => {
  const casos = (): [Record<string, string>, Record<string, string>][] => [
    [{}, {}],
    [{ scope: 'mine' }, { escopo: 'mine' }],
    [{ scope: 'xyz' }, { escopo: 'xyz' }],
    ...Object.keys(ROTULOS_TIPO_DIAGRAMA).map(
      (k) => [{ kind: k }, { tipo: k }] as [Record<string, string>, Record<string, string>],
    ),
    [{ kind: 'xyz' }, { tipo: 'xyz' }],
    [{ q: 'processo' }, { busca: 'processo' }],
    [{ q: '  _ ' }, { busca: '  _ ' }],
    // a busca vai até 100 caracteres: o resto é cortado, nos dois
    [{ q: `Diagrama fictício${'x'.repeat(120)}` }, { busca: `Diagrama fictício${'x'.repeat(120)}` }],
    [{ q: `Diagrama fictício da lista 1${' '.repeat(90)}zz` }, { busca: `Diagrama fictício da lista 1${' '.repeat(90)}zz` }], // prettier-ignore
    [{ plan_id: String(ids.planoComDiagramas) }, { plano: String(ids.planoComDiagramas) }],
    [
      { scope: 'mine', kind: 'flowchart', q: 'fictício' },
      { escopo: 'mine', tipo: 'flowchart', busca: 'fictício' },
    ],
  ];

  it('os mesmos cartões, na mesma ordem e com o mesmo conteúdo, em cada filtro', async () => {
    let teto = 0;
    let privados = 0;
    for (const quem of ['gestora', 'colab'] as const) {
      for (const [f, a] of casos()) {
        const h = await tela(quem, `${PHP}&page=diagrams&${qs(f)}`);
        const doPhp = blocos(h, '<div class="col-sm-6 col-lg-4 col-xxl-3">').map((b) => [
          Number(/card-title fw-semibold mb-1"><a class="text-decoration-none" href="[^"]*[;&]id=(\d+)"/.exec(b)![1]),
          um(/card-title fw-semibold mb-1"><a class="text-decoration-none" href="[^"]*">([^<]*)<\/a>/, b),
          /card-title fw-semibold mb-1"><a class="text-decoration-none" href="[^"]*action=edit/.test(b),
          b.includes('title="Privado"'),
          um(/<span class="badge text-bg-light border">([^<]*)<\/span>/, b),
          Number(/>v(\d+)<\/span>/.exec(b)![1]),
          um(/title="Plano vinculado"><i class="bi bi-clipboard2-check"><\/i> ([^<]*)<\/span>/, b),
          um(/<div class="small text-muted mt-1">([^<]*)<\/div>/, b),
          um(/flex-grow-1 text-truncate">([^<]*)<\/span>/, b),
          b.includes('title="Excluir"'),
        ]); // prettier-ignore
        const contagem = Number(/(\d+) diagramas?<\/div>/.exec(h)![1]);
        const r = await api<Planejamento.ListaDiagramasResposta>(quem, `${PL}/diagramas?${qs(a)}`);
        const doApp = r.diagramas.map((d) => [
          d.id,
          d.titulo,
          r.pode.editar,
          !d.publico,
          ROTULOS_TIPO_DIAGRAMA[d.tipo],
          d.versao,
          d.planoTitulo || null,
          d.descricao ? largura(d.descricao, 90) : null,
          `${d.autor || '—'} · ${brHora(d.atualizadoEm)}`,
          r.pode.excluir,
        ]);
        expect(doApp, `${quem} ${JSON.stringify(f)}`).toEqual(doPhp);
        expect(contagem).toBe(doApp.length);
        expect(h.includes('Nenhum diagrama encontrado.')).toBe(doApp.length === 0);
        if (doApp.length === 120) teto++;
        privados += r.diagramas.filter((d) => !d.publico).length;
      }
    }
    expect(teto).toBeGreaterThan(0);
    expect(privados).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ modelos

describe('modelos (PL142)', () => {
  it('grupos, ordem, "sistema"/criador, "desativado" e "Usar modelo" em cada aba', async () => {
    for (const quem of ['gestora', 'colab'] as const) {
      for (const tipo of ['', 'plan', 'board', 'diagram', 'xyz']) {
        for (const inativos of ['', '1']) {
          const f = { ...(tipo ? { kind: tipo } : {}), ...(inativos ? { inactive: inativos } : {}) };
          const h = await tela(quem, `${PHP}&page=templates&${qs(f)}`);
          const doPhp: unknown[][] = [];
          let grupo = '';
          for (const parte of h.split(/(?=<h2 class="h6 text-muted mt-2 mb-2">)|(?=<div class="col-12 col-md-6 col-xl-4">)/)) {
            const g = /^<h2 class="h6 text-muted mt-2 mb-2"><i[^>]*><\/i>([^<]*)<\/h2>/.exec(parte);
            if (g) grupo = des(g[1]!);
            if (!parte.startsWith('<div class="col-12 col-md-6 col-xl-4">')) continue;
            doPhp.push([
              grupo,
              um(/<div class="fw-semibold">([^<]*)<\/div>/, parte),
              parte.includes('text-bg-info fw-normal">sistema<')
                ? 'sistema'
                : um(/<span class="badge text-bg-light border fw-normal">([^<]*)<\/span>/, parte),
              parte.includes('fw-normal">desativado<'),
              um(/<p class="small mb-2">([^<]*)<\/p>/, parte),
              parte.includes('Usar modelo'),
            ]);
          } // prettier-ignore
          const r = await api<Planejamento.ListaModelosResposta>(
            quem,
            `${PL}/modelos?${qs({ ...(tipo ? { tipo } : {}), ...(inativos ? { inativos } : {}) })}`,
          );
          const titulos = {
            plan: 'Modelos de plano de trabalho',
            board: 'Modelos de quadro',
            diagram: 'Modelos de diagrama / fluxograma',
          } as const;
          const doApp = r.modelos.map((m) => [
            titulos[m.tipo],
            m.nome,
            m.sistema ? 'sistema' : m.criador || 'personalizado',
            !m.ativo,
            m.descricao || null,
            m.podeUsar,
          ]);
          expect(doApp, `${quem} ${JSON.stringify(f)}`).toEqual(doPhp);
          expect(h.includes('Exibindo modelos')).toBe(r.inativos);
          expect(/Nenhum modelo( desativado)?( deste tipo)?\./.test(h)).toBe(doApp.length === 0);
        }
      }
    }
  });
});
