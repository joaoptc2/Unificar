/**
 * A §7.2 do porte do RH (docs/porte-rh.md) diz quais fluxos têm diferencial
 * contra o PHP — o mesmo gesto nos dois lados, com as linhas gravadas
 * comparadas em `test/diferencial/rh-fluxos.test.ts` — e quais não têm. A
 * revisão 1 (fid1-02) achou a doc dando por cobertos fluxos sem caso; a
 * redação corrigida ainda errava nos dois sentidos (o cargo dado como coberto
 * sem caso nenhum, o salário dado como sem diferencial com caso desde a etapa
 * Integrar). Correção das correções (§17.11): as duas tabelas da §7.2 ficam
 * amarradas ao arquivo aqui.
 *
 *  - cada caso da tabela "com diferencial" é um `it` de rh-fluxos (nada dado
 *    por coberto sem caso);
 *  - cada `it` de rh-fluxos está na tabela (a lista sai do arquivo);
 *  - nenhum fluxo da tabela "sem diferencial" aparece no título de um caso
 *    (`describe` + `it`) de rh-fluxos.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ESPEC = join(RAIZ, 'webapp/docs/porte-rh.md');
const FLUXOS = join(RAIZ, 'webapp/apps/api/test/diferencial/rh-fluxos.test.ts');

/** Minúsculas e sem acento, para comparar nomes de fluxo com títulos de caso. */
const normal = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** O texto da §7.2 (do título até a §7.3). */
function secao72(): string {
  const texto = readFileSync(ESPEC, 'utf8');
  const inicio = texto.indexOf('\n### 7.2 ');
  const fim = texto.indexOf('\n### 7.3 ', inicio);
  expect(inicio, 'a §7.2 da especificação sumiu').toBeGreaterThan(0);
  expect(fim, 'a §7.3 da especificação sumiu').toBeGreaterThan(inicio);
  return texto.slice(inicio, fim);
}

/** As linhas (células) da tabela cujo cabeçalho começa com `cabecalho`. */
function tabela(secao: string, cabecalho: string): string[][] {
  const linhas = secao.split('\n');
  const i = linhas.findIndex((l) => l.startsWith(`| ${cabecalho}`));
  if (i < 0) return [];
  const r: string[][] = [];
  // i + 1 é a linha "| --- | --- |"; as de dados vêm depois, até a primeira que não é tabela.
  for (const l of linhas.slice(i + 2)) {
    if (!l.startsWith('|')) break;
    r.push(
      l
        .slice(1, l.trimEnd().length - 1)
        .split('|')
        .map((c) => c.trim()),
    );
  }
  return r;
}

/** Os casos de rh-fluxos: o título do `it` e o do `describe` em que está. */
function casosDeFluxos(): { describe: string; it: string }[] {
  const fonte = readFileSync(FLUXOS, 'utf8');
  const chamada = /^\s*(describe|it)\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/gm;
  const r: { describe: string; it: string }[] = [];
  let atual = '';
  for (const m of fonte.matchAll(chamada)) {
    const titulo = (m[2] ?? m[3] ?? m[4] ?? '').replace(/\\(.)/g, '$1');
    if (m[1] === 'describe') atual = titulo;
    else r.push({ describe: atual, it: titulo });
  }
  return r;
}

/** Os nomes de fluxo de uma célula "edição e exclusão; foto (x, y)" → ["edição", "exclusão", "foto"]. */
function termos(celula: string): string[] {
  return celula
    .replace(/\([^)]*\)/g, ' ')
    .split(/;|,|\s+e\s+/)
    .map(normal)
    .filter((t) => t.length > 0);
}

describe('porte-rh.md §7.2: os fluxos com e sem diferencial batem com rh-fluxos', () => {
  const secao = secao72();
  const com = tabela(secao, 'Fluxo com diferencial contra o PHP');
  const sem = tabela(secao, 'Fluxo sem diferencial contra o PHP');
  const casos = casosDeFluxos();
  const titulos = new Set(casos.map((c) => c.it));

  it('a §7.2 tem as duas tabelas e rh-fluxos tem casos', () => {
    expect(com.length).toBeGreaterThan(0);
    expect(sem.length).toBeGreaterThan(0);
    expect(casos.length).toBeGreaterThan(0);
    // Os títulos dos casos não se repetem (a tabela os cita pelo título).
    expect(titulos.size).toBe(casos.length);
  });

  it('cada caso da tabela "com diferencial" é um it de rh-fluxos', () => {
    const naTabela = com.map(([fluxo, caso]) => ({ fluxo, caso: /^`(.+)`$/.exec(caso ?? '')?.[1] ?? caso }));
    expect(naTabela.filter((l) => !titulos.has(l.caso ?? ''))).toEqual([]);
  });

  it('cada it de rh-fluxos está na tabela "com diferencial"', () => {
    const naTabela = new Set(com.map(([, caso]) => /^`(.+)`$/.exec(caso ?? '')?.[1]));
    expect(casos.filter((c) => !naTabela.has(c.it))).toEqual([]);
  });

  it('nenhum fluxo da tabela "sem diferencial" tem caso em rh-fluxos', () => {
    const completos = casos.map((c) => normal(`${c.describe} ${c.it}`));
    const achados = sem
      .flatMap(([fluxo]) => termos(fluxo ?? ''))
      .flatMap((t) => completos.filter((c) => c.includes(t)).map((c) => `${t} → ${c}`));
    expect(achados).toEqual([]);
  });
});
