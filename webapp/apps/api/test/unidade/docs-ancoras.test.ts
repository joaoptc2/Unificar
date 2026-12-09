/**
 * Os documentos de produção (docs/correcoes-*.md) se apontam por âncora
 * ("correcoes-login-producao.md#5-..."). Renomear um título quebra o link em
 * silêncio: o leitor cai no topo do arquivo, e foi o que aconteceu com o §5
 * do login quando ganhou "e reenvio da senha padrão" no título. Este teste
 * confere que cada link com âncora desses documentos chega a um título (slug
 * do GitHub) ou a um <a id="..."> que existe no arquivo de destino.
 *
 * Também amarra o estado das decisões no índice (correcoes-legado.md): o
 * resíduo do L10 foi decidido pelo dono (reenvio da senha padrão) e não pode
 * voltar a aparecer como pendente.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../docs');

/** Slug de título do GitHub: minúsculas, sem pontuação (letras acentuadas ficam), espaço vira hífen. */
function slug(titulo: string): string {
  return titulo
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Âncoras de um arquivo: títulos (com -1, -2... nos repetidos) e <a id/name="...">. */
function ancoras(arquivo: string): Set<string> {
  const r = new Set<string>();
  const vistos = new Map<string, number>();
  let cerca = false;
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    if (/^\s*(```|~~~)/.test(linha)) cerca = !cerca;
    if (cerca) continue;
    for (const a of linha.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) r.add(a[1]!);
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(linha);
    if (!m) continue;
    const base = slug(m[1]!.replace(/`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    const n = vistos.get(base) ?? 0;
    vistos.set(base, n + 1);
    r.add(n ? `${base}-${n}` : base);
  }
  return r;
}

const producao = readdirSync(DOCS).filter((f) => /^correcoes-.*\.md$/.test(f));

describe('links com âncora nos documentos de produção (docs/correcoes-*.md)', () => {
  it('existem documentos para conferir', () => {
    expect(producao).toContain('correcoes-legado.md');
    expect(producao).toContain('correcoes-login-producao.md');
  });

  it.each(producao)('%s: cada "arquivo.md#ancora" chega a um título que existe', (doc) => {
    const quebrados: string[] = [];
    const texto = readFileSync(join(DOCS, doc), 'utf8');
    for (const m of texto.matchAll(/\]\(([^)\s#]*?\.md)?#([^)\s]+)\)/g)) {
      const destino = m[1] ? resolve(DOCS, m[1]) : join(DOCS, doc);
      if (!destino.startsWith(DOCS) || !existsSync(destino)) continue; // fora de docs/: outro teste
      const ancora = decodeURIComponent(m[2]!);
      if (!ancoras(destino).has(ancora)) quebrados.push(`${m[1] ?? doc}#${ancora}`);
    }
    expect(quebrados).toEqual([]);
  });
});

describe('decisões registradas em docs/correcoes-legado.md', () => {
  const legado = readFileSync(join(DOCS, 'correcoes-legado.md'), 'utf8');

  it('o resíduo do L10 está decidido (reenvio da senha padrão), não pendente', () => {
    expect(legado).not.toMatch(/L10, decisão pendente/);
    const pendentes = /^- \*\*Pendentes de decisão:\*\*([\s\S]*?)(?=^- \*\*)/m.exec(legado)?.[1] ?? '';
    expect(pendentes).not.toBe('');
    // a lista é a primeira frase do item; depois dela pode vir a nota "O resíduo do L10 foi decidido"
    const lista = pendentes.replace(/\s+/g, ' ').split('.')[0]!;
    expect(lista).toContain('V7');
    expect(lista).not.toContain('L10');
    expect(legado).toMatch(/L10, decidido pelo dono \(09\/12\/2026\)/);
  });
});
