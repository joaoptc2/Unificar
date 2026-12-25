/**
 * A §3.1 do porte do RH (docs/porte-rh.md) é o mapa rota → permissão da API
 * do módulo (RH1: "o porte repete os gates ação por ação"). Na conferência
 * final da etapa 6a ela estava atrás do código: juntava várias rotas numa
 * linha, não tinha as quatro de leitura que as telas acrescentaram
 * (`/config/departamentos/:id`, `/config/cargos/:id`, `/funcionarios/:id/resumo`,
 * `/funcionarios/:id/registros/:aba`) e dava só a porta da ação onde o código
 * exige também a da rota. Este teste amarra a tabela às rotas que o módulo
 * registra de verdade:
 *
 *  - cada linha da tabela é uma rota registrada, e cada rota registrada tem a
 *    sua linha (método e caminho);
 *  - toda chave do `config.perm` da rota aparece na coluna "Porta", com o
 *    jeito de combinar certo: `a` + `b` para `{ todas }`, `a` ou `b` para a
 *    lista (uma basta);
 *  - toda chave citada na coluna existe no catálogo do RH.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { rh } from '../../src/modulos/rh/modulo';
import { construirApp } from '../../src/servidor';
import { chavesDaPerm, type PermRota } from '../../src/tipos';
import { configDeTeste } from '../apoio/ambiente';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ESPEC = join(RAIZ, 'webapp/docs/porte-rh.md');

interface Linha {
  metodo: string;
  caminho: string;
  porta: string;
}

/**
 * As linhas da tabela da §3.1 do porte do RH e da §3.1 da parte (c)
 * (docs/porte-rh-parte-c.md); a rota que as duas citam (o download por tipo)
 * fica numa linha só, com as portas das duas.
 */
function tabela31(): Linha[] {
  const juntas = new Map<string, Linha>();
  for (const l of [...tabela31De(ESPEC), ...tabela31De(join(RAIZ, 'webapp/docs/porte-rh-parte-c.md'))]) {
    const id = `${l.metodo} ${l.caminho}`;
    const ja = juntas.get(id);
    juntas.set(id, ja ? { ...ja, porta: `${ja.porta} ${l.porta}` } : l);
  }
  return [...juntas.values()];
}

function tabela31De(arquivo: string): Linha[] {
  const texto = readFileSync(arquivo, 'utf8');
  const inicio = texto.indexOf('\n### 3.1 ');
  const fim = texto.indexOf('\n### 3.2 ', inicio);
  expect(inicio, 'a §3.1 da especificação sumiu').toBeGreaterThan(0);
  expect(fim, 'a §3.2 da especificação sumiu').toBeGreaterThan(inicio);
  const linhas: Linha[] = [];
  for (const l of texto.slice(inicio, fim).split('\n')) {
    const m = /^\| `(GET|POST|PUT|DELETE) (\/[^`?\s]+)[^`]*`[^|]*\|([^|]+)\|/.exec(l);
    if (m) linhas.push({ metodo: m[1]!, caminho: m[2]!, porta: m[3]!.trim() });
  }
  return linhas;
}

/** As rotas que o módulo registra, com o caminho relativo a {BASE_PATH}/api/rh. */
async function rotasDoModulo(): Promise<{ metodo: string; caminho: string; perm: PermRota | undefined }[]> {
  const rotas: RouteOptions[] = [];
  const deps = criarDependencias(configDeTeste());
  const modulo = {
    ...rh,
    rotas: (async (app, opcoes) => {
      app.addHook('onRoute', (r) => {
        rotas.push(r);
      });
      await rh.rotas!(app, opcoes);
    }) as typeof rh.rotas,
  };
  const app = await construirApp(deps, { modulos: [modulo], logger: false });
  try {
    await app.ready();
  } finally {
    await app.close();
    await encerrarDependencias(deps);
  }
  return rotas
    .flatMap((r) => (Array.isArray(r.method) ? r.method : [r.method]).map((metodo) => ({ r, metodo })))
    .filter(({ metodo }) => ['GET', 'POST', 'PUT', 'DELETE'].includes(String(metodo)))
    .map(({ r, metodo }) => ({
      metodo: String(metodo),
      caminho: r.url.replace(/^.*\/api\/rh(?=\/)/, '').replace(/\/$/, ''),
      perm: r.config?.perm,
    }));
}

/** As chaves `modulo.recurso.acao` citadas numa célula (sem o prefixo do módulo). */
const chavesDaCelula = (celula: string) =>
  [...celula.matchAll(/`([a-z_]+\.[a-z_]+)`/g)].map((m) => m[1]!).filter((c) => !c.endsWith('.*'));

