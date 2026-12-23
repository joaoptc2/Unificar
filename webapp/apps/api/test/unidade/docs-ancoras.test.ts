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
 * Confere também que, nos documentos de porte (webapp/docs), cada id da
 * seção "Defeitos do PHP achados" é definido uma vez só (PDI21 chegou a ser
 * dois defeitos diferentes).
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
 * Os ids definidos na seção "Defeitos do PHP achados" de um documento (linha
 * de tabela "| PDI21 | ..." ou item "- **PDI21** — ...") que aparecem mais de
 * uma vez. Um id repetido faz uma citação ("PDI21") apontar para dois
 * defeitos — foi o que a revisão 2 da parte 2 achou (fid2-06).
 */
function idsRepetidosDosDefeitos(texto: string): string[] {
  const vistos = new Map<string, number>();
  let dentro = false;
  let cerca = false;
  for (const linha of texto.split('\n')) {
    if (/^\s*(```|~~~)/.test(linha)) cerca = !cerca;
    if (cerca) continue;
    if (/^## /.test(linha)) dentro = /defeitos do php/i.test(linha);
    if (!dentro) continue;
    const m = /^\|\s*([A-Z]{1,4}\d+)\s*\|/.exec(linha) ?? /^- \*\*([A-Z]{1,4}\d+)\*\* —/.exec(linha);
    if (m) vistos.set(m[1]!, (vistos.get(m[1]!) ?? 0) + 1);
  }
  return [...vistos].filter(([, n]) => n > 1).map(([id]) => id);
}

describe('ids dos defeitos do PHP (webapp/docs)', () => {
  it('o conferidor acha um id repetido entre a tabela e a lista da seção, e ignora as outras seções', () => {
    const texto = [
      '## 6. Defeitos do PHP achados',
      '| PDI21 | a | b |',
      '| PDI22 | a | b |',
      '- **PDI21** — outro defeito',
      '## 17. Revisão',
      '| PDI22 | citado de novo, fora da seção |',
    ].join('\n');
    expect(idsRepetidosDosDefeitos(texto)).toEqual(['PDI21']);
  });

  const comDefeitos = mds('webapp/docs').filter((f) =>
    /^## .*defeitos do php/im.test(readFileSync(join(RAIZ, f), 'utf8')),
  );

  it('os documentos de porte têm a seção', () => {
    expect(comDefeitos).toEqual(
      expect.arrayContaining(['webapp/docs/porte-documentos.md', 'webapp/docs/porte-documentos-parte2.md']),
    );
  });

  it.each(comDefeitos)('%s: cada id de defeito do PHP é definido uma vez só', (doc) => {
    expect(idsRepetidosDosDefeitos(readFileSync(join(RAIZ, doc), 'utf8'))).toEqual([]);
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
