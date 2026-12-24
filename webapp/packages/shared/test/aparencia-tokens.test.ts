/**
 * O módulo único dos Tokens (docs/porte-aparencia.md §3.3, §7.2), sem PHP.
 *
 * A paridade que o scripts/test_contraste.php conferia entre o servidor
 * (Core\Tokens) e a tela (assets/core/contrast.js) muda de casa: os mesmos 18
 * pares escolhidos e os 200 sorteados (mt_rand, semente 20260915), com o
 * relatório do PHP 8.4 congelado em gabaritos/contraste.php84.json, agora
 * contra o módulo único — que é, ele mesmo, o que a tela usa. A régua é a do
 * script do PHP: tolerância de 0,011 na razão e igualdade de texto, nível e
 * resumo. O diferencial apps/api/test/diferencial/aparencia-tokens.test.ts
 * regera o gabarito com o PHP vivo e confere o resto da conta.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Aparencia } from '../src';

const A = Aparencia;
const aqui = dirname(fileURLToPath(import.meta.url));

interface CasoContraste {
  frente: string;
  fundo: string;
  relatorio: Aparencia.Relatorio;
}
const gabarito = JSON.parse(readFileSync(resolve(aqui, 'gabaritos/contraste.php84.json'), 'utf8')) as {
  semente: number;
  casos: CasoContraste[];
};

const semFiltro: Aparencia.FiltrosDaMarca = { html: (v) => v, css: (v) => v };

describe('paridade do contraste (o scripts/test_contraste.php no módulo único)', () => {
  it('tem os 218 pares do script do PHP', () => {
    expect(gabarito.semente).toBe(20260915);
    expect(gabarito.casos).toHaveLength(218);
  });

  it('servidor e tela concordam em todos os pares', () => {
    const divergentes: string[] = [];
    for (const c of gabarito.casos) {
      const ts = A.relatorioDeContraste(c.frente, c.fundo);
      const ok =
        Math.abs(ts.ratio - c.relatorio.ratio) <= 0.011 &&
        ts.nivel === c.relatorio.nivel &&
        ts.resumo === c.relatorio.resumo &&
        ts.texto === c.relatorio.texto &&
        ts.aa === c.relatorio.aa &&
        ts.aa_large === c.relatorio.aa_large &&
        ts.aaa === c.relatorio.aaa;
      if (!ok) divergentes.push(`${c.frente} sobre ${c.fundo}: PHP ${c.relatorio.texto} | TS ${ts.texto}`);
    }
    expect(divergentes).toEqual([]);
  });
});

describe('normalização (Tokens::isColor, color, int, choice, flag)', () => {
  it('cor: #abc e #aabbcc aparados, minúsculas, inválida vira a reserva', () => {
    expect(A.ehCor(' #ABC ')).toBe(true);
    expect(A.ehCor('#abcd')).toBe(false);
    // trim() do PHP: o espaço inseparável não é aparado
    expect(A.ehCor('\u00a0#abc')).toBe(false);
    expect(A.cor('#ABC')).toBe('#aabbcc');
    expect(A.cor('vermelho', '#123456')).toBe('#123456');
    expect(A.cor('expression(alert(1))')).toBe('');
  });

  it('inteiro: vazio e não numérico que dá 0 → padrão; senão preso à faixa', () => {
    expect(A.inteiro('', 0, 10, 7)).toBe(7);
    expect(A.inteiro('abc', 0, 10, 7)).toBe(7);
    expect(A.inteiro('0', 0, 10, 7)).toBe(0);
    expect(A.inteiro('12abc', 0, 10, 7)).toBe(10);
    expect(A.inteiro(' 1e1 ', 0, 100, 7)).toBe(10);
    expect(A.inteiro('-5', 0, 10, 7)).toBe(0);
  });

  it('escolha e marcador', () => {
    expect(A.escolha(' auto ', A.MODOS_TEMA, 'claro')).toBe('auto');
    expect(A.escolha('toString', A.MODOS_TEMA, 'claro')).toBe('claro');
    expect(A.escolha('b', ['a', 'b'], 'a')).toBe('b');
    expect(A.marcador('SIM')).toBe('1');
    expect(A.marcador(' on ')).toBe('1');
    expect(A.marcador('yes')).toBe('0');
    expect(A.marcador(1)).toBe('1');
  });
});

describe('Branding::normalizeField (a única fronteira, AP40)', () => {
  const n = (k: string, v: string, atual = '') => A.normalizarCampo(k, v, atual, semFiltro);

  it('cores: vazio → "", válida → minúsculas SEM expandir, inválida → o atual (ou o padrão)', () => {
    expect(n('primary', '')).toBe('');
    expect(n('primary', ' #ABC ')).toBe('#abc');
    expect(n('primary', 'azul', '#112233')).toBe('#112233');
    expect(n('primary', 'azul')).toBe('#0d5c8f');
    expect(n('dark_primary', 'azul')).toBe('');
  });

  it('listas, marcadores e faixas como o (int) do PHP', () => {
    expect(n('theme_mode', 'escuro')).toBe('escuro');
    expect(n('theme_mode', 'roxo', 'auto')).toBe('auto');
    expect(n('home_columns', '3')).toBe('3');
    expect(n('home_columns', '5')).toBe('4');
    expect(n('font', 'constructor')).toBe('system');
    expect(n('theme_toggle', 'on')).toBe('0');
    expect(n('theme_toggle', '1')).toBe('1');
    expect(n('radius', 'abc')).toBe('0');
    expect(n('sidebar_width', '1')).toBe('180');
    expect(n('font_size', '0')).toBe('16');
    expect(n('font_size', 'x')).toBe('16');
    expect(n('login_card_width', '')).toBe('420');
    expect(n('topbar_height', '9999')).toBe('88');
  });

  it('textos cortados por ponto de código; imagens nunca vêm do formulário', () => {
    expect(n('name', 'á'.repeat(130))).toBe('á'.repeat(120));
    expect(n('name', '😀'.repeat(121))).toBe('😀'.repeat(120));
    expect(n('login_message', 'x'.repeat(301)).length).toBe(300);
    expect(n('logo', 'uploads/branding/outro.png', 'uploads/branding/atual.png')).toBe(
      'uploads/branding/atual.png',
    );
    expect(n('chave_solta', 'y'.repeat(600)).length).toBe(500);
  });

  it('o corte do CSS recua até o último "}" (AP41)', () => {
    const css = 'a{b:c}'.repeat(3000) + 'z{';
    const cortado = A.cortarCss(css, 16384);
    expect(cortado.endsWith('}')).toBe(true);
    expect(A.contarPontos(cortado)).toBeLessThanOrEqual(16384);
    expect(A.cortarCss('x'.repeat(16390), 16384)).toBe('x'.repeat(16384));
  });

  it('normalizeAll: contra os padrões, vazio → padrão, imagens do gravado (AP42)', () => {
    const imagens = {
      logo: 'uploads/branding/logo_aaaaaaaaaaaa.png',
      logo_light: '',
      favicon: '',
      login_bg: '',
    };
    const v = A.normalizarTudo(
      { primary: 'roxo', accent: '', logo: 'uploads/x.png', radius: '30' },
      imagens,
      semFiltro,
    );
    expect(v.primary).toBe('#0d5c8f');
    expect(v.accent).toBe('#0f9d8f');
    expect(v.radius).toBe('24');
    expect(v.logo).toBe('uploads/branding/logo_aaaaaaaaaaaa.png');
  });
});

describe('paleta e folha da marca (AP13, AP14)', () => {
  const padrao = { ...A.PADROES_MARCA };

  it('a paleta escura clareia a primária até o contraste sobre o fundo escuro', () => {
    const escura = A.paleta(padrao, true);
    expect(A.razaoDeContraste(escura['--portal-primary']!, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    expect(escura['--portal-surface']).toBe(A.sombrear('#0f172a', 0.1));
    expect(escura['--portal-sidebar-text']).toBe('#cbd5e1');
    expect(A.paleta({ ...padrao, dark_primary: '#ABCDEF' }, true)['--portal-primary']).toBe('#abcdef');
  });

  it('as chaves das duas paletas são as mesmas, na mesma ordem', () => {
    expect(Object.keys(A.paleta(padrao, true))).toEqual(Object.keys(A.paleta(padrao, false)));
  });

  it('modo claro sem alternador: só o :root', () => {
    const css = A.cssDaMarca(padrao);
    expect(css.startsWith(':root{\n    --portal-primary: #0d5c8f;\n')).toBe(true);
    expect(css).not.toContain('data-portal-theme');
  });

  it('modo auto: @media e as duas regras do atributo, nessa ordem', () => {
    const css = A.cssDaMarca({ ...padrao, theme_mode: 'auto' });
    const media = css.indexOf('@media (prefers-color-scheme: dark)');
    const escuro = css.indexOf(':root[data-portal-theme="escuro"]');
    const claro = css.indexOf(':root[data-portal-theme="claro"]');
    expect(media).toBeGreaterThan(0);
    expect(escuro).toBeGreaterThan(media);
    expect(claro).toBeGreaterThan(escuro);
  });

  it('o fundo da entrada só entra com endereço no formato do app', () => {
    expect(A.cssDaMarca(padrao, '/uploads/branding/login_bg_aaaaaaaaaaaa.jpg')).toContain(
      "url('/uploads/branding/login_bg_aaaaaaaaaaaa.jpg')",
    );
    expect(A.cssDaMarca(padrao, "/x');}body{background:url('//mal")).not.toContain('body.portal-bare');
    expect(A.cssDaMarca(padrao, '/uploads/../segredo')).not.toContain('body.portal-bare');
  });
});

describe('herança (Tokens::resolve, printPalette; AP10, AP11)', () => {
  const valores = { ...A.PADROES_MARCA, primary: '#ABC', font: 'georgia' };
  const settings: Record<string, string> = { 'print.primary': '#112233', 'print.text': '  ' };
  const fonte: Aparencia.FonteDeTokens = { valores, lerSetting: (k) => settings[k] };

  it('mail e print sobem direto à marca; birthday e label leem print.* antes', () => {
    expect(A.resolverToken('mail', 'primary', '', fonte)).toBe('#ABC');
    expect(A.resolverToken('print', 'primary', '', fonte)).toBe('#ABC');
    expect(A.resolverToken('birthday', 'primary', '', fonte)).toBe('#112233');
    expect(A.resolverToken('label', 'text', '', fonte)).toBe('#212529');
    expect(A.resolverToken('label', 'font', '', fonte)).toBe(A.FONTES.georgia.pilha);
    expect(A.resolverToken('mail', 'primary', ' #fff ', fonte)).toBe('#fff');
  });

  it('a paleta de impressão herda a primária como gravada', () => {
    const p = A.paletaDeImpressao({}, fonte);
    expect(p.primary).toBe('#ABC');
    expect(p.muted).toBe(A.misturar('#212529', '#ffffff', 0.45));
    expect(A.paletaDeImpressao({ primary: '#FF0000', font: 'Arial' }, fonte)).toMatchObject({
      primary: '#ff0000',
      font: 'Arial',
    });
  });
});
