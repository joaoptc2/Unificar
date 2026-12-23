/**
 * Planejamento — lacunas achadas na conferência final (docs/porte-planejamento.md, "Fechamento:
 * conferência final"): duas divergências que o §6 prometia provar e não tinham teste próprio.
 *  - XPL4: o banco falha ao gravar a versão do diagrama → 500 "Erro ao gravar o diagrama. Tente
 *    novamente.", sem o texto do erro do banco na resposta; no log, só o código; nada gravado;
 *  - XPL22: o modelo de capa do layout passa pelo sanitizador do núcleo antes de entrar no papel
 *    do plano (o PHP usa o `cover_html` cru nesse caminho — PDP17).
 * Dados fictícios (e-mails @example.com).
 */
import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { intraLayouts, planDiagrams, planDiagramVersions } from '@unificar/db';
import { Planejamento } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const M = Planejamento.MENSAGENS_PLANEJAMENTO;
const P = 'plfech_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Fechamento fictício';
/** O texto do erro do banco: não pode aparecer na resposta nem no log. */
const SEGREDO_DO_BANCO = 'gatilho-de-teste SELECT data FROM plan_diagrams';
const GATILHO = 'tplfech_falha_versao';

let amb: AmbienteTeste;
let gestor: Sessao;
const logs: string[] = [];
const destino = new Writable({
  write(pedaco, _cod, feito) {
    logs.push(String(pedaco));
    feito();
  },
});

type Metodo = 'GET' | 'POST' | 'PUT';
async function app(method: Metodo, url: string, payload?: unknown) {
  const c = comSessao(gestor);
  return amb.app.inject({
    method,
    url,
    cookies: c.cookies,
    headers: { ...c.headers, 'content-type': 'application/json' },
    ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}),
  });
}

