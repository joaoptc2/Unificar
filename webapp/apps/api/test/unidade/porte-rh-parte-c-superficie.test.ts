/**
 * A §3.2 (API pública) e a §3.3 (API sem rastro) de docs/porte-rh-parte-c.md
 * contra as rotas que o módulo RH registra de verdade (conferência final da
 * parte c, §21). A §3.1 (a API autenticada) já é conferida por
 * `porte-rh-superficie.test.ts`; estas duas ficavam sem amarra, e uma rota
 * pública ou sem rastro nova sem linha no doc passaria despercebida — no
 * canal de denúncias, onde cada rota tem a sua revisão de anonimato (§7.7).
 *
 *  - cada linha das duas tabelas é uma rota registrada, e cada rota
 *    registrada tem a sua linha (método e caminho);
 *  - toda rota pública e sem rastro do RH declara `public: true` (sem porta
 *    de permissão: nenhuma sessão chega a elas);
 *  - as do canal são todas POST (protocolo, chave e bilhete só no corpo,
 *    nunca na URL: XR205, XR216).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { rh } from '../../src/modulos/rh/modulo';
import { construirApp } from '../../src/servidor';
import { configDeTeste } from '../apoio/ambiente';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ESPEC = join(RAIZ, 'webapp/docs/porte-rh-parte-c.md');

/** As linhas `MÉTODO /caminho` da tabela entre o título `### <de>` e o `### <ate>`. */
function tabela(de: string, ate: string): string[] {
  const texto = readFileSync(ESPEC, 'utf8');
  const inicio = texto.indexOf(`\n### ${de} `);
  const fim = texto.indexOf(`\n### ${ate} `, inicio);
  expect(inicio, `a §${de} da especificação sumiu`).toBeGreaterThan(0);
  expect(fim).toBeGreaterThan(inicio);
  const linhas: string[] = [];
  for (const l of texto.slice(inicio, fim).split('\n')) {
    const m = /^\| `(GET|POST|PUT|DELETE) (\/[^`?\s]+)[^`]*`/.exec(l);
    if (m) linhas.push(`${m[1]} ${m[2]}`);
  }
  return linhas;
}

interface Rota {
  id: string;
  publica: boolean;
}

/** As rotas públicas e sem rastro do módulo, com o caminho relativo ao prefixo do módulo. */
async function rotasDoModulo(): Promise<{ publicas: Rota[]; semRastro: Rota[] }> {
  const publicas: RouteOptions[] = [];
  const semRastro: RouteOptions[] = [];
  const colher = (destino: RouteOptions[], plugin: NonNullable<typeof rh.rotasPublicas>) =>
    (async (app, opcoes) => {
      app.addHook('onRoute', (r) => {
        destino.push(r);
      });
      await plugin(app, opcoes);
    }) as typeof plugin;
  const deps = criarDependencias(configDeTeste());
  const modulo = {
    ...rh,
    rotasPublicas: colher(publicas, rh.rotasPublicas!),
    rotasSemRastro: colher(semRastro, rh.rotasSemRastro!),
  };
  const app = await construirApp(deps, { modulos: [modulo], logger: false });
  try {
    await app.ready();
  } finally {
    await app.close();
    await encerrarDependencias(deps);
  }
  const lista = (rs: RouteOptions[], prefixo: RegExp): Rota[] =>
    rs
      .flatMap((r) => (Array.isArray(r.method) ? r.method : [r.method]).map((metodo) => ({ r, metodo })))
      .filter(({ metodo }) => ['GET', 'POST', 'PUT', 'DELETE'].includes(String(metodo)))
      .map(({ r, metodo }) => ({
        id: `${String(metodo)} ${r.url.replace(prefixo, '').replace(/\/$/, '')}`,
        publica: r.config?.public === true,
      }));
  return {
    publicas: lista(publicas, /^.*\/publico\/rh(?=\/)/),
    semRastro: lista(semRastro, /^.*\/sem-rastro\/rh(?=\/)/),
  };
}

describe('§3.2 e §3.3 da parte (c) × rotas públicas e sem rastro do RH', () => {
  it('§3.2: cada linha é uma rota pública registrada e cada rota pública tem a sua linha', async () => {
    const doc = tabela('3.2', '3.3');
    const { publicas } = await rotasDoModulo();
    expect(doc.length).toBeGreaterThan(0);
    expect(new Set(doc).size, 'linha repetida na §3.2').toBe(doc.length);
    expect([...doc].sort()).toEqual([...new Set(publicas.map((r) => r.id))].sort());
  });

  it('§3.3: cada linha é uma rota sem rastro registrada e cada rota sem rastro tem a sua linha', async () => {
    const doc = tabela('3.3', '3.4');
    const { semRastro } = await rotasDoModulo();
    expect(doc.length).toBeGreaterThan(0);
    expect(new Set(doc).size, 'linha repetida na §3.3').toBe(doc.length);
    expect([...doc].sort()).toEqual([...new Set(semRastro.map((r) => r.id))].sort());
  });

  it('todas declaram public: true; as do canal só aceitam POST', async () => {
    const { publicas, semRastro } = await rotasDoModulo();
    for (const r of [...publicas, ...semRastro]) expect(r.publica, `${r.id} sem public: true`).toBe(true);
    for (const r of semRastro) expect(r.id, 'rota do canal que não é POST').toMatch(/^POST \//);
  });
});
