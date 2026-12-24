/**
 * Diferenciais do que o shell mostra: o menu da Intranet (defineModule)
 * contra o closure 'menu' de modules/intranet/module.php, e a paleta de
 * cores da marca contra Core\Branding::palette — os dois executados no PHP.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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

describe('catálogo escrito à mão (AD119)', () => {
  const conferidor = resolve(aqui, '../../../../scripts/conferir-catalogo.mjs');

  it('o catalogo.ts e o paineis.ts dizem o mesmo que modules/*/module.php (pnpm conferir:catalogo)', () => {
    const saida = execFileSync(process.execPath, [conferidor], { encoding: 'utf8' });
    expect(saida).toContain('catálogo do TypeScript igual ao dos module.php');
  });

  it('o conferidor falha, apontando a diferença, quando um module.php diverge (recurso novo, aba escondida)', () => {
    const raizModulos = resolve(aqui, '../../../../../modules');
    const pasta = mkdtempSync(join(tmpdir(), 'conferir-catalogo-'));
    try {
      for (const slug of readdirSync(raizModulos)) {
        const origem = join(raizModulos, slug, 'module.php');
        if (!existsSync(origem)) continue;
        mkdirSync(join(pasta, slug));
        copyFileSync(origem, join(pasta, slug, 'module.php'));
      }
      const rodar = () =>
        spawnSync(process.execPath, [conferidor], {
          encoding: 'utf8',
          env: { ...process.env, MODULOS_PHP: pasta },
        });
      // Sem mudança, a cópia confere (o teste mede o que quer medir).
      expect(rodar().status).toBe(0);

      const intranet = join(pasta, 'intranet', 'module.php');
      const original = readFileSync(intranet, 'utf8');
      writeFileSync(
        intranet,
        original.replace(
          "'history' =>",
          "'historico_novo' => ['label' => 'X', 'actions' => ['view' => 'Ver']],\n        'history' =>",
        ),
      );
      const r1 = rodar();
      expect(r1.status).toBe(1);
      expect(r1.stderr).toContain('CATALOGO.intranet.permissoes.historico_novo: falta no TypeScript');
      writeFileSync(intranet, original);

      const docs = join(pasta, 'documentos', 'module.php');
      const docsOriginal = readFileSync(docs, 'utf8');
      expect(docsOriginal).toContain("'hidden' => true");
      writeFileSync(docs, docsOriginal.replace("'hidden' => true", "'hidden' => false"));
      const r2 = rodar();
      expect(r2.status).toBe(1);
      expect(r2.stderr).toContain('PAINEIS_DOS_MODULOS.documentos.abas');
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it("todo 'display_name' do PHP tem equivalente em NOME_POR_PESSOA", () => {
    const comNome = SLUGS.filter((s) => CATALOGO[s].nomePorPessoa);
    expect(comNome.filter((s) => !NOME_POR_PESSOA[s])).toEqual([]);
    expect(NOME_POR_PESSOA.meu!('  Maria  da Silva ')).toBe('Maria');
    expect(NOME_POR_PESSOA.meu!('   ')).toBe('Meu espaço');
  });
});
