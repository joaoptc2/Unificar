/**
 * Implantação da parte (d) do RH (docs/porte-rh-parte-d.md §16; etapa Deploy):
 * o que o VPS sabe desta parte, amarrado ao código, para uma rota, uma tela ou
 * uma coluna nova não passar sem a conferência do servidor.
 *
 * - smoke-test.sh --app: toda tela do §3.2 (rotasParteD.tsx) com o shell;
 *   todo GET da API desta parte com 401 sem sessão; toda rota com arquivo
 *   (a regra dos 10 MB do Nginx) com o 413 acima de 10 MB; todo POST/PUT JSON
 *   com o 413 de 2 MB; o termo da busca fora do access log.
 * - busca global (DR309): só POST, nenhum querystring no schema da rota, e o
 *   access log do Nginx sem query string em formato nenhum.
 * - rewards/ (DR311): a subpasta pública do RH só com imagem (Nginx,
 *   permissoes.sh e smoke-test com --raiz).
 * - banco: as três tabelas com a linha "drizzle" em webapp-privilegios.txt,
 *   procuradas pelo checkup (fora de TABELAS_FORA_DO_NODE), e cada recusa
 *   que o ensaio confere de fato fora da lista.
 * - rotinas: nenhuma tarefa nova (o esperadas_t do smoke-test continua igual
 *   ao que o dist/tarefas.js declara).
 * - service worker: a API NetworkOnly, como o smoke-test confere no sw.js.
 */
import { readFileSync } from 'node:fs';
import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { TABELAS_FORA_DO_NODE, tabelasEsperadas } from '../../src/admin/checkup';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { MODULOS } from '../../src/modulos';
import { SUBPASTA_BRINDES } from '../../src/modulos/rh/brindes';
import { rh } from '../../src/modulos/rh/modulo';
import { listarTarefas } from '../../src/nucleo/tarefas/executor';
import { construirApp } from '../../src/servidor';
import { configDeTeste } from '../apoio/ambiente';

const VPS = new URL('../../../../../deploy/vps/', import.meta.url);
const WEB = new URL('../../../web/', import.meta.url);
const ler = (rel: string) => readFileSync(new URL(rel, VPS), 'utf8');

const smoke = ler('smoke-test.sh');
const appConf = ler('nginx/unificar-app.conf');
const siteConf = ler('nginx/unificar.conf');