async function limpar() {
  const db = amb.deps.banco.db;
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS ${GATILHO}`));
  await db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${`%${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${`%${MARCA}%`}`);
  await db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente({ extra: { PDF_SEM_SANDBOX: '1' }, logger: { level: 'info', stream: destino } });
  const db = amb.deps.banco.db;
  await limpar();
  await limparFixtures(db, P);
  const hash = await gerarHashSenha(SENHA);
  const login = `${P}gestor`;
  const id = await criarUsuario(db, {
    username: login,
    hash,
    nome: `Pessoa ${MARCA}`,
    email: `${login}@example.com`,
  });
  await conceder(db, 'user', id, 'planejamento', [
    'dashboard.view',
    'plans.view',
    'plans.create',
    'plans.edit',
    'plans.export',
    'diagrams.view',
    'diagrams.create',
    'diagrams.edit',
  ]);
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, login, SENHA);
  if (!r.sessao) throw new Error('login falhou');
  gestor = r.sessao;
}, 120_000);

afterAll(async () => {
  if (!amb) return;
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('XPL4: falha do banco ao gravar o diagrama', () => {
  it('500 com a mensagem própria, sem o texto do banco; no log só o código; nada gravado', async () => {
    const db = amb.deps.banco.db;
    const criado = await app('POST', `${PL}/diagramas`, { titulo: `Diagrama ${MARCA}` });
    expect(criado.statusCode, criado.body).toBe(200);
    const id = criado.json<{ id: number }>().id;
    // a falha de verdade, no INSERT da versão nova (só deste diagrama)
    await db.execute(
      sql.raw(`CREATE TRIGGER ${GATILHO} BEFORE INSERT ON plan_diagram_versions FOR EACH ROW
               BEGIN IF NEW.diagram_id = ${Number(id)} THEN
                 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${SEGREDO_DO_BANCO}';
               END IF; END`),
    );
    const antesDoLog = logs.length;
    try {
      const r = await app('PUT', `${PL}/diagramas/${id}/desenho`, {
        dados: { nodes: [{ id: 'n1', type: 'process', x: 40, y: 40, text: 'Etapa' }] },
        versaoBase: 1,
      });
      expect(r.statusCode, r.body).toBe(500);
      expect(r.json()).toEqual({ erro: 'interno', mensagem: M.erroGravarDiagrama });
      expect(r.body).not.toContain('gatilho');
      expect(r.body).not.toContain('SELECT');
    } finally {
      await db.execute(sql.raw(`DROP TRIGGER IF EXISTS ${GATILHO}`));
    }
    const doPedido = logs.slice(antesDoLog).join('');
    expect(doPedido).toContain('falha ao gravar diagrama');
    expect(doPedido).toContain('ER_SIGNAL_EXCEPTION');
    expect(doPedido).not.toContain('gatilho-de-teste');
    // a transação voltou: versão 1, sem a linha nova
    const [d] = await db
      .select({ v: planDiagrams.currentVersion })
      .from(planDiagrams)
      .where(eq(planDiagrams.id, id));
    expect(d?.v).toBe(1);
    const versoes = await db
      .select({ v: planDiagramVersions.version })
      .from(planDiagramVersions)
      .where(eq(planDiagramVersions.diagramId, id));
    expect(versoes.map((x) => x.v)).toEqual([1]);
    // sem o gatilho, o mesmo gesto grava a versão 2
    const r2 = await app('PUT', `${PL}/diagramas/${id}/desenho`, {
      dados: { nodes: [{ id: 'n1', type: 'process', x: 40, y: 40, text: 'Etapa' }] },
      versaoBase: 1,
    });
    expect(r2.statusCode, r2.body).toBe(200);
    expect(r2.json()).toMatchObject({ versao: 2, mudou: true });
  });
});

describe('XPL5: a versão que já existe no banco vira 409, não 500 (o erro vem embrulhado pelo Drizzle)', () => {
  it('salvar e restaurar com uma versão adiante já gravada → 409 "salvo em outra tela"', async () => {
    const db = amb.deps.banco.db;
    const criado = await app('POST', `${PL}/diagramas`, { titulo: `Diagrama versão adiante ${MARCA}` });
    expect(criado.statusCode, criado.body).toBe(200);
    const id = criado.json<{ id: number }>().id;
    // uma versão 2 já gravada com o diagrama ainda na 1 (sobra de uma gravação interrompida)
    await db.insert(planDiagramVersions).values({
      diagramId: id,
      version: 2,
      title: `Sobra ${MARCA}`,
      data: '{"v":1,"nodes":[],"edges":[]}',
    });
    const antesDoLog = logs.length;
    const r = await app('PUT', `${PL}/diagramas/${id}/desenho`, {
      dados: { nodes: [{ id: 'n1', type: 'process', x: 40, y: 40, text: 'Etapa' }] },
      versaoBase: 1,
    });
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json()).toEqual({ erro: 'conflito', mensagem: M.diagramaSalvoEmOutraTela(1) });
    const rest = await app('POST', `${PL}/diagramas/${id}/restaurar`, { versao: 1 });
    expect(rest.statusCode, rest.body).toBe(409);
    expect(rest.json()).toMatchObject({ erro: 'conflito' });
    expect(logs.slice(antesDoLog).join('')).not.toContain('falha ao gravar diagrama');
  });
});

describe('XPL22: o modelo de capa do layout passa pelo sanitizador no papel do plano', () => {
  it('script, onerror e javascript: somem; o texto da capa fica', async () => {
    const db = amb.deps.banco.db;
    const [l] = await db.insert(intraLayouts).values({
      name: `${P}capa hostil`,
      kind: 'both',
      active: true,
      isDefault: false,
      coverHtml:
        '<h1 class="capa-x">Capa fictícia do fechamento</h1>' +
        '<script>window.capaHostil = 1</script>' +
        '<img src="x" onerror="window.capaHostil = 2">' +
        '<a href="javascript:window.capaHostil = 3">ligação</a>',
    });
    const layout = Number(l.insertId);
    const criado = await app('POST', `${PL}/planos`, { titulo: `Plano ${MARCA}` });
    expect(criado.statusCode, criado.body).toBe(200);
    const plano = criado.json<{ id: number }>().id;

    const r = await app('GET', `${PL}/planos/${plano}/papel?capa=1&layout=${layout}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.body).toContain('Capa fictícia do fechamento');
    expect(r.body).not.toContain('capaHostil');
    expect(r.body).not.toMatch(/onerror/i);
    expect(r.body).not.toMatch(/javascript:/i);
    // os scripts do papel são só os do motor, todos com o nonce da CSP
    const scripts = r.body.match(/<script\b[^>]*>/gi) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(s).toMatch(/\snonce="[^"]+"/);

    // sem ?capa, o modelo de capa nem entra
    const semCapa = await app('GET', `${PL}/planos/${plano}/papel?layout=${layout}`);
    expect(semCapa.statusCode).toBe(200);
    expect(semCapa.body).not.toContain('Capa fictícia do fechamento');
  });
});
