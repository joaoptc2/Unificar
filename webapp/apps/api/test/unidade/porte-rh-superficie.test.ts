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
import { TABELAS_FORA_DO_NODE } from '../../src/admin/checkup';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { rh } from '../../src/modulos/rh/modulo';
import { construirApp } from '../../src/servidor';
import { QUALQUER_USUARIO, chavesDaPerm, type PermRota } from '../../src/tipos';
import { configDeTeste } from '../apoio/ambiente';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ESPEC = join(RAIZ, 'webapp/docs/porte-rh.md');
const ESPEC_PARTE_C = join(RAIZ, 'webapp/docs/porte-rh-parte-c.md');
const ESPEC_PARTE_D = join(RAIZ, 'webapp/docs/porte-rh-parte-d.md');

interface Linha {
  metodo: string;
  caminho: string;
  porta: string;
  /** Linha que atualiza uma rota já listada acima (parte b: "a mesma rota de cima"). */
  atualiza: boolean;
}

/**
 * As linhas da tabela da §3.1 do porte do RH, da §3.1 da parte (c)
 * (docs/porte-rh-parte-c.md) e, a partir da parte (d), as da §3.1 do
 * documento dela (porte-rh-parte-d.md, DR301): as rotas dessas partes moram
 * lá. A rota que duas tabelas citam (o download por tipo) fica numa linha
 * só, com as portas das duas.
 */
function tabela31(): Linha[] {
  const juntas = new Map<string, Linha>();
  for (const l of [...linhasDa31(ESPEC), ...linhasDa31(ESPEC_PARTE_C), ...linhasDa31(ESPEC_PARTE_D)]) {
    const id = `${l.metodo} ${l.caminho}`;
    const ja = juntas.get(id);
    juntas.set(id, ja ? { ...ja, porta: `${ja.porta} ${l.porta}` } : l);
  }
  return [...juntas.values()];
}

function linhasDa31(arquivo: string): Linha[] {
  const texto = readFileSync(arquivo, 'utf8');
  const inicio = texto.indexOf('\n### 3.1 ');
  const fim = texto.indexOf('\n### 3.2 ', inicio);
  expect(inicio, 'a §3.1 da especificação sumiu').toBeGreaterThan(0);
  expect(fim, 'a §3.2 da especificação sumiu').toBeGreaterThan(inicio);
  const linhas: Linha[] = [];
  for (const l of texto.slice(inicio, fim).split('\n')) {
    const m = /^\| `(GET|POST|PUT|DELETE) (\/[^`?\s]+)[^`]*`([^|]*)\|([^|]+)\|/.exec(l);
    if (m)
      linhas.push({
        metodo: m[1]!,
        caminho: m[2]!,
        porta: m[4]!.trim(),
        atualiza: m[3]!.includes('a mesma rota de cima'),
      });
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
    // A linha que atualiza uma rota de cima (a última vale) não conta como repetida.
    const doc = tabela31()
      .filter((l) => !l.atualiza)
      .map((l) => `${l.metodo} ${l.caminho}`);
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
      if (r.perm === QUALQUER_USUARIO) {
        // Só a rota de arquivos (R/index.php: 'files' sem porta; o tipo decide,
        // e o `vaccine` aceita o próprio funcionário, RHB5): a célula diz isso.
        expect(id, 'só a rota de arquivos é de qualquer usuário').toBe('GET /arquivos/:tipo/:id');
        expect(porta, id).toContain('qualquer usuário autenticado');
        continue;
      }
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
 *
 * As tabelas novas da parte (b) entram no arquivo com "-" (nenhum
 * privilégio) até a API delas e ficam em `TABELAS_FORA_DO_NODE` do checkup
 * (§27.2): a parte (a) não as lê nem grava, então não estão na §8; o que a
 * parte (b) vai ler e gravar nelas está na §26.
 */
const PRIVILEGIOS = join(RAIZ, 'deploy/vps/mariadb/webapp-privilegios.txt');

type Ops = { ops: Set<string>; update: string[] | null };

/** As linhas `rh_*` do arquivo de privilégios: operações e colunas do UPDATE. */
function privilegiosRh(): Map<string, Ops> {
  const r = new Map<string, Ops>();
  for (const l of readFileSync(PRIVILEGIOS, 'utf8').split('\n')) {
    const m = /^(rh_\w+)\s+(\S+)\s+\S+\s*$/.exec(l);
    if (!m || TABELAS_FORA_DO_NODE.includes(m[1]!)) continue;
    const ops = new Set([...m[2]!.matchAll(/\b(SELECT|INSERT|UPDATE|DELETE)\b/g)].map((x) => x[1]!));
    const up = /\bUPDATE\(([^)]*)\)/.exec(m[2]!);
    const update = up ? up[1]!.split(',').map((c) => c.trim()) : null;
    // A linha "migracao-do-d" da tabela (etapa 11, virada.md V6) soma à principal.
    const a = r.get(m[1]!);
    r.set(m[1]!, a ? { ops: new Set([...a.ops, ...ops]), update: a.update ?? update } : { ops, update });
  }
  return r;
}

