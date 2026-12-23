/**
 * Contratos da Aparência (docs/porte-aparencia.md §8): os catálogos contra o
 * Branding do PHP 8.4 (gabarito tirado pelo caso 'catalogosMarca' do harness
 * dos diferenciais; o diferencial aparencia-catalogos confere que ele não
 * envelheceu), os tetos e as recusas dos contratos, e os textos com número.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Aparencia } from '../src';

interface CatalogosPhp {
  DEFAULTS: Record<string, string>;
  FONTS: Record<string, { label: string; stack: string }>;
  DENSITIES: Record<string, { label: string; scale: string }>;
  SHADOWS: Record<string, { label: string; card: string; topbar: string; hover: string }>;
  SIDEBAR_MODES: Record<string, string>;
  THEME_MODES: Record<string, string>;
  HOME_LAYOUTS: Record<string, string>;
  HOME_COLUMNS: Record<string, string>;
  HOME_TONES: Record<string, string>;
  LOGIN_LAYOUTS: Record<string, string>;
  STATES: Record<string, string>;
  TOPBAR_STYLES: Record<string, string>;
  POR_UNIDADE: string[];
  presets: Record<string, { label: string; values: Record<string, string> }>;
  UPLOAD_DIR: string;
}

const php = JSON.parse(
  readFileSync(new URL('./gabaritos/aparencia-catalogos.php84.json', import.meta.url), 'utf8'),
) as CatalogosPhp;

const soRotulos = (o: Record<string, { rotulo: string }>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.rotulo]));
const rotulosPhp = (o: Record<string, { label: string }>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.label]));

describe('catálogos × Core\\Branding (PHP 8.4)', () => {
  it('as 44 chaves, na mesma ordem e com os mesmos padrões', () => {
    expect(Object.keys(Aparencia.PADROES_MARCA)).toEqual(Object.keys(php.DEFAULTS));
    expect(Aparencia.CHAVES_MARCA).toHaveLength(44);
    expect({ ...Aparencia.PADROES_MARCA }).toEqual(php.DEFAULTS);
  });

  it('fontes, densidades e sombras', () => {
    expect(soRotulos(Aparencia.FONTES)).toEqual(rotulosPhp(php.FONTS));
    expect(Object.fromEntries(Object.entries(Aparencia.FONTES).map(([k, v]) => [k, v.pilha]))).toEqual(
      Object.fromEntries(Object.entries(php.FONTS).map(([k, v]) => [k, v.stack])),
    );
    expect(soRotulos(Aparencia.DENSIDADES)).toEqual(rotulosPhp(php.DENSITIES));
    expect(Object.fromEntries(Object.entries(Aparencia.DENSIDADES).map(([k, v]) => [k, v.escala]))).toEqual(
      Object.fromEntries(Object.entries(php.DENSITIES).map(([k, v]) => [k, v.scale])),
    );
    expect(
      Object.fromEntries(
        Object.entries(Aparencia.SOMBRAS).map(([k, v]) => [
          k,
          { label: v.rotulo, card: v.card, topbar: v.topbar, hover: v.hover },
        ]),
      ),
    ).toEqual(php.SHADOWS);
  });

  it('as listas da tela, com os rótulos exatos', () => {
    expect({ ...Aparencia.MODOS_MENU }).toEqual(php.SIDEBAR_MODES);
    expect({ ...Aparencia.MODOS_TEMA }).toEqual(php.THEME_MODES);
    expect({ ...Aparencia.FORMATOS_INICIO }).toEqual(php.HOME_LAYOUTS);
    expect({ ...Aparencia.COLUNAS_INICIO }).toEqual(php.HOME_COLUMNS);
    expect({ ...Aparencia.TONS_MURAL }).toEqual(php.HOME_TONES);
    expect({ ...Aparencia.LAYOUTS_ENTRADA }).toEqual(php.LOGIN_LAYOUTS);
    expect({ ...Aparencia.ESTADOS }).toEqual(php.STATES);
    expect({ ...Aparencia.ESTILOS_TOPO }).toEqual(php.TOPBAR_STYLES);
    expect(Object.keys(Aparencia.CLASSES_TOM)).toEqual(Object.keys(php.HOME_TONES));
  });

  it('a sobreposição por unidade, a pasta e os temas prontos', () => {
    expect([...Aparencia.CHAVES_POR_UNIDADE]).toEqual(php.POR_UNIDADE);
    expect(Aparencia.PASTA_IMAGENS).toBe(php.UPLOAD_DIR);
    expect(
      Object.fromEntries(
        Object.entries(Aparencia.TEMAS_PRONTOS).map(([k, v]) => [k, { label: v.rotulo, values: v.valores }]),
      ),
    ).toEqual(php.presets);
  });

  it('as fontes empacotadas são exatamente as que o PHP buscava no Google Fonts', () => {
    // Branding::WEB_FONTS (privada): inter, roboto, opensans, lato, nunito.
    expect(Object.keys(Aparencia.FONTES_EMPACOTADAS).sort()).toEqual(
      ['inter', 'lato', 'nunito', 'opensans', 'roboto'].sort(),
    );
    for (const chave of Object.keys(Aparencia.FONTES_EMPACOTADAS)) expect(php.FONTS[chave]).toBeDefined();
  });
});

describe('contratos', () => {
  it('os padrões cabem em ValoresMarca e a gravação recusa chave desconhecida ou imagem', () => {
    expect(Aparencia.ValoresMarca.parse(Aparencia.PADROES_MARCA)).toEqual(Aparencia.PADROES_MARCA);
    expect(Aparencia.GravarAparencia.safeParse({ primary: '#abc', name: 'Portal' }).success).toBe(true);
    expect(Aparencia.GravarAparencia.safeParse({ inexistente: '1' }).success).toBe(false);
    // Caminho de imagem nunca vem do formulário (AP40).
    expect(Aparencia.GravarAparencia.safeParse({ logo: 'uploads/branding/x.png' }).success).toBe(false);
    expect(Aparencia.GravarAparencia.safeParse({ primary: 12 }).success).toBe(false);
  });

  it('tetos de texto do app (XA14; CSS e mural com o teto do corpo, revisão 1 fid1-01)', () => {
    const css = 'a'.repeat(Aparencia.LIMITES.corpoGravacaoBytes);
    expect(Aparencia.GravarAparencia.safeParse({ custom_css: css }).success).toBe(true);
    expect(Aparencia.GravarAparencia.safeParse({ custom_css: `${css}a` }).success).toBe(false);
    expect(Aparencia.GravarAparencia.safeParse({ name: 'x'.repeat(2001) }).success).toBe(false);
    expect(Aparencia.NovoTema.safeParse({ nome: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('cor como o Tokens::isColor aceita', () => {
    for (const ok of ['#abc', '#ABCDEF', ' #0d5c8f '])
      expect(Aparencia.Cor.safeParse(ok).success, ok).toBe(true);
    for (const ruim of ['abc', '#abcd', '#12345g', '', 'red'])
      expect(Aparencia.Cor.safeParse(ruim).success, ruim).toBe(false);
    expect(Aparencia.CorOuVazio.safeParse('').success).toBe(true);
  });

  it('ids da rota', () => {
    expect(Aparencia.ParamIdTema.parse({ id: '7' })).toEqual({ id: 7 });
    expect(Aparencia.ParamIdTema.safeParse({ id: '0' }).success).toBe(false);
    expect(Aparencia.ParamIdUnidade.safeParse({ id: 'x' }).success).toBe(false);
  });

  it('o nome gravado das imagens', () => {
    expect(Aparencia.NOME_IMAGEM.test('logo_0123456789ab.png')).toBe(true);
    expect(Aparencia.NOME_IMAGEM.test('login_bg_aaaaaaaaaaaa.webp')).toBe(true);
    expect(Aparencia.NOME_IMAGEM.test('logo_0123456789ab.php')).toBe(false);
    expect(Aparencia.NOME_IMAGEM.test('../logo_0123456789ab.png')).toBe(false);
  });
});

describe('textos com número', () => {
  it('number_format(…, 1, ",", ".") e o %.1f dos avisos', () => {
    expect(Aparencia.umaCasaComVirgula(2)).toBe('2,0');
    expect(Aparencia.umaCasaComVirgula(17.25)).toBe('17,3');
    expect(Aparencia.umaCasaComVirgula(1234.5)).toBe('1.234,5');
    expect(Aparencia.MENSAGENS_APARENCIA.cssCortado(20480)).toBe(
      'o CSS tem 20,0 KB e o limite é 16 KB — só os primeiros 16 KB foram gravados.',
    );
    expect(
      Aparencia.MENSAGENS_APARENCIA.contrasteNoLimite(
        'A cor primária sobre o fundo da área de trabalho',
        3.456,
      ),
    ).toBe(
      'A cor primária sobre o fundo da área de trabalho está no limite da legibilidade (contraste 3.5:1).',
    );
  });
});
