/**
 * Diferencial do RECÁLCULO EM LOTE do progresso num banco SEMEADO pelo
 * scripts/ambiente-testes.php (docs/porte-planejamento.md §16.2, etapa
 * Integrar). O Planejamento não tem rotina agendada (PL155): a única
 * "rotina" é o script do operador, rodado à mão antes da virada. Ele é
 * conferido como as rotinas dos outros módulos:
 *
 *  - o banco do ambiente de testes (o plano de exemplo começa com o progresso
 *    velho de 30%, de propósito) e, por cima, 240 planos fictícios com
 *    árvores de até 4 níveis, tipos e status variados, itens com filhos com
 *    números velhos e planos excluídos;
 *  - duas cópias do mesmo banco: o `php scripts/planejamento-recalcular.php`
 *    numa, o `node apps/api/scripts/planejamento-recalcular.mjs` (o comando de
 *    verdade, num processo à parte) na outra;
 *  - a prévia dos dois lista os mesmos planos e itens, com o mesmo antes e
 *    depois, e não grava nada;
 *  - o `--aplicar` dos dois deixa as mesmas linhas (progresso de cada plano e
 *    de cada item, comparados por id), a mesma auditoria (uma linha por plano
 *    que mudou, sem usuário) e nenhuma notificação nem e-mail;
 *  - nada em dobro com o executor trocado no meio: o comando do outro lado,
 *    rodado depois, não acha mais nada para mudar nem audita de novo.
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { gerarPlanos } from '../apoio/planejamentoVolume';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const SEMEADO = nomeDaCopia('plarec');
const COPIA_PHP = nomeDaCopia('plarec_php');
const COPIA_NODE = nomeDaCopia('plarec_node');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE];
const MARCA = 'Plano fictício do recálculo';
const SCRIPT_NODE = join(import.meta.dirname, '..', '..', 'scripts', 'planejamento-recalcular.mjs');
const exec = promisify(execFile);

const abertos: Banco[] = [];
function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

async function linhas<T>(b: Banco, consulta: string): Promise<T[]> {
  const r = (await b.db.execute(sql.raw(consulta))) as unknown as [T[]];
  return r[0];
}

/** O script do PHP, com o config dos testes apontando para a cópia. */
async function php(banco: string, args: string[] = []) {
  return exec(process.env.PHP_BIN ?? 'php', ['scripts/planejamento-recalcular.php', ...args], {
    cwd: RAIZ,
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: banco },
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** O comando do Node, como o operador o roda (a configuração do ambiente). */
async function node(banco: string, args: string[] = []) {
  return exec(process.execPath, [SCRIPT_NODE, ...args], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      DB_USER: process.env.DB_USER ?? 'root',
      DB_PASSWORD: process.env.DB_PASSWORD ?? '',
      DB_NAME: banco,
      APP_URL: 'http://localhost:5173',
      REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
      SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * A saída dos dois em linhas comparáveis: o resumo e cada "plano N: a% → b%"
 * e "item N (tipo) do plano P: a% → b%". O PHP imprime o título do plano
 * entre aspas (XPL16); o Node, só o id: o título sai antes de comparar.
 */
function saidaComparavel(texto: string): string[] {
  return texto
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.startsWith('Para gravar'))
    .map((l) => l.replace(/^( {3}- plano \d+) ".*": /, '$1: '))
    .map((l) => l.replace(/ — GRAVADO\.$| \(somente leitura: nada foi gravado\)\.$/, ''));
}

interface Estado {
  planos: { id: number; progress: number }[];
  itens: { id: number; progress: number }[];
  auditoria: { entity_id: string; user_id: number | null; module: string; details: string }[];
  notificacoes: number;
  fila: number;
}

async function estado(b: Banco): Promise<Estado> {
  return {
    planos: await linhas(b, 'SELECT id, progress FROM plan_plans ORDER BY id'),
    itens: await linhas(b, 'SELECT id, progress FROM plan_plan_items ORDER BY id'),
    auditoria: await linhas(
      b,
      "SELECT entity_id, user_id, module, details FROM audit_log WHERE action = 'plan_progress_recalculated' ORDER BY id",
    ),
    notificacoes: Number((await linhas<{ n: number }>(b, 'SELECT COUNT(*) AS n FROM notifications'))[0]!.n),
    fila: Number((await linhas<{ n: number }>(b, 'SELECT COUNT(*) AS n FROM mail_queue'))[0]!.n),
  };
}

/** A auditoria sem a origem (cada lado grava o caminho do próprio script). */
function semOrigem(a: Estado['auditoria']) {
  return a.map((l) => {
    const d = JSON.parse(l.details) as Record<string, unknown>;
    return { ...l, details: { ...d, origem: '-' } };
  });
}

let antes: Estado;

beforeAll(async () => {
  for (const b of BANCOS) apagarBanco(b);
  await exec(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
  const s = abrir(SEMEADO);
  const usuarios = (await linhas<{ id: number }>(s, 'SELECT id FROM users ORDER BY id')).map((u) => u.id);
  await gerarPlanos(s.db, {
    semente: 9091,
    quantos: 240,
    itens: [0, 45],
    profundidade: 4,
    usuarios,
    marca: MARCA,
    excluidos: 0.08,
    progressoVelho: true,
  });
  antes = await estado(s);
  copiarBanco(COPIA_PHP, SEMEADO);
  copiarBanco(COPIA_NODE, SEMEADO);
}, 300_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
});

describe('recálculo em lote no banco do ambiente de testes (PL155)', () => {
  it('a prévia dos dois lista o mesmo e não grava nada', async () => {
    const [rp, rn] = await Promise.all([php(COPIA_PHP), node(COPIA_NODE)]);
    const p = saidaComparavel(rp.stdout);
    const n = saidaComparavel(rn.stdout);
    expect(n).toEqual(p);
    // o plano de exemplo do ambiente (30% gravado de propósito) está na lista
    expect(n[0]).toMatch(/^\d+ plano\(s\) conferido\(s\); \d+ mudam de progresso; \d+ item\(ns\)/);
    const mudam = Number(/; (\d+) mudam de progresso/.exec(n[0]!)![1]);
    expect(mudam).toBeGreaterThan(100);
    expect(n.some((l) => /- plano \d+: 30% → 50%$/.test(l))).toBe(true);
    // a saída do Node só tem números (LGPD): nenhum título
    expect(rn.stdout).not.toContain(MARCA);
    expect(rn.stdout).not.toContain('Acreditação');
    expect(await estado(abrir(COPIA_PHP))).toEqual(antes);
    expect(await estado(abrir(COPIA_NODE))).toEqual(antes);
  }, 180_000);

  it('--aplicar deixa as mesmas linhas e a mesma auditoria, sem notificação nem e-mail', async () => {
    const [rp, rn] = await Promise.all([php(COPIA_PHP, ['--aplicar']), node(COPIA_NODE, ['--aplicar'])]);
    expect(rp.stdout).toContain('GRAVADO');
    expect(rn.stdout).toContain('GRAVADO');
    expect(saidaComparavel(rn.stdout)).toEqual(saidaComparavel(rp.stdout));
    const ep = await estado(abrir(COPIA_PHP));
    const en = await estado(abrir(COPIA_NODE));
    expect(en.planos).toEqual(ep.planos);
    expect(en.itens).toEqual(ep.itens);
    expect(semOrigem(en.auditoria)).toEqual(semOrigem(ep.auditoria));
    // uma linha por plano que mudou (plano ou item), sem usuário, no módulo
    const linhasSaida = saidaComparavel(rn.stdout).slice(1);
    const planosQueMudam = new Set(
      linhasSaida.map((l) =>
        Number(/- (?:plano (\d+)|item \d+ \(\S+\) do plano (\d+))/.exec(l)!.slice(1).find(Boolean)),
      ),
    );
    expect(en.auditoria.length - antes.auditoria.length).toBe(planosQueMudam.size);
    for (const a of en.auditoria.slice(antes.auditoria.length)) {
      expect(a.user_id).toBeNull();
      expect(a.module).toBe('planejamento');
      expect(JSON.parse(a.details)).toMatchObject({ origem: 'apps/api/scripts/planejamento-recalcular.mjs' });
    }
    // planos excluídos não mudam
    const excluidos = await linhas<{ id: number; progress: number }>(
      abrir(COPIA_NODE),
      'SELECT id, progress FROM plan_plans WHERE deleted_at IS NOT NULL ORDER BY id',
    );
    expect(excluidos.length).toBeGreaterThan(0);
    for (const e of excluidos) expect(e.progress).toBe(antes.planos.find((p) => p.id === e.id)!.progress);
    // nenhuma notificação nem e-mail
    expect([en.notificacoes, en.fila]).toEqual([antes.notificacoes, antes.fila]);
    expect([ep.notificacoes, ep.fila]).toEqual([antes.notificacoes, antes.fila]);
    // algo mudou de fato
    expect(en.planos).not.toEqual(antes.planos);
  }, 180_000);

  it('executor trocado no meio: o outro lado não acha nada para mudar nem audita de novo', async () => {
    const ep = await estado(abrir(COPIA_PHP));
    const en = await estado(abrir(COPIA_NODE));
    // o Node depois do PHP, e o PHP depois do Node
    const [rn, rp] = await Promise.all([node(COPIA_PHP, ['--aplicar']), php(COPIA_NODE, ['--aplicar'])]);
    expect(rn.stdout).toMatch(/^\d+ plano\(s\) conferido\(s\); 0 mudam de progresso; 0 item\(ns\)/);
    expect(rp.stdout).toMatch(/^\d+ plano\(s\) conferido\(s\); 0 mudam de progresso; 0 item\(ns\)/);
    expect(await estado(abrir(COPIA_PHP))).toEqual(ep);
    expect(await estado(abrir(COPIA_NODE))).toEqual(en);
    // e o mesmo lado de novo também não
    const r2 = await node(COPIA_NODE, ['--aplicar']);
    expect(r2.stdout).toMatch(/; 0 mudam de progresso; 0 item\(ns\)/);
    expect(await estado(abrir(COPIA_NODE))).toEqual(en);
  }, 180_000);
});
