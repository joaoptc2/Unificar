/**
 * Os documentos se apontam por link e por âncora ("correcoes-login-producao.md#5-...").
 * Renomear um título quebra o link em silêncio: o leitor cai no topo do
 * arquivo, e foi o que aconteceu com o §5 do login quando ganhou "e reenvio
 * da senha padrão" no título. Renomear ou mover um arquivo quebra o link
 * inteiro. Este teste confere, em TODOS os documentos do repositório que a TI,
 * o dono e os testadores leem (docs/*.md, docs/roteiro-de-testes/*.md,
 * webapp/docs/*.md e os README), que cada link relativo chega a um arquivo
 * que existe e, quando tem âncora, a um título (slug do GitHub) ou a um
 * <a id="..."> que existe no arquivo de destino.
 *
 * Também amarra o estado das decisões no índice (correcoes-legado.md): o
 * resíduo do L10 foi decidido pelo dono (reenvio da senha padrão) e não pode
 * voltar a aparecer como pendente.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const DOCS = join(RAIZ, 'docs');

/** Os .md de uma pasta (sem descer), com o caminho a partir da raiz do repositório. */
function mds(pasta: string): string[] {
  return readdirSync(join(RAIZ, pasta))
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(pasta, f));
}

/** Todos os documentos conferidos (caminhos relativos à raiz do repositório). */
const documentos = [
  ...mds('docs'),
  ...mds('docs/roteiro-de-testes'),
  ...mds('webapp/docs'),
  'README.md',
  'webapp/README.md',
  'deploy/vps/README.md',
].filter((f) => existsSync(join(RAIZ, f)));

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

/** Links relativos de um documento ([texto](destino)), fora dos blocos de código; endereços com esquema (https:, mailto:...) ficam de fora. */
function linksRelativos(texto: string): string[] {
  const semCodigo = texto.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1/gm, '');
  return [...semCodigo.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1]!)
    .filter((l) => !/^[a-z][a-z0-9+.-]*:/i.test(l));
}

/** Os links quebrados de um texto que está em `origem`: arquivo que não existe ou âncora que não existe no destino. */
function quebradosNoTexto(texto: string, origem: string): string[] {
  const r: string[] = [];
  for (const link of linksRelativos(texto)) {
    const [caminho = '', ancoraCrua] = link.split('#', 2);
    const destino = caminho ? resolve(dirname(origem), decodeURIComponent(caminho)) : origem;
    if (!destino.startsWith(RAIZ + '/') || !existsSync(destino)) {
      r.push(`${link} (arquivo não existe)`);
      continue;
    }
    if (ancoraCrua !== undefined && ancoraCrua !== '' && destino.endsWith('.md')) {
      const ancora = decodeURIComponent(ancoraCrua);
      if (!ancoras(destino).has(ancora)) r.push(`${link} (âncora não existe)`);
    }
  }
  return r;
}

const quebrados = (doc: string): string[] =>
  quebradosNoTexto(readFileSync(join(RAIZ, doc), 'utf8'), join(RAIZ, doc));

describe('links e âncoras de todos os documentos', () => {
  it('existem documentos para conferir, de todas as pastas', () => {
    for (const f of [
      'docs/correcoes-legado.md',
      'docs/correcoes-login-producao.md',
      'docs/notas-da-versao.md',
      'docs/ambiente-de-testes.md',
      'docs/roteiro-de-testes/README.md',
      'docs/roteiro-de-testes/rh.md',
      'webapp/docs/piloto-intranet.md',
      'deploy/vps/README.md',
    ]) {
      expect(documentos).toContain(f);
    }
  });

  it('o conferidor acha um arquivo que não existe e uma âncora que não existe (e ignora endereço externo e código)', () => {
    const texto =
      '[a](nao-existe.md) [b](correcoes-legado.md#titulo-que-nao-existe) [ok](correcoes-legado.md#1-resumo) ' +
      '[c](https://exemplo.invalid/x.md)\n```\n[d](dentro-de-codigo.md)\n```';
    expect(quebradosNoTexto(texto, join(DOCS, 'exemplo.md'))).toEqual([
      'nao-existe.md (arquivo não existe)',
      'correcoes-legado.md#titulo-que-nao-existe (âncora não existe)',
    ]);
  });

  it.each(documentos)(
    '%s: cada link relativo chega a um arquivo que existe e a uma âncora que existe',
    (doc) => {
      expect(quebrados(doc)).toEqual([]);
    },
  );
});

/**
 * Caminhos de teste citados entre crases ("`integracao/x.test.ts`",
 * "`e2e/y.spec.ts`"): o arquivo tem de existir (fid2-05 da revisão da etapa
 * 3: a coluna "Teste que prova" do porte-administracao.md citava 17 arquivos
 * que nunca existiram, e os links não pegavam). unidade/, integracao/ e
 * diferencial/ ficam em webapp/apps/api/test/; e2e/, em webapp/apps/web/.
 */
const CAMINHO_DE_TESTE = /(?<![\w./-])(unidade|integracao|diferencial|e2e)\/[a-z0-9-]+\.(?:test|spec)\.ts/g;

function testesQueFaltam(texto: string): string[] {
  const r = new Set<string>();
  for (const trecho of texto.matchAll(/`([^`\n]*)`/g)) {
    for (const m of trecho[1]!.matchAll(CAMINHO_DE_TESTE)) {
      const base = m[1] === 'e2e' ? 'webapp/apps/web' : 'webapp/apps/api/test';
      if (!existsSync(join(RAIZ, base, m[0]))) r.add(m[0]);
    }
  }
  return [...r];
}

describe('caminhos de teste citados nos documentos', () => {
  it('o conferidor acha um teste que não existe (e aceita os que existem)', () => {
    expect(
      testesQueFaltam(
        '`integracao/nao-existe.test.ts`; `diferencial/admin-gestos.test.ts`; `e2e/administracao-conta.spec.ts`; `e2e/nada.spec.ts`',
      ),
    ).toEqual(['integracao/nao-existe.test.ts', 'e2e/nada.spec.ts']);
  });

  it.each(documentos)('%s: cada teste citado entre crases existe', (doc) => {
    expect(testesQueFaltam(readFileSync(join(RAIZ, doc), 'utf8'))).toEqual([]);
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