describe('§3.1 do porte do RH × rotas registradas pelo módulo', () => {
  it('cada linha é uma rota registrada e cada rota tem a sua linha', async () => {
    const doc = tabela31().map((l) => `${l.metodo} ${l.caminho}`);
    const codigo = (await rotasDoModulo()).map((r) => `${r.metodo} ${r.caminho}`);
    expect(new Set(doc).size, 'linha repetida na §3.1').toBe(doc.length);
    expect([...doc].sort()).toEqual([...new Set(codigo)].sort());
  });

  it('a coluna "Porta" tem toda chave do config.perm, combinada do jeito do código', async () => {
    const doc = new Map(tabela31().map((l) => [`${l.metodo} ${l.caminho}`, l.porta]));
    for (const r of await rotasDoModulo()) {
      const id = `${r.metodo} ${r.caminho}`;
      const porta = doc.get(id);
      expect(porta, `${id} sem linha`).toBeDefined();
      const p = chavesDaPerm(r.perm);
      expect(p, `${id}: rota do RH sem chave no config.perm`).not.toBeNull();
      const citadas = chavesDaCelula(porta!);
      for (const chave of p!.chaves)
        expect(citadas, `${id}: falta ${chave}`).toContain(chave.replace(/^rh:/, ''));
      if (p!.chaves.length > 1) {
        // Antes do primeiro parêntese fica a porta; o resto é o que a ação confere.
        const daRota = porta!.split('(')[0]!;
        expect(daRota, `${id}: ${p!.modo}`).toContain(p!.modo === 'todas' ? ' + ' : ' ou ');
      }
    }
  });

  it('toda chave citada existe no catálogo do RH', () => {
    const catalogo = RH.PERMISSOES_RH as Record<string, { acoes: Record<string, string> }>;
    const citadas = new Set(tabela31().flatMap((l) => chavesDaCelula(l.porta)));
    expect(citadas.size).toBeGreaterThan(20);
    for (const c of citadas) {
      const [recurso, acao] = c.split('.') as [string, string];
      expect(Object.hasOwn(catalogo, recurso) && Object.hasOwn(catalogo[recurso]!.acoes, acao), c).toBe(true);
    }
  });
});

/**
 * §8 (colunas lidas e gravadas) × deploy/vps/mariadb/webapp-privilegios.txt:
 * a lista que a etapa 11 vai levantar sai daqui, e a §8 da especificação
 * tinha ficado na versão do começo da etapa (conferência final).
 */
const PRIVILEGIOS = join(RAIZ, 'deploy/vps/mariadb/webapp-privilegios.txt');

type Ops = { ops: Set<string>; update: string[] | null };

/** As linhas `rh_*` do arquivo de privilégios: operações e colunas do UPDATE. */
function privilegiosRh(): Map<string, Ops> {
  const r = new Map<string, Ops>();
  for (const l of readFileSync(PRIVILEGIOS, 'utf8').split('\n')) {
    const m = /^(rh_\w+)\s+(\S+)\s+\S+\s*$/.exec(l);
    if (!m) continue;
    const ops = new Set([...m[2]!.matchAll(/\b(SELECT|INSERT|UPDATE|DELETE)\b/g)].map((x) => x[1]!));
    const up = /\bUPDATE\(([^)]*)\)/.exec(m[2]!);
    r.set(m[1]!, { ops, update: up ? up[1]!.split(',').map((c) => c.trim()) : null });
  }
  return r;
}

/**
 * As linhas da tabela da §8 do porte do RH unidas às da §8 da parte (c) —
 * sem o canal de denúncias, que entra no arquivo na etapa Deploy da parte
 * (c), depois da revisão própria (§7.7).
 */
function tabela8(): Map<string, Ops> {
  const r = tabela8De(ESPEC);
  for (const [t, c] of tabela8De(join(RAIZ, 'webapp/docs/porte-rh-parte-c.md'))) {
    if (t.startsWith('rh_complaint')) continue;
    const a = r.get(t);
    // As tabelas que a limpeza da parte (a) já tocava e que a parte (c) estende: a união.
    r.set(t, a ? { ops: new Set([...a.ops, ...c.ops]), update: c.update ?? a.update } : c);
  }
  return r;
}

/** "Lê" vira SELECT; "Grava", as operações e o UPDATE(`a`, `b`). */
function tabela8De(arquivo: string): Map<string, Ops> {
  const texto = readFileSync(arquivo, 'utf8');
  const inicio = texto.indexOf('\n## 8. ');
  const fim = texto.indexOf('\n## 9. ', inicio);
  expect(inicio, 'a §8 da especificação sumiu').toBeGreaterThan(0);
  const r = new Map<string, Ops>();
  for (const l of texto.slice(inicio, fim).split('\n')) {
    const m = /^\| `(rh_\w+)`\s*\|([^|]+)\|([^|]+)\|/.exec(l);
    if (!m) continue;
    const le = m[2]!.trim();
    const grava = m[3]!;
    const ops = new Set([...grava.matchAll(/\b(INSERT|UPDATE|DELETE)\b/g)].map((x) => x[1]!));
    if (le !== '—' && le !== '') ops.add('SELECT');
    const up = /\bUPDATE\((`[^)]*`)\)/.exec(grava);
    r.set(m[1]!, {
      ops,
      update: up ? [...up[1]!.matchAll(/`([a-z_]+)`/g)].map((x) => x[1]!) : null,
    });
  }
  return r;
}

describe('§8 do porte do RH × webapp-privilegios.txt', () => {
  it('as mesmas tabelas rh_* e, em cada uma, as mesmas operações', () => {
    const arquivo = privilegiosRh();
    const doc = tabela8();
    expect(arquivo.size).toBeGreaterThan(17);
    expect([...doc.keys()].sort()).toEqual([...arquivo.keys()].sort());
    for (const [tabela, { ops }] of arquivo) {
      expect([...doc.get(tabela)!.ops].sort(), tabela).toEqual([...ops].sort());
    }
  });

  it('onde a §8 lista as colunas do UPDATE, são as do arquivo', () => {
    const arquivo = privilegiosRh();
    let conferidas = 0;
    for (const [tabela, { update }] of tabela8()) {
      if (!update) continue;
      conferidas++;
      expect([...update].sort(), tabela).toEqual([...(arquivo.get(tabela)!.update ?? [])].sort());
    }
    expect(conferidas).toBeGreaterThan(10);
  });
});