/** As tabelas que a parte (d) declarou no Drizzle (DR301): a linha da §8 dela é a que vale. */
const TABELAS_DA_PARTE_D = ['rh_requests', 'rh_rewards', 'rh_reward_redemptions'];

/**
 * As linhas da tabela da §8 do porte do RH unidas às da §8 da parte (c),
 * com o canal de denúncias (no arquivo desde a etapa Deploy da parte c,
 * num bloco próprio, depois da revisão do §7.7), e às da §8 da parte (d)
 * (porte-rh-parte-d.md, DR301): dela entram as tabelas que as outras duas
 * não têm e as três tabelas da parte (d), cuja linha completa (as colunas da
 * API dela) vale por cima das linhas antigas do porte-rh.md (a anonimização
 * e a referência dos órfãos da parte a, o pedido de férias da parte b).
 */
function tabela8(): Map<string, Ops> {
  const r = linhasDa8(ESPEC);
  for (const [t, c] of linhasDa8(ESPEC_PARTE_C)) {
    const a = r.get(t);
    // As tabelas que a limpeza da parte (a) já tocava e que a parte (c) estende: a união.
    r.set(t, a ? { ops: new Set([...a.ops, ...c.ops]), update: c.update ?? a.update } : c);
  }
  for (const [t, o] of linhasDa8(ESPEC_PARTE_D)) if (!r.has(t) || TABELAS_DA_PARTE_D.includes(t)) r.set(t, o);
  return r;
}

/** "Lê" vira SELECT; "Grava", as operações e o UPDATE(`a`, `b`). */
function linhasDa8(arquivo: string): Map<string, Ops> {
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

  it('as rh_* sem privilégio ("-") são as de TABELAS_FORA_DO_NODE e cada uma tem a sua linha na §26', () => {
    const semPrivilegio = readFileSync(PRIVILEGIOS, 'utf8')
      .split('\n')
      .map((l) => /^(rh_\w+)\s+-\s+\S+\s*$/.exec(l)?.[1])
      .filter((t): t is string => t !== undefined)
      .sort();
    expect(semPrivilegio).toEqual(TABELAS_FORA_DO_NODE.filter((t) => t.startsWith('rh_')).sort());
    const texto = readFileSync(ESPEC, 'utf8');
    const inicio = texto.indexOf('\n## 26. ');
    const fim = texto.indexOf('\n## 27. ', inicio);
    expect(inicio, 'a §26 da especificação sumiu').toBeGreaterThan(0);
    const secao26 = texto.slice(inicio, fim);
    for (const t of semPrivilegio) expect(secao26, t).toMatch(new RegExp(`^\\| \`${t}\``, 'm'));
  });
});
