/**
 * Revisão "correção das correções" da Aparência (docs/porte-aparencia.md,
 * §18), a parte do módulo compartilhado — o bloco do app na folha da marca
 * (cssDoAppDaMarca):
 *
 * - web1-07: `--portal-esquema` diz a paleta que está valendo, com a MESMA
 *   troca do cssDaMarca (o modo, o @media do "auto", as regras do atributo):
 *   com fundo escuro no modo claro (o Grafite) a paleta é a clara;
 * - web2-01: `--portal-texto-superficie` é o texto da camada de contraste
 *   dentro dos cartões (o que contrasta com a superfície na paleta clara, o
 *   texto do tema na escura) e `--portal-texto-menu` o do título do menu
 *   lateral; a conta da camada (as misturas do portal.css) fica em 4,5:1 nos
 *   temas prontos, sobre o cartão e sobre o fundo da página.
 */
import { describe, expect, it } from 'vitest';
import { Aparencia } from '../src';

const A = Aparencia;
const padrao = { ...A.PADROES_MARCA };
const grafite = { ...padrao, ...A.TEMAS_PRONTOS.grafite.valores };
/** O tema pronto Grafite como o revisor gravou (menu mais escuro, texto do menu padrão). */
const revisor = { ...padrao, body_bg: '#111827', sidebar_bg: '#0b1220', primary: '#60a5fa' };