/** O trecho do smoke-test --app da parte (d): do cabeçalho até o bloco seguinte. */
const trechoParteD = (() => {
  const inicio = smoke.indexOf('# ---- RH (parte d');
  const fim = smoke.indexOf('if [[ -n $LOG_ACESSO && -r $LOG_ACESSO ]]', inicio);
  return inicio < 0 || fim < 0 ? '' : smoke.slice(inicio, fim);
})();
const caminhosApi = new Set(trechoParteD.match(/\/app\/api\/rh\/[^\s";]+/g) ?? []);
const caminhosTela = new Set(trechoParteD.match(/\/app\/rh(?:\/[^\s";]*)?(?=[\s;])/g) ?? []);

/** Os prefixos (em /app/api/rh) das rotas da parte (d), §3.1. */
const PREFIXOS_D = ['/minha-area', '/solicitacoes', '/brindes', '/painel', '/busca'];

async function rotasDaParteD(): Promise<RouteOptions[]> {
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
  return rotas.filter((r) => {
    const rel = r.url.replace(/^\/app\/api\/rh/, '');
    return String(r.method) !== 'HEAD' && PREFIXOS_D.some((p) => rel === p || rel.startsWith(`${p}/`));
  });
}

/** O endereço que o smoke usa para uma rota: ":id" vira 1, sem a barra do fim. */
const concreto = (url: string) => url.replace(/:[a-zA-Z]+/g, '1').replace(/\/$/, '');

/** A regra dos 10 MB do location do RH (o "~" aninhado em /app/api/rh/). */
function regraDoEnvio(): RegExp {
  const inicio = appConf.indexOf('location /app/api/rh/ {');
  const bloco = appConf.slice(inicio, appConf.indexOf('\n    }', inicio));
  const m = /\n {8}location ~ ([^{]+)\{/.exec(bloco);
  return new RegExp(m![1]!.trim());
}

describe('smoke-test.sh --app × rotas da parte (d) do RH', () => {
  it('o trecho da parte (d) existe e diz que nenhuma página nova responde sem login', () => {
    expect(trechoParteD).not.toBe('');
    expect(trechoParteD).toMatch(/Nenhuma página nova responde sem\s+#?\s*login/);
  });

  it('todo GET da API desta parte é conferido sem sessão (401 em JSON, no-store)', async () => {
    const gets = (await rotasDaParteD())
      .filter((r) => String(r.method) === 'GET')
      .map((r) => concreto(r.url));
    expect(gets.length).toBeGreaterThanOrEqual(7);
    for (const g of gets) expect([...caminhosApi], g).toContain(g);
  });

  it('toda rota com arquivo tem o 413 acima de 10 MB; todo POST/PUT JSON, o 413 com 2 MB', async () => {
    const re = regraDoEnvio();
    const gravacoes = (await rotasDaParteD()).filter((r) => ['POST', 'PUT'].includes(String(r.method)));
    expect(gravacoes.length).toBeGreaterThanOrEqual(9);
    const comArquivo = gravacoes.filter((r) => re.test(concreto(r.url)));
    expect(comArquivo.map((r) => `${String(r.method)} ${concreto(r.url)}`).sort()).toEqual([
      'POST /app/api/rh/brindes',
      'POST /app/api/rh/minha-area/vacinas/comprovante',
      'PUT /app/api/rh/brindes/1',
    ]);
    for (const r of comArquivo) expect(trechoParteD).toContain(`"${String(r.method)} ${concreto(r.url)}"`);
    for (const r of gravacoes.filter((x) => !re.test(concreto(x.url))))
      expect([...caminhosApi], `${String(r.method)} ${r.url}`).toContain(concreto(r.url));
  });

  it('toda tela da parte (d) (rotasParteD.tsx, dentro de /rh) responde com o shell', () => {
    const fonte = readFileSync(new URL('src/paginas/rh/rotasParteD.tsx', WEB), 'utf8');
    const telas = [...fonte.matchAll(/path: '([^']+)'/g)].map((m) => concreto(`/app/rh/${m[1]}`));
    expect(telas.length).toBeGreaterThanOrEqual(6);
    for (const t of [...telas, '/app/rh']) expect([...caminhosTela], t).toContain(t);
  });

  it('com --log-acesso, o termo da busca fica fora do log (POST, Minha Área e a busca antiga do PHP)', () => {
    expect(smoke).toContain('o termo da busca do RH não aparece no access log');
    expect(smoke).toContain('index.php?m=rh&page=search&action=q&q=$termo_log');
    expect(smoke).toContain('/app/rh/minha-area?aba=inicio&q=$termo_log');
  });
});

describe('busca global (DR309): o termo nunca vai à URL nem ao access log', () => {
  it('a busca é só POST, sem querystring no schema', async () => {
    const busca = (await rotasDaParteD()).filter((r) => r.url.endsWith('/busca'));
    expect(busca.map((r) => String(r.method))).toEqual(['POST']);
    expect(busca[0]!.schema?.querystring).toBeUndefined();
  });

  it('os formatos do access log não gravam query string, e todo access_log usa o do modo (ou está desligado)', () => {
    // os dois formatos: o do modo PHP (unificar_sem_args) e o do modo sem PHP
    // (unificar_uri, etapa 11); o provisionar escolhe pelo PHP_PUBLICAR (nginx_modo)
    for (const nome of ['unificar_sem_args', 'unificar_uri']) {
      const formato = new RegExp(`log_format ${nome}([^;]+);`).exec(siteConf)?.[1] ?? '';
      expect(formato, nome).toContain('$uri');
      expect(formato, nome).not.toMatch(/\$(request_uri|args|query_string|request(?![_a-z]))/);
    }
    for (const conf of [siteConf, appConf])
      for (const m of conf.matchAll(/^\s*access_log\s+([^;]+);/gm))
        expect(m[1]!.trim(), m[0]).toMatch(/^off$|\s@@LOG_FORMATO@@(\s|$)/);
  });
});

describe('rewards/: a imagem do brinde na subpasta pública do RH, só imagem', () => {
  it('o Nginx serve rewards/ só com extensão de imagem; o permissoes.sh cria a pasta', () => {
    const publico = /location ~\* \^\/uploads\/rh\/\(([a-z|]+)\)\/[^\n]*\\\.\(([a-z?|]+)\)\$/.exec(siteConf);
    expect(publico?.[1]?.split('|')).toContain(SUBPASTA_BRINDES);
    expect(publico?.[2]).toBe('png|jpe?g|gif|webp');
    const publicas = /^RH_PUBLICAS=\(([^)]*)\)/m.exec(ler('permissoes.sh'))?.[1]?.split(/\s+/);
    expect(publicas).toContain(SUBPASTA_BRINDES);
  });

  it('o smoke-test com --raiz confere que o que não é imagem em rewards/ não sai', () => {
    expect(smoke).toContain('"uploads/rh/rewards/teste-$s8.php"');
    expect(smoke).toMatch(/for ext in svg html pdf txt; do[\s\S]*?uploads\/rh\/rewards\/smoke-/);
    expect(smoke).toMatch(/uploads\/rh\/announcements uploads\/rh\/rewards/);
  });
});

describe('banco: as tabelas da parte (d) no usuário do Node', () => {
  const lista = ler('mariadb/webapp-privilegios.txt')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => l.split(/\s+/) as [string, string, string]);
  const porTabela = new Map(lista.map(([t, p, o]) => [t, { privilegios: p, origem: o }]));
  const TABELAS_D = ['rh_requests', 'rh_rewards', 'rh_reward_redemptions'];

  /** "SELECT(a,b),INSERT,DELETE" → { SELECT: ['a','b'], DELETE: 'tabela' }. */
  function porOperacao(texto: string): Record<string, string[] | 'tabela'> {
    const r: Record<string, string[] | 'tabela'> = {};
    for (const m of texto.matchAll(/([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/g))
      r[m[1]!] = m[2] ? m[2].split(',') : 'tabela';
    return r;
  }

  it('cada uma com a linha "drizzle" por coluna e procurada pelo checkup', () => {
    for (const t of TABELAS_D) {
      expect(porTabela.get(t)?.origem, t).toBe('drizzle');
      expect(porTabela.get(t)?.privilegios, t).toMatch(/^SELECT\(/);
      expect(TABELAS_FORA_DO_NODE).not.toContain(t);
      expect(tabelasEsperadas()).toContain(t);
    }
  });

  it('cada recusa que o ensaio confere com o usuário de produção está mesmo fora da lista', () => {
    const ensaio = ler('ensaio/ensaio-local.sh');
    const inicio = ensaio.indexOf('# RH parte (d) (webapp/docs/porte-rh-parte-d.md');
    const bloco = ensaio.slice(inicio, ensaio.indexOf('done', inicio));
    const comandos = [...bloco.matchAll(/'((?:DELETE FROM|UPDATE) [^']+)'/g)].map((m) => m[1]!);
    expect(comandos.length).toBeGreaterThanOrEqual(7);
    for (const c of comandos) {
      const del = /^DELETE FROM (\w+)/.exec(c);
      const upd = /^UPDATE (\w+) SET (\w+)/.exec(c);
      const tabela = (del ?? upd)![1]!;
      expect(TABELAS_D, c).toContain(tabela);
      const ops = porOperacao(porTabela.get(tabela)!.privilegios);
      if (del) expect(ops.DELETE, c).toBeUndefined();
      else expect(ops.UPDATE === 'tabela' || (ops.UPDATE ?? []).includes(upd![2]!), c).toBe(false);
    }
  });
});

describe('rotinas: a parte (d) não tem tarefa agendada', () => {
  it('o esperadas_t do smoke-test --tarefas continua igual às tarefas que o código declara', () => {
    const esperadas = /esperadas_t=\(([^)]*)\)/.exec(smoke)![1]!.trim().split(/\s+/).sort();
    expect(
      listarTarefas(MODULOS)
        .map((t) => t.nome)
        .sort(),
    ).toEqual(esperadas);
  });
});

describe('service worker: a API e a Minha Área fora do cache', () => {
  it('o vite.config põe a API em NetworkOnly e fora do fallback de navegação, como o smoke-test confere no sw.js', () => {
    const vite = readFileSync(new URL('vite.config.ts', WEB), 'utf8');
    expect(vite).toMatch(
      /urlPattern: new RegExp\(`\^https\?:\/\/\[\^\/\]\+\$\{escapar\(basePath\)\}\/api\/`\),\s*handler: 'NetworkOnly'/,
    );
    expect(vite).toMatch(/navigateFallbackDenylist: \[\s*new RegExp\(`\^\$\{escapar\(basePath\)\}\/api\/`\)/);
    expect(smoke).toContain('"$BASE/app/sw.js"');
    expect(smoke).toContain('.NetworkOnly');
  });
});
