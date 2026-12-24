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

/**
 * O estado dos requisitos no porte-administracao.md não pode se contradizer
 * entre as seções (fid1-04 e fid3-01 da correção das correções da etapa 3):
 * o §14.2 (a web) dizia só "feito" para AD65–AD92 enquanto o §16.7 (estado
 * final) dizia "feito, sem diferencial", e o §17.1 afirmava ter mudado os
 * dois; e o §14.2 ainda descrevia o "Aplicar agora" que a web2-02 tirou da
 * tela (XA24).
 */
const ADMINISTRACAO = 'webapp/docs/porte-administracao.md';

/** O texto de uma seção: do título "## 14." ou "### 14.2" até o próximo título do mesmo nível ou acima. */
function secao(texto: string, numero: string): string {
  const linhas = texto.split('\n');
  const nivel = numero.includes('.') ? 3 : 2;
  const titulo = new RegExp(
    `^${'#'.repeat(nivel)} ${numero.replace('.', '\\.')}${nivel === 2 ? '\\.' : ''}\\s`,
  );
  const inicio = linhas.findIndex((l) => titulo.test(l));
  if (inicio < 0) return '';
  const fim = linhas.findIndex((l, i) => i > inicio && new RegExp(`^#{1,${nivel}} `).test(l));
  return linhas.slice(inicio, fim < 0 ? undefined : fim).join('\n');
}

/** As linhas de uma tabela de requisitos ("| AD65–AD68 | …", "| AD1, AD2 | …", "| AD7 | …"): a faixa e a linha inteira. */
function linhasDeRequisitos(trecho: string): { de: number; ate: number; linha: string }[] {
  const r: { de: number; ate: number; linha: string }[] = [];
  for (const linha of trecho.split('\n')) {
    const m = /^\|\s*AD(\d+)(?:\s*(?:–|-|,)\s*AD(\d+))?\s*\|/.exec(linha);
    if (m) r.push({ de: Number(m[1]), ate: Number(m[2] ?? m[1]), linha });
  }
  return r;
}

/**
 * Os requisitos que o estado final (§16.7) dá como "sem diferencial" e que a
 * descrição da web (§14.2) dá como feitos sem dizer nada do diferencial.
 */
function estadosQueSeContradizem(texto: string): string[] {
  const final = linhasDeRequisitos(secao(texto, '16.7')).filter((l) =>
    /sem diferencial/.test(l.linha.split('|')[2] ?? ''),
  );
  const r: string[] = [];
  for (const w of linhasDeRequisitos(secao(texto, '14.2'))) {
    const coberto = final.some((f) => f.de <= w.de && w.ate <= f.ate);
    if (coberto && !/diferencial/.test(w.linha)) r.push(w.linha.split('|')[1]!.trim());
  }
  return r;
}

describe('estado dos requisitos no porte-administracao.md', () => {
  const texto = readFileSync(join(RAIZ, ADMINISTRACAO), 'utf8');

  it('o conferidor acha a linha do §14.2 que não diz o que o §16.7 diz', () => {
    const exemplo = [
      '### 14.2 Requisitos',
      '| Requisito | Na web | Observação |',
      '| AD1, AD2 | feito | link |',
      '| AD65–AD68 | feito | e-mail |',
      '| AD69–AD74 | feito, sem diferencial (pendente: §17.4) | teste |',
      '### 14.3 Outra',
      '### 16.7 Estado final dos requisitos',
      '| AD1–AD7 | feito | recuperação |',
      '| AD65–AD92 | feito, sem diferencial (pendente: §17.4) | e-mail |',
      '### 16.8 Outra',
    ].join('\n');
    expect(estadosQueSeContradizem(exemplo)).toEqual(['AD65–AD68']);
  });

  it('as seções existem e têm as tabelas de requisitos', () => {
    expect(linhasDeRequisitos(secao(texto, '14.2')).length).toBeGreaterThan(20);
    expect(linhasDeRequisitos(secao(texto, '16.7')).length).toBeGreaterThan(15);
  });

  it('o §14.2 (a web) não dá como só "feito" o que o §16.7 dá como "sem diferencial" (fid1-04)', () => {
    expect(estadosQueSeContradizem(texto)).toEqual([]);
  });

  it('o §14 (a web) não descreve o "Aplicar agora", que a tela do app não tem (fid3-01, web2-02, XA24)', () => {
    const web = secao(texto, '14');
    expect(web).toContain('### 14.2 Requisitos');
    expect(web).not.toContain('Aplicar agora');
  });
});