/** Os blocos `seletor{…}` de uma folha, na ordem (o @media do "auto" vira o seletor de dentro). */
function blocos(css: string): { seletor: string; corpo: string }[] {
  const saida: { seletor: string; corpo: string }[] = [];
  const re = /(:root[^{]*)\{\n([^}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) saida.push({ seletor: m[1]!.trim(), corpo: m[2]! });
  return saida;
}

/** Os valores que o cssDoAppDaMarca recebe (sem os literais do PADROES_MARCA). */
type Valores = Parameters<typeof A.cssDoAppDaMarca>[0];

const variavel = (corpo: string, nome: string): string | undefined =>
  new RegExp(`${nome}: ([^;]+);`).exec(corpo)?.[1];

describe('web1-07: --portal-esquema é a paleta aplicada, não a cor do fundo', () => {
  it('claro, escuro e o Grafite (fundo escuro no modo claro)', () => {
    expect(variavel(A.cssDoAppDaMarca({ ...padrao, theme_mode: 'claro' }), A.VARIAVEL_DO_ESQUEMA)).toBe(
      'claro',
    );
    expect(variavel(A.cssDoAppDaMarca({ ...padrao, theme_mode: 'escuro' }), A.VARIAVEL_DO_ESQUEMA)).toBe(
      'escuro',
    );
    expect(variavel(A.cssDoAppDaMarca({ ...grafite, theme_mode: 'claro' }), A.VARIAVEL_DO_ESQUEMA)).toBe(
      'claro',
    );
  });

  it('cada bloco da folha do PHP tem o bloco do app com o mesmo seletor e o esquema da paleta dele', () => {
    const combinacoes = [
      { theme_mode: 'claro', theme_toggle: '0' },
      { theme_mode: 'claro', theme_toggle: '1' },
      { theme_mode: 'escuro', theme_toggle: '0' },
      { theme_mode: 'escuro', theme_toggle: '1' },
      { theme_mode: 'auto', theme_toggle: '0' },
      { theme_mode: 'auto', theme_toggle: '1' },
    ];
    for (const base of [padrao, grafite, revisor]) {
      for (const c of combinacoes) {
        const v = { ...base, ...c };
        const php = blocos(A.cssDaMarca(v));
        const app = blocos(A.cssDoAppDaMarca(v));
        const rotulo = `${base.body_bg} ${c.theme_mode} alternador=${c.theme_toggle}`;
        expect(
          app.map((b) => b.seletor),
          rotulo,
        ).toEqual(php.map((b) => b.seletor));
        php.forEach((b, i) => {
          // A paleta escura tem o "apagado" #9aa4b2; a clara, #6c757d.
          const escura = variavel(b.corpo, '--portal-muted') === '#9aa4b2';
          expect(variavel(app[i]!.corpo, A.VARIAVEL_DO_ESQUEMA), `${rotulo} ${b.seletor}`).toBe(
            escura ? 'escuro' : 'claro',
          );
        });
      }
    }
  });
});

describe('web2-01: o texto da camada de contraste por fundo', () => {
  it('superfície: o texto que contrasta com o cartão na clara, o do tema na escura', () => {
    for (const base of [padrao, grafite, revisor]) {
      const claro = A.cssDoAppDaMarca({ ...base, theme_mode: 'claro' });
      expect(variavel(claro, '--portal-texto-superficie')).toBe('#212529');
      expect(
        A.razaoDeContraste('#212529', A.paleta(base, false)['--portal-surface']!),
      ).toBeGreaterThanOrEqual(4.5);
      const escuro = A.cssDoAppDaMarca({ ...base, theme_mode: 'escuro' });
      expect(variavel(escuro, '--portal-texto-superficie')).toBe('var(--portal-text)');
    }
    // No Grafite o texto do tema (escolhido pelo fundo da página) é o claro:
    // era para ele que a camada puxava dentro do cartão branco.
    expect(A.paleta(grafite, false)['--portal-text']).toBe('#e5e7eb');
  });

  it('menu: o texto do menu quando contrasta com o fundo dele, senão o que contrasta', () => {
    const menu = (v: Valores, escuro: boolean) =>
      variavel(A.cssDoAppDaMarca({ ...v, theme_mode: escuro ? 'escuro' : 'claro' }), '--portal-texto-menu');
    expect(menu(padrao, false)).toBe('var(--portal-sidebar-text)');
    expect(menu(grafite, false)).toBe('var(--portal-sidebar-text)');
    expect(menu(padrao, true)).toBe('var(--portal-sidebar-text)');
    // Menu escuro com o texto do menu padrão (#495057, escuro): o claro.
    expect(menu(revisor, false)).toBe('#e5e7eb');
    // Menu claro no tema escuro (o texto do menu do escuro é fixo, claro): o escuro.
    expect(menu({ ...padrao, dark_sidebar_bg: '#ffffff' }, true)).toBe('#212529');
  });

  it('link da camada na superfície: o da paleta quando passa, escurecido até 4,5:1 quando não', () => {
    const link = (v: Valores) =>
      variavel(A.cssDoAppDaMarca({ ...v, theme_mode: 'claro' }), '--portal-link-superficie');
    // A primária padrão: o link da paleta já passa e não muda.
    expect(link(padrao)).toBe(A.paleta(padrao, false)['--bs-link-color']);
    // A primária clara do revisor: escurecido até 4,5:1 sobre o cartão branco.
    const claro = link(revisor)!;
    expect(claro).not.toBe(A.paleta(revisor, false)['--bs-link-color']);
    expect(A.razaoDeContraste(claro, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(
      variavel(A.cssDoAppDaMarca({ ...revisor, theme_mode: 'escuro' }), '--portal-link-superficie'),
    ).toBe('var(--bs-link-color)');
  });

  /**
   * A conta das misturas da camada (portal.css, "web1-03"): color-mix(in srgb,
   * A x%, B) é o misturar(A, B, 1 − x) do módulo. Sobre o cartão vale o
   * --portal-texto-superficie (e o --portal-link-superficie no link-botão);
   * sobre o fundo da página, o --portal-text (e o link da paleta).
   */
  type Peca = (p: Record<string, string>, naSuperficie: string | null) => string;
  const MISTURAS: [string, Peca, number][] = [
    ['btn-link', (p, link) => link ?? p['--bs-link-color']!, 0.7],
    ['text-muted', (p) => p['--portal-muted']!, 0.72],
    ['code', () => '#d63384', 0.55],
    ['btn-outline-primary', (p) => p['--portal-primary']!, 0.65],
    ['btn-outline-secondary', (p) => p['--portal-muted']!, 0.6],
    ['btn-outline-success', (p) => p['--portal-success']!, 0.45],
    ['btn-outline-warning', (p) => p['--portal-warning']!, 0.45],
    ['btn-outline-danger', (p) => p['--portal-danger']!, 0.45],
    ['btn-outline-info', (p) => p['--portal-info']!, 0.45],
  ];

  it('as peças da camada ficam em 4,5:1 sobre o cartão, nos temas prontos e no Grafite do revisor (paleta clara)', () => {
    const falhas: string[] = [];
    const temas: [string, Record<string, string>][] = [
      ...Object.entries(A.TEMAS_PRONTOS).map(([n, t]): [string, Record<string, string>] => [n, t.valores]),
      ['revisor', revisor],
    ];
    for (const [nome, valores] of temas) {
      const v = { ...padrao, ...valores, theme_mode: 'claro' };
      const p = A.paleta(v, false);
      const app = A.cssDoAppDaMarca(v);
      const superficie = variavel(app, '--portal-texto-superficie')!;
      const link = variavel(app, '--portal-link-superficie')!;
      for (const [peca, base, x] of MISTURAS) {
        const noCartao = A.misturar(base(p, link), superficie, 1 - x);
        const r1 = A.razaoDeContraste(noCartao, p['--portal-surface']!);
        if (r1 < 4.5) falhas.push(`${nome} ${peca} no cartão ${r1.toFixed(2)}`);
        // Sobre o fundo da página: só os temas prontos (a primária clara do
        // revisor sobre o fundo escuro é o link da paleta, como no PHP).
        if (nome === 'revisor') continue;
        const naPagina = A.misturar(base(p, null), p['--portal-text']!, 1 - x);
        const r2 = A.razaoDeContraste(naPagina, p['--portal-body-bg']!);
        if (r2 < 4.5) falhas.push(`${nome} ${peca} na página ${r2.toFixed(2)}`);
      }
    }
    expect(falhas).toEqual([]);
  });
});
