/**
 * Diferenciais do que o shell mostra: o menu da Intranet (defineModule)
 * contra o closure 'menu' de modules/intranet/module.php, e a paleta de
 * cores da marca contra Core\Branding::palette — os dois executados no PHP.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOGO, SLUGS, chavesDoModulo, expandir, presetsDoModulo } from '@unificar/shared';
import { intranet } from '../../src/modulos/intranet/modulo';
import { NOME_POR_PESSOA } from '../../src/nucleo/modulos';
import { PADROES, paletaClara, type ValoresMarca } from '../../src/nucleo/marca';
import { consultarPhp } from '../apoio/php';

const aqui = dirname(fileURLToPath(import.meta.url));

describe('menu da Intranet × module.php', () => {
  const todas = chavesDoModulo('intranet');
  const conjuntos: Record<string, string[]> = {
    nenhuma: [],
    'só ver': ['documents.view'],
    'só criar': ['documents.create'],
    'só layouts': ['layouts.view'],
    tudo: todas,
    ...Object.fromEntries(
      Object.entries(presetsDoModulo('intranet')).map(([k, p]) => [
        `preset ${k}`,
        expandir('intranet', p.chaves),
      ]),
    ),
  };

  it('tem as mesmas seções, itens, rótulos, ícones e chaves para cada conjunto de permissões', () => {
    const nomes = Object.keys(conjuntos);
    const php = consultarPhp<unknown[]>(
      nomes.map((n) => ({ tipo: 'menu', module: 'intranet', granted: conjuntos[n] })),
    );
    for (const [i, n] of nomes.entries()) {
      const concedidas = new Set(conjuntos[n]);
      const ts = intranet
        .menu((k) => concedidas.has(k))
        .map((s) => ({
          titulo: s.titulo,
          itens: s.itens.map((it) => ({ rotulo: it.rotulo, icone: it.icone, chave: it.chave })),
        }));
      expect(ts, n).toEqual(php[i]);
    }
  });
});

describe('paleta da marca × Core\\Branding::palette (tema claro)', () => {
  const casos: Record<string, Partial<ValoresMarca>> = {
    padrao: {},
    saude: { primary: '#1b7f5a', accent: '#0d6efd', body_bg: '#f3f8f5' },
    teal: { primary: '#0f766e', accent: '#f59e0b', topbar_style: 'solid', sidebar_text: '#475569' },
    grafite: {
      primary: '#2563eb',
      accent: '#22d3ee',
      topbar_style: 'dark',
      sidebar_bg: '#1f2937',
      sidebar_text: '#cbd5e1',
      body_bg: '#111827',
    },
    contraste: { primary: '#00407a', accent: '#b30021', topbar_style: 'solid', body_bg: '#ffffff' },
    claro: { topbar_style: 'light' },
    topoAmbar: { topbar_bg: '#ffc107' },
    limites: {
      radius: '30',
      sidebar_width: '100',
      topbar_height: '200',
      font: 'georgia',
      density: 'compact',
      shadow: 'destacada',
      font_size: 'abc',
      login_card_width: '9999',
    },
    curta: { primary: '#ABC' },
    invalida: { primary: 'vermelho', accent: '#12345' },
    estados: { warning: '#ffeb3b', danger: '#ff0000', info: '#00ffff', success: '#00ff00' },
  };

  it('gera as mesmas variáveis CSS', () => {
    const nomes = Object.keys(casos);
    const php = consultarPhp<Record<string, string>>(
      nomes.map((n) => ({ tipo: 'paleta', valores: casos[n] })),
    );
    for (const [i, n] of nomes.entries()) {
      expect(paletaClara({ ...PADROES, ...casos[n] }), n).toEqual(php[i]);
    }
  });
});

describe('catálogo gerado', () => {
  it('está em dia com modules/*/module.php', () => {
    const script = resolve(aqui, '../../../../scripts/gerar-permkeys.mjs');
    const saida = execFileSync(process.execPath, [script, '--verificar'], { encoding: 'utf8' });
    expect(saida).toContain('em dia');
  });

  it("todo 'display_name' do PHP tem equivalente em NOME_POR_PESSOA", () => {
    const comNome = SLUGS.filter((s) => CATALOGO[s].nomePorPessoa);
    expect(comNome.filter((s) => !NOME_POR_PESSOA[s])).toEqual([]);
    expect(NOME_POR_PESSOA.meu!('  Maria  da Silva ')).toBe('Maria');
    expect(NOME_POR_PESSOA.meu!('   ')).toBe('Meu espaço');
  });
});
