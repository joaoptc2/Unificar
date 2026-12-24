/**
 * Revisão 2 da Aparência (docs/porte-aparencia.md, "Revisão, rodada 2"), a
 * parte do módulo compartilhado:
 *
 * - seg2-02: um CR (ou FF, ou CRLF) numa string do CSS livre não desalinha a
 *   leitura do semSeletorDeValor — o texto é normalizado como o navegador o
 *   pré-processa e servido assim;
 * - seg2-03: o @font-face sai do CSS livre servido e da amostra (semFontFace,
 *   cssLivreParaServir), em qualquer grafia e lugar, sem mexer no resto;
 * - fid2-01 e web2-02: a "Cor primária no escuro" igual à primária vale como
 *   vazia na paleta (o escuro clareia a primária), e corPropria;
 * - web2-01: o bloco do app da folha da marca troca o texto dos alertas com
 *   a mesma regra de paleta do cssDaMarca.
 */
import { describe, expect, it } from 'vitest';
import { Aparencia } from '../src';

const A = Aparencia;
const padrao = { ...A.PADROES_MARCA };

describe('seg2-02: quebra de linha do navegador no CSS livre servido', () => {
  const regra = `input[value$="1"]{background:url('uploads/k1.png')}`;

  it('CR, FF e CRLF fecham a string como no navegador: o [value] seguinte é neutralizado', () => {
    for (const quebra of ['\r', '\f', '\r\n', '\n']) {
      const servido = A.semSeletorDeValor(`a{b:"x${quebra}}${regra}`);
      expect(servido, JSON.stringify(quebra)).toContain('input[data-portal-sem-valor$="1"]');
      expect(servido, JSON.stringify(quebra)).not.toMatch(/\[\s*value/i);
      expect(servido, JSON.stringify(quebra)).not.toMatch(/[\r\f]/);
    }
  });

  it('várias regras numa linha só, depois de um CR: nenhuma escapa', () => {
    const regras = '0123456789.-'
      .split('')
      .map((c) => `input#login[value$="${c}"]{background-image:url('/app/icones/k-${c.charCodeAt(0)}.png')}`)
      .join('');
    const servido = A.cssLivreParaServir(`a{b:"x\r}${regras}`);
    expect(servido.match(/data-portal-sem-valor\$=/g)).toHaveLength(12);
    expect(servido).not.toMatch(/\[\s*value/i);
  });

  it('o texto sem CR não muda (a não ser os comentários, como antes)', () => {
    const css = '.a{color:red}\n.b::after{content:"[value=a]"}';
    expect(A.semSeletorDeValor(css)).toBe(css);
    expect(A.quebrasDoCss('a\r\nb\rc\fd')).toBe('a\nb\nc\nd');
  });
});

describe('seg2-03: @font-face fora do CSS livre servido', () => {
  const S = A.semFontFace;
  const face = (c: string) =>
    `@font-face{font-family:vaza;src:url('/app/icones/d-${c.charCodeAt(0)}.woff2');unicode-range:U+00${c
      .charCodeAt(0)
      .toString(16)}}`;

  it('as faces por caractere saem; a regra que usa a família fica (sem efeito)', () => {
    const css = '0123456789.-'.split('').map(face).join('') + '#login{font-family:vaza,sans-serif}';
    expect(S(css)).toBe('#login{font-family:vaza,sans-serif}');
  });

  it('qualquer grafia e lugar: maiúsculas, dentro de @media e @supports, prelúdio com espaço', () => {
    expect(S('@FONT-FACE {src:url(a)} .x{color:red}')).toBe(' .x{color:red}');
    expect(S('@media (min-width:1px){@font-face{src:url(a)}.y{color:blue}}')).toBe(
      '@media (min-width:1px){.y{color:blue}}',
    );
    expect(S('@supports (display:grid){@Font-Face{font-family:x}}')).toBe('@supports (display:grid){}');
    expect(S('@font-face\n{src:url(a)}.z{b:1}')).toBe('.z{b:1}');
  });

  it('chaves dentro de strings e parênteses não fecham a regra antes da hora', () => {
    expect(S('@font-face{font-family:"a}b";src:url(\'x}\')}.w{c:1}')).toBe('.w{c:1}');
    expect(S('@font-face{a:(}b{}c);d:[}]}.v{c:1}')).toBe('.v{c:1}');
  });

  it('não é @font-face: outro @, a palavra numa string ou num seletor, e @font-feature-values', () => {
    const intactos = [
      '.x::after{content:"@font-face{}"}',
      '@font-feature-values Font One{@styleset{nice-style:12}}',
      '@media print{.a{color:red}}',
      '.font-face{color:red}',
    ];
    for (const css of intactos) expect(S(css), css).toBe(css);
  });

  it('sem fechamento: vai até o fim do texto (o navegador também descarta)', () => {
    expect(S('.a{b:1}@font-face{src:url(x)')).toBe('.a{b:1}');
  });

  it('cssLivreParaServir: as três camadas juntas', () => {
    const css = `${face('1')}a{b:"x\r}input[value$="1"]{color:red}`;
    const servido = A.cssLivreParaServir(css);
    expect(servido).not.toMatch(/@font-face/i);
    expect(servido).not.toMatch(/\[\s*value/i);
    expect(servido).toContain('[data-portal-sem-valor$="1"]');
  });
});

describe('fid2-01 e web2-02: "Cor primária no escuro" igual à primária vale como vazia', () => {
  it('corPropria: igual (em qualquer grafia) dá vazio; diferente, inválida ou vazia fica', () => {
    expect(A.corPropria('#0d5c8f', '#0d5c8f')).toBe('');
    expect(A.corPropria(' #0D5C8F ', '#0d5c8f')).toBe('');
    expect(A.corPropria('#abc', '#AABBCC')).toBe('');
    expect(A.corPropria('#0d5c8f', '')).toBe('');
    expect(A.corPropria('#123456', '#0d5c8f')).toBe('#123456');
    expect(A.corPropria('', '#0d5c8f')).toBe('');
    expect(A.corPropria('azul', '#0d5c8f')).toBe('azul');
  });

  it('a paleta escura com dark_primary = primária é a mesma de dark_primary vazio (clareia)', () => {
    const vazio = A.paleta({ ...padrao, dark_primary: '' }, true);
    for (const igual of ['#0d5c8f', '#0D5C8F']) {
      const p = A.paleta({ ...padrao, dark_primary: igual }, true);
      expect(p).toEqual(vazio);
      expect(p['--portal-primary']).not.toBe('#0d5c8f');
      expect(A.razaoDeContraste(p['--portal-primary']!, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    }
    // Uma cor própria continua valendo.
    expect(A.paleta({ ...padrao, dark_primary: '#ABCDEF' }, true)['--portal-primary']).toBe('#abcdef');
  });

  it('a cor do topo igual à primária desenha o mesmo topo que a vazia', () => {
    const vazio = A.paleta({ ...padrao, topbar_bg: '' }, false);
    expect(A.paleta({ ...padrao, topbar_bg: padrao.primary }, false)['--portal-topbar-bg']).toBe(
      vazio['--portal-topbar-bg'],
    );
  });
});

describe('web2-01: o texto dos alertas pela paleta (bloco do app na folha da marca)', () => {
  const claro = '--portal-alerta-texto: initial;';
  const escuro = '--portal-alerta-texto: var(--portal-text);';

  it('claro: o texto calculado contra o fundo suave; a primária escurecida até 4,5:1', () => {
    const css = A.cssDoAppDaMarca({ ...padrao, theme_mode: 'claro' });
    expect(css).toContain(claro);
    expect(css).not.toContain(escuro);
    const primaria = /--portal-alerta-primaria: (#[0-9a-f]{6});/.exec(css)![1]!;
    expect(A.razaoDeContraste(primaria, A.sombrear(padrao.primary, 0.88))).toBeGreaterThanOrEqual(4.5);
  });

  it('escuro, auto e alternador: a mesma troca do cssDaMarca', () => {
    // Só o bloco escuro em :root (o bloco ganhou as variáveis da correção
    // das correções, em aparencia-revisao3.test.ts).
    const soEscuro = A.cssDoAppDaMarca({ ...padrao, theme_mode: 'escuro' });
    expect(soEscuro).toMatch(/^:root\{\n {4}--portal-alerta-texto: var\(--portal-text\);\n[^}]*\}\n$/);
    expect(soEscuro).not.toContain(claro);
    const auto = A.cssDoAppDaMarca({ ...padrao, theme_mode: 'auto' });
    expect(auto).toContain('@media (prefers-color-scheme: dark)');
    expect(auto).toContain(':root[data-portal-theme="escuro"]');
    expect(auto).toContain(':root[data-portal-theme="claro"]');
    const alternador = A.cssDoAppDaMarca({ ...padrao, theme_mode: 'claro', theme_toggle: '1' });
    expect(alternador).not.toContain('@media');
    expect(alternador).toContain(`:root[data-portal-theme="escuro"]{\n    ${escuro}`);
  });

  it('o tema pronto "Grafite" (fundo escuro no modo claro) fica com o texto do fundo suave', () => {
    const grafite = { ...padrao, ...A.TEMAS_PRONTOS.grafite.valores };
    const css = A.cssDoAppDaMarca(grafite);
    expect(css).toContain(claro);
    // O texto do tema é o claro (fundo escuro); o do alerta, não.
    expect(A.paleta(grafite, false)['--portal-text']).toBe('#e5e7eb');
    const p = A.paleta(grafite, false);
    for (const e of ['success', 'warning', 'danger', 'info']) {
      expect(A.razaoDeContraste(p[`--portal-${e}-text`]!, p[`--portal-${e}-soft`]!)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
