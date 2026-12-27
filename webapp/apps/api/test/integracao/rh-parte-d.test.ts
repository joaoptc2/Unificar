/**
 * Integração da API do RH, parte (d) (docs/porte-rh-parte-d.md §3.1 e §7.3):
 *
 *  - matriz de permissões de cada rota da §3.1 (sem a chave é 403; com ela
 *    passa da porta) e o CSRF;
 *  - Minha Área: o vínculo sem laço (DR305, XR307), as abas por permissão e
 *    os selos, nada de CPF, e-mail ou nascimento na resposta;
 *  - solicitações: tetos (XR306), valores fora da lista (XR305), a resposta
 *    única (XR304), as férias ligadas decididas pelo serviço da parte (b), os
 *    avisos (destinatários, título cortado pela U6, links) e nenhum e-mail;
 *  - brindes: o formulário com a imagem (XR315), a imagem antiga apagada só
 *    depois de gravar (DR321), a exclusão (XR317, DR320), o resgate e a
 *    resposta com as recusas e as contas de pontos e estoque;
 *  - painel: os blocos por permissão, o cache por bloco (DR308; o bloco de
 *    vacinas não é calculado sem vaccines.view, as não lidas nunca vêm do
 *    cache, `esquecerPainel` apaga as duas chaves), nada pessoal no valor;
 *    os blocos da parte (c) da §12.2: `denuncias_abertas` só com
 *    complaints.view, sempre fresco, fora do Redis e sem rastro de quem viu
 *    (sem a chave, a contagem nem roda), e `aniversariantes` com nome e dia,
 *    nunca o ano nem a data de nascimento, no valor do cache;
 *  - busca: grupos por permissão, JSON sem CPF/e-mail, CPF só exato, tetos,
 *    a descrição sem o CID (XR323), sem nenhuma chave 403 (XR322);
 *  - anonimização: o atacante não acha as marcas da pessoa nas tabelas desta
 *    parte nem nos avisos com o nome (DR316, DR322);
 *  - logs: nenhum nome, CPF, e-mail, assunto ou termo de busca.
 *
 * Dados fictícios: prefixo rh6dt_, CPF no padrão 000.000.0XX-XX, e-mails
 * @example.com. Uploads numa pasta temporária do sistema, apagada no fim.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RH } from '@unificar/shared';
import { pastaDoRh } from '../../src/modulos/rh/arquivos';
import {
  NA_FILA_LEITURA_PESADA_RH,
  VAGAS_LEITURA_PESADA_RH,
  comVagaDeLeituraPesadaRh,
} from '../../src/modulos/rh/leiturasPesadas';
import { chaveDoBlocoDoPainel, chavePainel, esquecerPainel, hoje } from '../../src/modulos/rh/comum';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';
import { cpfFicticioRh } from '../apoio/rh-banco';
import type * as Canal from '../../src/modulos/rh/canal';

/**
 * §12.2 (junção com a parte c): um espião na contagem das denúncias em aberto
 * prova que o bloco `denuncias_abertas` nem é calculado sem complaints.view.
 * Ele só conta as chamadas e devolve a contagem de verdade.
 */
const contagemDeDenuncias = vi.hoisted(() => ({ chamadas: 0 }));
vi.mock('../../src/modulos/rh/canal', async (importOriginal) => {
  const original = await importOriginal<typeof Canal>();
  return {
    ...original,
    contarDenunciasEmAberto: (...a: Parameters<typeof original.contarDenunciasEmAberto>) => {
      contagemDeDenuncias.chamadas++;
      return original.contarDenunciasEmAberto(...a);
    },
  };
});

const P = 'rh6dt_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const D = RH.MENSAGENS_RH_D;
const APP = RH.MENSAGENS_APP_RH_D;
const NADA = 999_999_999;

let amb: AmbienteTeste;
let pasta = '';
const logs: string[] = [];
const db = () => amb.deps.banco.db;
const sessoes = new Map<string, Sessao>();
const usuarios = new Map<string, number>();

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

let depto = 0;
let cargo = 0;
let ana = 0; // vinculada a "func"
let bia = 0; // vinculada a "func2"
let caio = 0; // sem conta

async function funcionario(nome: string, n: number, extra: Record<string, string | number | null> = {}) {
  const campos: Record<string, string | number | null> = {
    full_name: `${P}${nome}`,
    cpf: cpfFicticioRh(n),
    birth_date: '1990-02-01',
    gender: 'O',
    email: `${P}${nome.toLowerCase().replace(/\s+/g, '')}@example.com`,
    phone: '(11) 90000-0000',
    admission_date: '2020-01-01',
    status: 'ativo',
    department_id: depto,
    job_position_id: cargo,
    contract_type: 'clt',
    ...extra,
  };
  const cols = Object.keys(campos);
  await db().execute(
    sql`INSERT INTO rh_employees (${sql.raw(cols.map((c) => `\`${c}\``).join(','))}) VALUES (${sql.join(
      cols.map((c) => sql`${campos[c]}`),
      sql`, `,
    )})`,
  );
  const [l] = await q(sql`SELECT id FROM rh_employees WHERE cpf = ${campos.cpf} ORDER BY id DESC LIMIT 1`);
  return Number(l!.id);
}

async function limpar(): Promise<void> {
  const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_reward_redemptions WHERE employee_id IN (${lista})`);
    for (const t of [
      'rh_vaccine_requests',
      'rh_employee_vaccines',
      'rh_employee_records',
      'rh_requests',
      'rh_employee_scores',
      'rh_employee_compliments',
      'rh_vacations',
      'rh_schedules',
      'rh_expirations',
      'rh_user_profile',
    ]) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(
    sql`DELETE FROM rh_reward_redemptions WHERE reward_id IN (SELECT id FROM rh_rewards WHERE name LIKE ${`${P}%`})`,
  );
  await db().execute(sql`DELETE FROM rh_rewards WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_schedules WHERE title LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM rh_job_positions WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR message LIKE ${`%${P}%`}`);
  // parte (c): a denúncia fictícia do teste do bloco denuncias_abertas (§12.2)
  await db().execute(sql`DELETE FROM rh_complaints WHERE protocol LIKE ${`${P}%`}`);
}

/** Os perfis da matriz e os do fluxo, com as chaves do RH de cada um. */
const PERFIS: Record<string, readonly string[]> = {
  outro: ['trainings.view'],
  rh: [
    'dashboard.view',
    'my.view',
    'requests.view',
    'requests.create',
    'requests.respond',
    'rewards.view',
    'rewards.create',
    'rewards.edit',
    'rewards.delete',
    'rewards.respond',
    'employees.view',
    'expirations.view',
    'schedules.view',
    'vaccines.view',
  ],
  func: ['my.view', 'requests.view', 'requests.create', 'rewards.view'],
  func2: ['my.view', 'requests.view', 'requests.create', 'rewards.view'],
  funcSemBrindes: ['my.view'],
  semvinc: ['my.view'],
  semvincPainel: ['my.view', 'dashboard.view'],
  visual: ['dashboard.view'],
  // parte (c): início — o bloco denuncias_abertas do painel (§12.2)
  comissao: ['dashboard.view', 'complaints.view'],
  // parte (c): fim
  soVenc: ['expirations.view'],
  soVer: ['rewards.view'],
  // seg1-01 (revisão 1): só a chave da ação, sem a porta da página rewards.view.
  soEditar: ['rewards.edit'],
  soCadastrar: ['rewards.create'],
  soExcluir: ['rewards.delete'],
  soResponder: ['rewards.respond'],
};

/** [método, caminho, chaves (todas), multipart?] — as rotas da §3.1 com ids que não existem. */
const ROTAS: [string, string, string[], boolean?][] = [
  ['GET', '/minha-area', ['my.view']],
  ['GET', '/minha-area/foto', ['my.view']],
  ['POST', '/minha-area/ferias', ['my.view']],
  ['POST', '/minha-area/vacinas/comprovante', ['my.view'], true],
  ['GET', '/solicitacoes', ['requests.view']],
  ['POST', '/solicitacoes', ['requests.create']],
  ['POST', `/solicitacoes/${NADA}/resposta`, ['requests.respond']],
  ['GET', '/brindes', ['rewards.view', 'rewards.respond']],
  ['GET', `/brindes/${NADA}`, ['rewards.view', 'rewards.edit']],
  ['POST', '/brindes', ['rewards.view', 'rewards.create'], true],
  ['PUT', `/brindes/${NADA}`, ['rewards.view', 'rewards.edit'], true],
  ['DELETE', `/brindes/${NADA}`, ['rewards.view', 'rewards.delete']],
  ['GET', `/brindes/${NADA}/imagem`, ['rewards.view']],
  ['POST', `/brindes/${NADA}/resgate`, ['rewards.view']],
  ['POST', `/brindes/resgates/${NADA}/resposta`, ['rewards.view', 'rewards.respond']],
  ['GET', '/painel', ['dashboard.view']],
  ['POST', '/busca', ['employees.view']],
  ['POST', '/busca', ['expirations.view']],
  ['POST', '/busca', ['schedules.view']],
];
const PERFIS_DA_MATRIZ = [...new Set(ROTAS.map(([, , c]) => c.join('+')))];

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6d-'));
  const destino = new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
    logger: { level: 'info', stream: destino },
  });
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  await db().execute(
    sql`INSERT INTO rh_job_positions (title, department_id, active) VALUES (${`${P}Cargo`}, ${depto}, 1)`,
  );
  cargo = Number((await q(sql`SELECT id FROM rh_job_positions WHERE title = ${`${P}Cargo`}`))[0]!.id);
  ana = await funcionario('Ana Ficticia', 61);
  bia = await funcionario('Bia Ficticia', 62);
  caio = await funcionario('Caio Ficticio', 63);
  // Ana: 12 pontos (10 + 5 − 3); Bia e Caio, nenhum.
  await db().execute(sql`INSERT INTO rh_employee_scores (employee_id, points, reason, category) VALUES
    (${ana}, 10, 'Motivo fictício A', 'destaque'), (${ana}, 5, 'Motivo fictício B', NULL), (${ana}, -3, 'Motivo fictício C', 'atraso')`);

  const hash = await gerarHashSenha(SENHA);
  const perfis: Record<string, { rh?: readonly string[]; admin?: boolean }> = {
    admin: { admin: true },
    ...Object.fromEntries(Object.entries(PERFIS).map(([k, v]) => [k, { rh: v }])),
    ...Object.fromEntries(PERFIS_DA_MATRIZ.map((c) => [`m_${c}`, { rh: c.split('+') }])),
  };
  for (const [quem, perfil] of Object.entries(perfis)) {
    const login = `${P}${quem.replace(/[.+]/g, '_')}`.slice(0, 50);
    const id = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: perfil.admin === true,
    });
    usuarios.set(quem, id);
    if (perfil.rh) await conceder(db(), 'user', id, 'rh', perfil.rh);
    await limparTentativas(amb.deps);
    sessoes.set(quem, (await entrar(amb.app, login, SENHA)).sessao!);
  }
  for (const [quem, emp] of [
    ['func', ana],
    ['func2', bia],
    ['funcSemBrindes', caio],
  ] as const) {
    await db().execute(
      sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${usuarios.get(quem)!}, ${emp}, ${depto})`,
    );
  }
}, 240_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

const chamar = (quem: string, method: string, url: string, corpo?: unknown) =>
  amb.app.inject({
    method: method as Metodo,
    url: `${RHAPI}${url}`,
    ...comSessao(sessoes.get(quem)!, corpo === undefined ? {} : { 'content-type': 'application/json' }),
    ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
  });

const enviar = (
  quem: string,
  method: 'POST' | 'PUT',
  url: string,
  campos: Record<string, string>,
  arquivos: Record<string, { nome: string; tipo: string; bytes: Buffer }> = {},
) => {
  const m = multipart(campos, arquivos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(sessoes.get(quem)!, m.headers),
    payload: m.payload,
  });
};

const corpo = <T = Record<string, unknown>>(r: { body: string }) => JSON.parse(r.body) as T;

/** Os arquivos de uma subpasta do RH (sem os ocultos). */
const arquivosDaPasta = (sub: string) => {
  const p = pastaDoRh(amb.deps.config, sub);
  return p && existsSync(p) ? readdirSync(p).filter((n) => !n.startsWith('.')) : [];
};

// ---------------------------------------------------------------------------
// Matriz de permissões (§3.1) e CSRF
// ---------------------------------------------------------------------------

describe('matriz de permissões da parte (d)', () => {
  for (const [metodo, url, chaves, mp] of ROTAS) {
    it(`${metodo} ${url}: sem ${chaves.join(' + ')} é 403; com elas passa da porta`, async () => {
      const pedir = (quem: string) =>
        mp
          ? enviar(quem, metodo as 'POST' | 'PUT', url, {})
          : chamar(quem, metodo, url, metodo === 'GET' || metodo === 'DELETE' ? undefined : {});
      const sem = await pedir('outro');
      expect(sem.statusCode, sem.body.slice(0, 200)).toBe(403);
      const com = await pedir(`m_${chaves.join('+')}`);
      expect([403, 401, 500], `${com.statusCode} ${com.body.slice(0, 200)}`).not.toContain(com.statusCode);
    });
  }

  it('GET /brindes: só rewards.view (o funcionário) é 403 — usa a Minha Área; respond sem view é 403', async () => {
    expect((await chamar('soVer', 'GET', '/brindes')).statusCode).toBe(403);
    expect((await chamar('m_rewards.view+rewards.respond', 'GET', '/brindes')).statusCode).toBe(200);
  });

  it('seg1-01: as ações dos brindes exigem a porta rewards.view (só a chave da ação é 403, como o PHP)', async () => {
    const acoes: [string, string, string, boolean?][] = [
      ['soEditar', 'GET', `/brindes/${NADA}`],
      ['soEditar', 'PUT', `/brindes/${NADA}`, true],
      ['soCadastrar', 'POST', '/brindes', true],
      ['soExcluir', 'DELETE', `/brindes/${NADA}`],
      ['soResponder', 'POST', `/brindes/resgates/${NADA}/resposta`],
    ];
    for (const [quem, metodo, url, mp] of acoes) {
      const r = mp
        ? await enviar(quem, metodo as 'POST' | 'PUT', url, { nome: `${P}Nunca`, custo: '1' })
        : await chamar(quem, metodo, url, metodo === 'GET' || metodo === 'DELETE' ? undefined : {});
      expect(r.statusCode, `${quem} ${metodo} ${url}: ${r.body.slice(0, 120)}`).toBe(403);
    }
    expect(await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Nunca`}`)).toEqual([]);
  });

  it('seg1-01: rewards.view negado na conta, com rewards.respond pelo grupo, é 403 também na resposta', async () => {
    const login = `${P}negado`;
    const id = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      nome: 'Pessoa negado',
      email: `${login}@example.com`,
    });
    const grupo = await criarGrupo(db(), `${P}grupo_brindes`);
    await adicionarAoGrupo(db(), grupo, id);
    await conceder(db(), 'group', grupo, 'rh', ['rewards.view', 'rewards.respond']);
    await conceder(db(), 'user', id, 'rh', ['rewards.view'], false);
    await limparTentativas(amb.deps);
    sessoes.set('negado', (await entrar(amb.app, login, SENHA)).sessao!);
    expect((await chamar('negado', 'GET', '/brindes')).statusCode).toBe(403);
    const r = await chamar('negado', 'POST', `/brindes/resgates/${NADA}/resposta`, { acao: 'rejeitar' });
    expect(r.statusCode, r.body.slice(0, 120)).toBe(403);
  });

  it('cada rota da §3.1 está na matriz', () => {
    const caminhos = new Set(ROTAS.map(([m, u]) => `${m} ${u.replace(String(NADA), ':id')}`));
    expect(caminhos.size).toBe(17);
  });

  it('CSRF: gravação sem o token é recusada e nada é gravado', async () => {
    const s = sessoes.get('func')!;
    const r = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/solicitacoes`,
      cookies: comSessao(s).cookies,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ tipo: 'outro', assunto: `${P}sem csrf` }),
    });
    expect(r.statusCode).toBe(403);
    expect(await q(sql`SELECT id FROM rh_requests WHERE subject = ${`${P}sem csrf`}`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Minha Área (RHD7-RHD20; DR302, DR305)
// ---------------------------------------------------------------------------

describe('Minha Área', () => {
  it('sem vínculo: 200 com o aviso e nenhuma aba (sem laço); com dashboard.view, o aviso do painel', async () => {
    const r = await chamar('semvinc', 'GET', '/minha-area');
    expect(r.statusCode).toBe(200);
    const c = corpo<RH.MinhaAreaResposta>(r);
    expect(c.vinculo).toEqual({
      ok: false,
      motivo: 'sem_vinculo',
      mensagem: D.semVinculo,
      podePainel: false,
    });
    expect(c.abas).toEqual([]);
    expect(c.cabecalho).toBeNull();
    const r2 = corpo<RH.MinhaAreaResposta>(await chamar('semvincPainel', 'GET', '/minha-area'));
    expect(r2.vinculo).toEqual({
      ok: false,
      motivo: 'sem_vinculo',
      mensagem: D.semVinculoComPainel,
      podePainel: true,
    });
    // As ações também não redirecionam: recusam com o texto do PHP.
    const s = await chamar('semvincPainel', 'POST', '/solicitacoes', { tipo: 'outro', assunto: 'x' });
    expect(s.statusCode).toBe(403); // sem requests.create
    const f = await chamar('semvinc', 'POST', '/minha-area/ferias', {
      start_date: '2099-01-10',
      end_date: '2099-01-12',
    });
    expect(f.statusCode).toBe(422);
    expect(corpo(f).mensagem).toBe(RH.MENSAGENS_RH_B.feriasSemVinculo);
    // XR320: o comprovante sem vínculo diz por quê (o PHP voltava sem mensagem) e não deixa arquivo.
    const antes = arquivosDaPasta('vaccines');
    const v = await enviar(
      'semvinc',
      'POST',
      '/minha-area/vacinas/comprovante',
      { vaccine_id: '1', applied_at: '2099-01-10' },
      { file: { nome: 'c.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    expect(v.statusCode).toBe(422);
    expect(corpo(v).mensagem).toBe(RH.MENSAGENS_RH_B.feriasSemVinculo);
    expect(arquivosDaPasta('vaccines')).toEqual(antes);
  });

  it('abas na ordem canônica, por permissão; cabeçalho sem dado pessoal', async () => {
    const r = corpo<RH.MinhaAreaResposta>(await chamar('func', 'GET', '/minha-area'));
    expect(r.vinculo).toEqual({ ok: true });
    expect(r.abas.map((a) => a.id)).toEqual(['inicio', 'ferias', 'solicitacoes', 'brindes', 'vacinas']);
    expect(r.cabecalho).toEqual({
      nome: `${P}Ana Ficticia`,
      cargo: `${P}Cargo`,
      departamento: `${P}Setor`,
      admissao: '2020-01-01',
      temFoto: false,
    });
    const texto = JSON.stringify(r);
    expect(texto).not.toContain(cpfFicticioRh(61));
    expect(texto).not.toContain('@example.com');
    expect(texto).not.toContain('1990-02-01');
    const sem = corpo<RH.MinhaAreaResposta>(await chamar('funcSemBrindes', 'GET', '/minha-area'));
    expect(sem.abas.map((a) => a.id)).toEqual(['inicio', 'ferias', 'solicitacoes', 'vacinas']);
    expect(sem.dados.brindes).toBeUndefined();
    expect(sem.dados.solicitacoes?.podeCriar).toBe(false);
  });

  it('Início: pontos (total − reservado), histórico, elogios e próximas pendências de 60 dias com os dias', async () => {
    await db().execute(
      sql`INSERT INTO rh_employee_compliments (employee_id, message, compliment_from) VALUES (${ana}, 'Elogio fictício', 'Colega fictício')`,
    );
    const dia = hoje();
    await db()
      .execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days) VALUES
      (${ana}, 'outro', ${`${P}Vence em 10`}, DATE_ADD(${dia}, INTERVAL 10 DAY), 30),
      (${ana}, 'outro', ${`${P}Vence em 61`}, DATE_ADD(${dia}, INTERVAL 61 DAY), 30),
      (${ana}, 'outro', ${`${P}Venceu`}, DATE_SUB(${dia}, INTERVAL 1 DAY), 30)`);
    const r = corpo<RH.MinhaAreaResposta>(await chamar('func', 'GET', '/minha-area'));
    const i = r.dados.inicio!;
    expect(i.pontos).toEqual({ total: 12, reservado: 0, disponivel: 12 });
    expect(i.historico.map((h) => h.pontos).sort()).toEqual([-3, 10, 5].sort());
    expect(i.elogios).toEqual([expect.objectContaining({ de: 'Colega fictício', texto: 'Elogio fictício' })]);
    expect(i.proximasPendencias).toEqual([
      expect.objectContaining({ titulo: `${P}Vence em 10`, tipo: 'outro', dias: 10 }),
    ]);
    // O cartão "Pendências" (parte c, junção): sempre presente; sem as chaves de
    // comunicados e pesquisas, as parcelas são 0 (V/my/index.php:67-73).
    expect(i.pendenciasDoPortal).toEqual({ comunicados: 0, pesquisas: 0 });
  });
});

// ---------------------------------------------------------------------------
// Solicitações (RHD22-RHD28; XR304-XR306)
// ---------------------------------------------------------------------------

describe('solicitações', () => {
  it('criar: tetos em caracteres, tipo fechado, assunto obrigatório; nada gravado na recusa', async () => {
    const pedir = (c: unknown) => chamar('func', 'POST', '/solicitacoes', c);
    const vazio = await pedir({ tipo: 'outro', assunto: '   ' });
    expect(vazio.statusCode).toBe(422);
    expect(corpo(vazio).mensagem).toBe(D.informeAssunto);
    const ferias = await pedir({ tipo: 'ferias', assunto: `${P}x` });
    expect(ferias.statusCode).toBe(422);
    expect(corpo(ferias).mensagem).toBe(RH.MENSAGENS_RH.valorInvalido('Tipo'));
    const longo = await pedir({ tipo: 'outro', assunto: `${P}${'a'.repeat(200)}` });
    expect(longo.statusCode).toBe(422);
    expect(corpo(longo).mensagem).toBe(APP.tetoTexto(200));
    expect(corpo<{ campos: string[] }>(longo).campos).toEqual(['assunto']);
    const texto = await pedir({ tipo: 'outro', assunto: `${P}t`, corpo: 'b'.repeat(4001) });
    expect(texto.statusCode).toBe(422);
    const extra = await pedir({ tipo: 'outro', assunto: `${P}t`, requested_by: 1 });
    expect(extra.statusCode).toBe(422);
    expect(await q(sql`SELECT id FROM rh_requests WHERE employee_id = ${ana}`)).toEqual([]);
  });

  it('criar: grava pendente, audita só o id e avisa quem responde (título cortado pela U6), sem e-mail', async () => {
    const assunto = `${P}${'Á'.repeat(200 - P.length)}`;
    const filaAntes = Number((await q(sql`SELECT COUNT(*) AS n FROM mail_queue`))[0]!.n);
    const r = await chamar('func', 'POST', '/solicitacoes', { tipo: 'declaracao', assunto, corpo: '' });
    expect(r.statusCode, r.body).toBe(200);
    expect(corpo(r).mensagem).toBe(D.solicitacaoEnviada);
    const id = Number(corpo(r).id);
    const [s] = await q(
      sql`SELECT employee_id, type, vacation_id, subject, body, requested_by, status FROM rh_requests WHERE id = ${id}`,
    );
    expect(s).toEqual({
      employee_id: ana,
      type: 'declaracao',
      vacation_id: null,
      subject: assunto,
      body: null,
      requested_by: usuarios.get('func'),
      status: 'pendente',
    });
    const avisos = await q(
      sql`SELECT user_id, title, message, link, type FROM notifications WHERE message = ${`${P}Ana Ficticia abriu uma solicitação.`}`,
    );
    const destinatarios = avisos.map((a) => Number(a.user_id));
    expect(destinatarios).toContain(usuarios.get('rh'));
    expect(destinatarios).toContain(usuarios.get('admin'));
    expect(destinatarios).not.toContain(usuarios.get('func'));
    const titulo = String(avisos[0]!.title);
    expect([...titulo]).toHaveLength(190);
    expect(titulo.endsWith('…')).toBe(true);
    expect(avisos[0]!.link).toBe(RH.LINKS_AVISOS_RH_D.solicitacoesPendentes);
    expect(avisos[0]!.type).toBe('info');
    expect(Number((await q(sql`SELECT COUNT(*) AS n FROM mail_queue`))[0]!.n)).toBe(filaAntes);
    const [a] = await q(
      sql`SELECT action, entity, entity_id, details FROM audit_log WHERE entity = 'requests' AND entity_id = ${String(id)} AND action = 'create'`,
    );
    expect(a).toEqual({ action: 'create', entity: 'requests', entity_id: String(id), details: null });
  });

  it('lista: quem responde vê todas, os demais só as próprias; filtro fora da lista não acha nada', async () => {
    await chamar('func2', 'POST', '/solicitacoes', { tipo: 'outro', assunto: `${P}da Bia` });
    const todas = corpo<RH.ListaSolicitacoesResposta>(await chamar('rh', 'GET', '/solicitacoes'));
    expect(todas.podeResponder).toBe(true);
    const nomes = new Set(todas.itens.map((i) => i.funcionario.nome));
    expect(nomes.has(`${P}Ana Ficticia`) && nomes.has(`${P}Bia Ficticia`)).toBe(true);
    const so = corpo<RH.ListaSolicitacoesResposta>(await chamar('func', 'GET', '/solicitacoes'));
    expect(so.podeResponder).toBe(false);
    expect(so.itens.every((i) => i.funcionario.id === ana)).toBe(true);
    const lixo = corpo<RH.ListaSolicitacoesResposta>(await chamar('rh', 'GET', '/solicitacoes?status=xyz'));
    expect(lixo.itens).toEqual([]);
    const tipo = corpo<RH.ListaSolicitacoesResposta>(
      await chamar('rh', 'GET', '/solicitacoes?tipo=declaracao'),
    );
    expect(tipo.itens.every((i) => i.tipo === 'declaracao')).toBe(true);
  });

  it('responder: 404, 422, a resposta única (XR304) e o aviso ao solicitante', async () => {
    const [s] = await q(sql`SELECT id FROM rh_requests WHERE subject = ${`${P}da Bia`}`);
    const id = Number(s!.id);
    expect(
      (await chamar('rh', 'POST', `/solicitacoes/${NADA}/resposta`, { status: 'aprovada' })).statusCode,
    ).toBe(404);
    const ruim = await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, { status: 'pendente' });
    expect(ruim.statusCode).toBe(422);
    expect(corpo(ruim).mensagem).toBe(RH.MENSAGENS_RH.valorInvalido('Status'));
    const longa = await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, {
      status: 'aprovada',
      resposta: 'r'.repeat(2001),
    });
    expect(longa.statusCode).toBe(422);
    const analise = await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, { status: 'em_analise' });
    expect(analise.statusCode, analise.body).toBe(200);
    expect(corpo(analise).mensagem).toBe('Solicitação em análise.');
    // em análise não volta a em análise (XR304)
    expect(
      (await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, { status: 'em_analise' })).statusCode,
    ).toBe(409);
    const ok = await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, {
      status: 'aprovada',
      resposta: 'Resposta fictícia',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const de_novo = await chamar('rh', 'POST', `/solicitacoes/${id}/resposta`, { status: 'rejeitada' });
    expect(de_novo.statusCode).toBe(409);
    expect(corpo(de_novo).mensagem).toBe(APP.jaRespondida);
    const [g] = await q(sql`SELECT status, response, responded_by FROM rh_requests WHERE id = ${id}`);
    expect(g).toEqual({
      status: 'aprovada',
      response: 'Resposta fictícia',
      responded_by: usuarios.get('rh'),
    });
    const avisos = await q(
      sql`SELECT title, message, link, type FROM notifications WHERE user_id = ${usuarios.get('func2')!} ORDER BY id`,
    );
    expect(avisos).toEqual([
      {
        title: `Solicitação em análise: ${P}da Bia`,
        message: D.respostaPadraoSolicitacao,
        link: RH.LINKS_AVISOS_RH_D.minhasSolicitacoes,
        type: 'info',
      },
      {
        title: `Solicitação aprovada: ${P}da Bia`,
        message: 'Resposta fictícia',
        link: RH.LINKS_AVISOS_RH_D.minhasSolicitacoes,
        type: 'success',
      },
    ]);
  });

  it('férias pela Minha Área e a resposta na tela Solicitações decide as férias (serviço da parte b)', async () => {
    const pedido = await chamar('func', 'POST', '/minha-area/ferias', {
      start_date: '2099-03-02',
      end_date: '2099-03-11',
      sold_days: 0,
      notes: '',
    });
    expect(pedido.statusCode, pedido.body).toBe(200);
    const { idFerias, idSolicitacao } = corpo<{ idFerias: number; idSolicitacao: number }>(pedido);
    expect(await q(sql`SELECT status FROM rh_vacations WHERE id = ${idFerias}`)).toEqual([
      { status: 'solicitada' },
    ]);
    // O aviso aos responsáveis do pedido de férias é o desta parte (DR301).
    expect(
      (
        await q(
          sql`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ${usuarios.get('rh')!} AND message = ${`${P}Ana Ficticia abriu uma solicitação.`}`,
        )
      )[0]!.n,
    ).toBe(2);
    const r = await chamar('rh', 'POST', `/solicitacoes/${idSolicitacao}/resposta`, {
      status: 'aprovada',
      resposta: '',
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(await q(sql`SELECT status FROM rh_vacations WHERE id = ${idFerias}`)).toEqual([
      { status: 'aprovada' },
    ]);
    expect(await q(sql`SELECT status, response FROM rh_requests WHERE id = ${idSolicitacao}`)).toEqual([
      { status: 'aprovada', response: null },
    ]);
    // O bloco na agenda (XR110) e o aviso das férias ao funcionário (Vacation::decide).
    expect(
      await q(sql`SELECT title FROM rh_schedules WHERE title LIKE ${RH.likeDoBlocoDeFerias(idFerias)}`),
    ).toHaveLength(1);
    expect(
      await q(
        sql`SELECT link FROM notifications WHERE user_id = ${usuarios.get('func')!} AND link = 'index.php?m=rh&page=my#ferias'`,
      ),
    ).toHaveLength(1);
    // A Minha Área mostra as férias e a solicitação com a linha das férias.
    const m = corpo<RH.MinhaAreaResposta>(await chamar('func', 'GET', '/minha-area'));
    expect(m.dados.ferias!.lista[0]).toEqual(
      expect.objectContaining({ id: idFerias, status: 'aprovada', decididoPor: 'Pessoa rh' }),
    );
    const linha = m.dados.solicitacoes!.lista.find((s) => s.id === idSolicitacao);
    expect(linha?.ferias).toEqual({ inicio: '2099-03-02', fim: '2099-03-11', dias: 10, status: 'aprovada' });
  });
});

// ---------------------------------------------------------------------------
// Brindes (RHD29-RHD37)
// ---------------------------------------------------------------------------

describe('brindes', () => {
  let caneca = 0;
  let camisa = 0;

  const arquivosDe = (sub: string) => {
    const p = pastaDoRh(amb.deps.config, sub);
    return p && existsSync(p) ? readdirSync(p).filter((n) => !n.startsWith('.')) : [];
  };

  it('formulário: nome e custo, tetos, imagem só JPEG/PNG de verdade (XR315)', async () => {
    const nada = await enviar('rh', 'POST', '/brindes', { nome: '', custo: '10' });
    expect(nada.statusCode).toBe(422);
    expect(corpo(nada).mensagem).toBe(D.nomeECusto);
    expect((await enviar('rh', 'POST', '/brindes', { nome: `${P}x`, custo: '0' })).statusCode).toBe(422);
    expect(
      (await enviar('rh', 'POST', '/brindes', { nome: `${P}${'n'.repeat(150)}`, custo: '5' })).statusCode,
    ).toBe(422);
    // XR321: acima do teto das colunas inteiras (points_cost INT UNSIGNED, stock INT), 422 e nada gravado.
    expect(
      (await enviar('rh', 'POST', '/brindes', { nome: `${P}Teto`, custo: '4294967296' })).statusCode,
    ).toBe(422);
    expect(
      (await enviar('rh', 'POST', '/brindes', { nome: `${P}Teto`, custo: '5', estoque: '2147483648' }))
        .statusCode,
    ).toBe(422);
    const falso = await enviar(
      'rh',
      'POST',
      '/brindes',
      { nome: `${P}Falso`, custo: '5' },
      {
        imagem: { nome: 'img.jpg', tipo: 'image/jpeg', bytes: PNG_1PX },
      },
    );
    expect(falso.statusCode).toBe(422);
    expect(corpo(falso).mensagem).toMatch(/^Imagem: /);
    const gif = await enviar(
      'rh',
      'POST',
      '/brindes',
      { nome: `${P}Gif`, custo: '5' },
      {
        imagem: { nome: 'img.gif', tipo: 'image/gif', bytes: Buffer.from('GIF89a') },
      },
    );
    expect(gif.statusCode).toBe(422);
    expect(
      await q(sql`SELECT id FROM rh_rewards WHERE name IN (${`${P}Falso`}, ${`${P}Gif`}, ${`${P}Teto`})`),
    ).toEqual([]);
    expect(arquivosDe('rewards')).toEqual([]);
  });

  it('cadastrar com imagem na subpasta pública; estoque negativo vira 0; a imagem sai com validadores (carga1-02)', async () => {
    const r = await enviar(
      'rh',
      'POST',
      '/brindes',
      { nome: `${P}Caneca`, custo: '10', estoque: '2', ativo: '1', descricao: 'Caneca fictícia' },
      {
        imagem: { nome: 'caneca.png', tipo: 'image/png', bytes: PNG_1PX },
      },
    );
    expect(r.statusCode, r.body).toBe(200);
    caneca = Number(corpo(r).id);
    const [b] = await q(
      sql`SELECT name, points_cost, stock, active, image_path, created_by FROM rh_rewards WHERE id = ${caneca}`,
    );
    expect(b).toEqual(
      expect.objectContaining({
        name: `${P}Caneca`,
        points_cost: 10,
        stock: 2,
        active: 1,
        created_by: usuarios.get('rh'),
      }),
    );
    expect(String(b!.image_path)).toMatch(/^uploads\/rewards\/[0-9a-f]{32}_\d+\.png$/);
    expect(arquivosDe('rewards')).toHaveLength(1);
    const img = await chamar('func', 'GET', `/brindes/${caneca}/imagem`);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    // carga1-02: imagem do catálogo (sem dado pessoal) revalida com ETag/Last-Modified; 304 sem corpo.
    expect(img.headers['cache-control']).toBe('private, no-cache');
    const etag = String(img.headers['etag']);
    expect(etag).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
    expect(img.headers['last-modified']).toBeTruthy();
    const deNovo = await amb.app.inject({
      method: 'GET',
      url: `${RHAPI}/brindes/${caneca}/imagem`,
      ...comSessao(sessoes.get('func')!, { 'if-none-match': etag }),
    });
    expect(deNovo.statusCode).toBe(304);
    expect(deNovo.rawPayload.length).toBe(0);
    expect(deNovo.headers['cache-control']).toBe('private, no-cache');
    const porData = await amb.app.inject({
      method: 'GET',
      url: `${RHAPI}/brindes/${caneca}/imagem`,
      ...comSessao(sessoes.get('func')!, { 'if-modified-since': String(img.headers['last-modified']) }),
    });
    expect(porData.statusCode).toBe(304);
    const outra = await amb.app.inject({
      method: 'GET',
      url: `${RHAPI}/brindes/${caneca}/imagem`,
      ...comSessao(sessoes.get('func')!, { 'if-none-match': '"0-0"' }),
    });
    expect(outra.statusCode).toBe(200);
    expect(outra.rawPayload.length).toBe(PNG_1PX.length);
    // O resto da API continua no-store (a foto da pessoa e as listas).
    expect((await chamar('func', 'GET', '/minha-area/foto')).headers['cache-control']).toBe('no-store');
    expect((await chamar('rh', 'GET', '/brindes')).headers['cache-control']).toBe('no-store');
    const r2 = await enviar('rh', 'POST', '/brindes', {
      nome: `${P}Camisa`,
      custo: '100',
      estoque: '-3',
      ativo: '1',
    });
    expect(r2.statusCode, r2.body).toBe(200);
    camisa = Number(corpo(r2).id);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${camisa}`)).toEqual([{ stock: 0 }]);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE entity = 'rewards' AND entity_id = ${String(caneca)} AND action = 'create'`,
    );
    expect(a).toEqual({ details: null });
  });

  it('editar: imagem nova troca a antiga (apagada depois de gravar); remover a imagem; 404', async () => {
    expect((await enviar('rh', 'PUT', `/brindes/${NADA}`, { nome: `${P}x`, custo: '1' })).statusCode).toBe(
      404,
    );
    const antes = arquivosDe('rewards');
    const r = await enviar(
      'rh',
      'PUT',
      `/brindes/${caneca}`,
      { nome: `${P}Caneca`, custo: '10', estoque: '2', ativo: '1' },
      {
        imagem: { nome: 'nova.png', tipo: 'image/png', bytes: PNG_1PX },
      },
    );
    expect(r.statusCode, r.body).toBe(200);
    const depois = arquivosDe('rewards');
    expect(depois).toHaveLength(1);
    expect(depois[0]).not.toBe(antes[0]);
    const r2 = await enviar('rh', 'PUT', `/brindes/${caneca}`, {
      nome: `${P}Caneca`,
      custo: '10',
      estoque: '2',
      ativo: '1',
      removerImagem: '1',
    });
    expect(r2.statusCode).toBe(200);
    expect(await q(sql`SELECT image_path FROM rh_rewards WHERE id = ${caneca}`)).toEqual([
      { image_path: null },
    ]);
    expect(arquivosDe('rewards')).toEqual([]);
    const e = corpo<RH.BrindeParaEditar>(await chamar('rh', 'GET', `/brindes/${caneca}`));
    expect(e).toEqual({
      id: caneca,
      nome: `${P}Caneca`,
      descricao: null,
      custo: 10,
      estoque: 2,
      ativo: true,
      temImagem: false,
    });
  });

  it('catálogo do portal: ativos com estoque disponível; esgotado some', async () => {
    const m = corpo<RH.MinhaAreaResposta>(await chamar('func', 'GET', '/minha-area'));
    const ids = m.dados.brindes!.catalogo.map((c) => c.id);
    expect(ids).toContain(caneca);
    expect(ids).not.toContain(camisa);
    expect(m.dados.brindes!.catalogo.find((c) => c.id === caneca)).toEqual(
      expect.objectContaining({ custo: 10, estoque: 2, disponivel: 2 }),
    );
  });

  it('resgatar: recusas com os textos do PHP; grava pendente, reserva os pontos, avisa quem responde', async () => {
    expect((await chamar('semvinc', 'POST', `/brindes/${caneca}/resgate`, {})).statusCode).toBe(403);
    const extra = await chamar('func', 'POST', `/brindes/${caneca}/resgate`, { notes: 'x' });
    expect(extra.statusCode).toBe(422); // XR318
    expect((await chamar('func', 'POST', `/brindes/${NADA}/resgate`, {})).statusCode).toBe(404);
    const esg = await chamar('func', 'POST', `/brindes/${camisa}/resgate`, {});
    expect(esg.statusCode).toBe(409);
    expect(corpo(esg).mensagem).toBe(D.esgotado);
    // Ana tem 12 pontos; a Bia, nenhum.
    const caro = await chamar('func2', 'POST', `/brindes/${caneca}/resgate`, {});
    expect(caro.statusCode).toBe(409);
    expect(corpo(caro).mensagem).toBe(RH.saldoInsuficiente(0, 10));
    const ok = await chamar('func', 'POST', `/brindes/${caneca}/resgate`, {});
    expect(ok.statusCode, ok.body).toBe(200);
    expect(corpo(ok).mensagem).toBe(RH.resgateSolicitado(10));
    const id = Number(corpo(ok).id);
    expect(
      await q(
        sql`SELECT reward_id, employee_id, points_spent, status, notes FROM rh_reward_redemptions WHERE id = ${id}`,
      ),
    ).toEqual([{ reward_id: caneca, employee_id: ana, points_spent: 10, status: 'pendente', notes: null }]);
    const m = corpo<RH.MinhaAreaResposta>(await chamar('func', 'GET', '/minha-area'));
    expect(m.dados.brindes!.pontos).toEqual({ total: 12, reservado: 10, disponivel: 2 });
    expect(m.dados.brindes!.catalogo.find((c) => c.id === caneca)?.disponivel).toBe(1);
    // Saldo insuficiente pelo reservado.
    const sem = await chamar('func', 'POST', `/brindes/${caneca}/resgate`, {});
    expect(sem.statusCode).toBe(409);
    expect(corpo(sem).mensagem).toBe(RH.saldoInsuficiente(2, 10));
    const avisos = await q(
      sql`SELECT user_id, title, message, link FROM notifications WHERE title = ${`Resgate de brinde: ${P}Caneca`}`,
    );
    expect(avisos.map((a) => Number(a.user_id))).toContain(usuarios.get('rh'));
    expect(avisos[0]!.message).toBe(RH.mensagemResgate(`${P}Ana Ficticia`, `${P}Caneca`, 10));
    expect(avisos[0]!.link).toBe(RH.LINKS_AVISOS_RH_D.resgatesPendentes);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE entity = 'reward_redemptions' AND entity_id = ${String(id)} AND action = 'redeem'`,
    );
    expect(JSON.parse(String(a!.details))).toEqual({ new: { reward_id: caneca, points: 10 } });
  });

  it('responder: transições, pontos negativos e estoque; devolução; ação inválida 409; aviso ao funcionário', async () => {
    const [red] = await q(
      sql`SELECT id FROM rh_reward_redemptions WHERE employee_id = ${ana} AND status = 'pendente'`,
    );
    const id = Number(red!.id);
    expect(
      (await chamar('rh', 'POST', `/brindes/resgates/${NADA}/resposta`, { acao: 'aprovar' })).statusCode,
    ).toBe(404);
    expect(
      (await chamar('rh', 'POST', `/brindes/resgates/${id}/resposta`, { acao: 'apagar' })).statusCode,
    ).toBe(422);
    const ent = await chamar('rh', 'POST', `/brindes/resgates/${id}/resposta`, { acao: 'entregar' });
    expect(ent.statusCode).toBe(409);
    expect(corpo(ent).mensagem).toBe(D.acaoInvalida);
    const apr = await chamar('rh', 'POST', `/brindes/resgates/${id}/resposta`, {
      acao: 'aprovar',
      resposta: '',
    });
    expect(apr.statusCode, apr.body).toBe(200);
    const [g] = await q(sql`SELECT status, score_id, response FROM rh_reward_redemptions WHERE id = ${id}`);
    expect(g!.status).toBe('aprovada');
    expect(
      await q(sql`SELECT points, reason, category FROM rh_employee_scores WHERE id = ${Number(g!.score_id)}`),
    ).toEqual([{ points: -10, reason: `Resgate: ${P}Caneca`, category: 'brinde' }]);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${caneca}`)).toEqual([{ stock: 1 }]);
    const can = await chamar('rh', 'POST', `/brindes/resgates/${id}/resposta`, {
      acao: 'cancelar',
      resposta: 'Sem retirada',
    });
    expect(can.statusCode).toBe(200);
    expect(
      await q(sql`SELECT status, score_id, response FROM rh_reward_redemptions WHERE id = ${id}`),
    ).toEqual([{ status: 'cancelada', score_id: null, response: 'Sem retirada' }]);
    expect(await q(sql`SELECT id FROM rh_employee_scores WHERE id = ${Number(g!.score_id)}`)).toEqual([]);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${caneca}`)).toEqual([{ stock: 2 }]);
    const avisos = await q(
      sql`SELECT title, message, type FROM notifications WHERE user_id = ${usuarios.get('func')!} AND link = ${RH.LINKS_AVISOS_RH_D.meusBrindes} ORDER BY id`,
    );
    expect(avisos).toEqual([
      { title: `Brinde aprovado: ${P}Caneca`, message: 'Seu resgate foi aprovado.', type: 'success' },
      { title: `Brinde cancelado: ${P}Caneca`, message: 'Sem retirada', type: 'warning' },
    ]);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE entity = 'reward_redemptions' AND entity_id = ${String(id)} AND action = 'respond' ORDER BY id DESC LIMIT 1`,
    );
    expect(JSON.parse(String(a!.details))).toEqual({
      old: { status: 'aprovada' },
      new: { status: 'cancelada' },
    });
  });

  it('aprovar sem estoque: 409 com o texto certo (XR302/PDR304) e nada gravado', async () => {
    await db().execute(
      sql`INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status) VALUES (${camisa}, ${ana}, 1, 'pendente')`,
    );
    const [red] = await q(sql`SELECT id FROM rh_reward_redemptions WHERE reward_id = ${camisa}`);
    const pontos = Number(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${ana}`))[0]!.n,
    );
    const r = await chamar('rh', 'POST', `/brindes/resgates/${Number(red!.id)}/resposta`, {
      acao: 'aprovar',
    });
    expect(r.statusCode).toBe(409);
    expect(corpo(r).mensagem).toBe(D.semEstoqueParaAprovar);
    expect(await q(sql`SELECT status FROM rh_reward_redemptions WHERE id = ${Number(red!.id)}`)).toEqual([
      { status: 'pendente' },
    ]);
    expect(
      Number((await q(sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${ana}`))[0]!.n),
    ).toBe(pontos);
  });

  it('gestão: resgates e catálogo; excluir com resgates só desativa (auditoria update, DR320); sem, apaga', async () => {
    const g = corpo<RH.GestaoBrindesResposta>(await chamar('rh', 'GET', '/brindes'));
    expect(g.pode).toEqual({ responder: true, criar: true, editar: true, excluir: true, minhaArea: true });
    expect(g.resgates.some((r) => r.brindeId === caneca)).toBe(true);
    expect(g.brindes.find((b) => b.id === caneca)).toEqual(
      expect.objectContaining({ resgatados: 0, pendentes: 0, ativo: true }),
    );
    expect((await chamar('rh', 'GET', '/brindes?status=lixo')).statusCode).toBe(200);
    expect(
      corpo<RH.GestaoBrindesResposta>(await chamar('rh', 'GET', '/brindes?status=lixo')).resgates,
    ).toEqual([]);
    expect((await chamar('rh', 'DELETE', `/brindes/${NADA}`)).statusCode).toBe(404);
    const d1 = await chamar('rh', 'DELETE', `/brindes/${caneca}`);
    expect(d1.statusCode).toBe(200);
    expect(corpo(d1)).toEqual({ mensagem: D.brindeDesativado, tipo: 'aviso', desativado: true });
    expect(await q(sql`SELECT active FROM rh_rewards WHERE id = ${caneca}`)).toEqual([{ active: 0 }]);
    const [a] = await q(
      sql`SELECT action, details FROM audit_log WHERE entity = 'rewards' AND entity_id = ${String(caneca)} ORDER BY id DESC LIMIT 1`,
    );
    expect(a!.action).toBe('update');
    expect(JSON.parse(String(a!.details))).toEqual({ new: { active: 0 } });
    const r = await enviar(
      'rh',
      'POST',
      '/brindes',
      { nome: `${P}Sem resgate`, custo: '3', ativo: '1' },
      {
        imagem: { nome: 's.png', tipo: 'image/png', bytes: PNG_1PX },
      },
    );
    const id = Number(corpo(r).id);
    expect(arquivosDe('rewards')).toHaveLength(1);
    const d2 = await chamar('rh', 'DELETE', `/brindes/${id}`);
    expect(corpo(d2).mensagem).toBe(D.brindeExcluido);
    expect(await q(sql`SELECT id FROM rh_rewards WHERE id = ${id}`)).toEqual([]);
    expect(arquivosDe('rewards')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Painel (RHD38-RHD43; DR303, DR308, XR311)
// ---------------------------------------------------------------------------

describe('painel', () => {
  const redis = () => amb.deps.redis;

  it('blocos por permissão; sem vaccines.view o bloco de vacinas nem é calculado (sem chave no Redis)', async () => {
    await esquecerPainel(redis());
    const v = corpo<RH.PainelResposta>(await chamar('visual', 'GET', '/painel'));
    expect(Object.keys(v.blocos)).toEqual([
      'contagem_por_status',
      'vencidos',
      'vagas_abertas',
      'por_departamento',
      'por_contrato',
      'vencimentos_por_mes',
      'proximos_vencimentos',
      'compromissos_hoje',
      'aniversariantes',
      'admissoes_30_dias',
      'notificacoes_nao_lidas',
      'candidatos_por_status',
    ]);
    expect(v.links).toEqual({
      funcionarios: false,
      vencimentos: false,
      agenda: false,
      vacinas: false,
      aniversariantes: false,
    });
    expect(await redis().get(chaveDoBlocoDoPainel('vacinas'))).toBeNull();
    expect(await redis().get(chavePainel())).not.toBeNull();
    const r = corpo<RH.PainelResposta>(await chamar('rh', 'GET', '/painel'));
    expect(Object.keys(r.blocos)).toContain('vacinas');
    expect(Object.keys(r.blocos)).toContain('validacoes_vacina');
    expect(await redis().get(chaveDoBlocoDoPainel('vacinas'))).not.toBeNull();
    // Os 6 meses do gráfico começam no mês de hoje.
    const meses = r.blocos.vencimentos_por_mes!;
    expect(meses).toHaveLength(6);
    expect(meses[0]!.mes).toBe(hoje().slice(0, 7));
    expect(meses[0]!.rotulo).toBe(RH.rotuloMesCurto(hoje().slice(0, 7)));
  });

  it('cache de 5 min: o comum não muda até esquecerPainel, que apaga as duas chaves; não lidas sempre frescas', async () => {
    await esquecerPainel(redis());
    const a = corpo<RH.PainelResposta>(await chamar('rh', 'GET', '/painel'));
    const novo = await funcionario('Davi Ficticio', 64);
    await db().execute(
      sql`INSERT INTO notifications (user_id, module, type, title, message) VALUES (${usuarios.get('rh')!}, 'rh', 'info', ${`${P}aviso`}, 'x')`,
    );
    const b = corpo<RH.PainelResposta>(await chamar('rh', 'GET', '/painel'));
    expect(b.blocos.contagem_por_status).toEqual(a.blocos.contagem_por_status);
    expect(b.blocos.notificacoes_nao_lidas).toBe(a.blocos.notificacoes_nao_lidas! + 1);
    await esquecerPainel(redis());
    expect(await redis().get(chavePainel())).toBeNull();
    expect(await redis().get(chaveDoBlocoDoPainel('vacinas'))).toBeNull();
    const c = corpo<RH.PainelResposta>(await chamar('rh', 'GET', '/painel'));
    expect(c.blocos.contagem_por_status!.ativo).toBe(a.blocos.contagem_por_status!.ativo + 1);
    await db().execute(sql`DELETE FROM rh_employees WHERE id = ${novo}`);
    await esquecerPainel(redis());
  });

  it('carga1-vc-01: com as vagas das leituras pesadas lotadas, o painel abre (200) e só o bloco de vacinas vem indisponível, fora do cache', async () => {
    await esquecerPainel(amb.deps.redis);
    let abrir!: () => void;
    const segura = new Promise<void>((r) => (abrir = r));
    const ocupantes = Array.from({ length: VAGAS_LEITURA_PESADA_RH + NA_FILA_LEITURA_PESADA_RH }, () =>
      comVagaDeLeituraPesadaRh(() => segura),
    );
    await new Promise((r) => setTimeout(r, 20));
    const r = await chamar('rh', 'GET', '/painel');
    expect(r.statusCode, r.body.slice(0, 120)).toBe(200);
    expect(r.headers['retry-after']).toBeUndefined();
    const lotado = RH.PainelResposta.parse(corpo(r));
    // Indisponível agora (null), não "sem a chave" (ausente): a tela mostra o cartão com "Tentar de novo".
    expect(lotado.blocos.vacinas).toBeNull();
    // Os outros blocos saem inteiros: os comuns, os gráficos, os vencimentos e o que é por usuário.
    expect(lotado.blocos.contagem_por_status).toBeDefined();
    expect(lotado.blocos.vencidos).toEqual(expect.any(Number));
    expect(lotado.blocos.vencimentos_por_mes).toHaveLength(6);
    expect(lotado.blocos.proximos_vencimentos).toBeDefined();
    expect(lotado.blocos.compromissos_hoje).toBeDefined();
    expect(lotado.blocos.validacoes_vacina).toEqual(expect.any(Number));
    expect(lotado.blocos.notificacoes_nao_lidas).toEqual(expect.any(Number));
    // O "indisponível" não vai ao cache: o próximo painel com vaga calcula de verdade.
    expect(await redis().get(chaveDoBlocoDoPainel('vacinas'))).toBeNull();
    // Sem vaccines.view o bloco nem é calculado nem aparece.
    const vis = await chamar('visual', 'GET', '/painel');
    expect(vis.statusCode).toBe(200);
    expect(Object.keys(corpo<RH.PainelResposta>(vis).blocos)).not.toContain('vacinas');
    abrir();
    await Promise.all(ocupantes);
    const depois = await chamar('rh', 'GET', '/painel');
    expect(depois.statusCode).toBe(200);
    expect(corpo<RH.PainelResposta>(depois).blocos.vacinas).toEqual(
      expect.objectContaining({ vencida: expect.any(Number) }),
    );
    expect(await redis().get(chaveDoBlocoDoPainel('vacinas'))).not.toBeNull();
  });

  it('o valor do cache só tem o que a tela mostra: nenhum CPF, e-mail ou nascimento', async () => {
    const dia = hoje();
    await db().execute(
      sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days) VALUES (${bia}, 'outro', ${`${P}Painel`}, DATE_ADD(${dia}, INTERVAL 3 DAY), 30)`,
    );
    await esquecerPainel(redis());
    await chamar('rh', 'GET', '/painel');
    const valor = String(await redis().get(chavePainel()));
    expect(valor).toContain(`${P}Bia Ficticia`);
    for (const n of [61, 62, 63]) expect(valor).not.toContain(cpfFicticioRh(n));
    expect(valor).not.toContain('@example.com');
    expect(valor).not.toContain('1990-02-01');
    // As chaves só existem sob o prefixo deste ambiente (o keyPrefix da instalação).
    const prefixo = amb.deps.config.REDIS_PREFIX;
    expect((await redis().keys(`${prefixo}rh:painel:*`)).length).toBeGreaterThan(0);
    await esquecerPainel(redis());
  });

  // parte (c): início — os blocos da parte (c) no painel (docs/porte-rh-parte-d.md §12.2)
  it('denuncias_abertas: só com complaints.view, sempre fresco, fora do Redis e sem rastro de quem viu; sem a chave, nem calcula', async () => {
    const prefixo = amb.deps.config.REDIS_PREFIX;
    await esquecerPainel(redis());
    // Sem complaints.view: o bloco não vem e a contagem (Complaint::openCount) nem roda.
    contagemDeDenuncias.chamadas = 0;
    for (const quem of ['visual', 'rh']) {
      const sem = corpo<RH.PainelResposta>(await chamar(quem, 'GET', '/painel'));
      expect(sem.blocos).not.toHaveProperty('denuncias_abertas');
    }
    expect(contagemDeDenuncias.chamadas).toBe(0);

    const uid = usuarios.get('comissao')!;
    const auditoria = async () =>
      Number((await q(sql`SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ${uid}`))[0]!.n);
    const auditoriaAntes = await auditoria();
    const logsAntes = logs.length;
    const protocolo = `${P}PAINEL01`;
    try {
      const a = corpo<RH.PainelResposta>(await chamar('comissao', 'GET', '/painel'));
      expect(a.blocos.denuncias_abertas).toEqual(expect.any(Number));
      expect(contagemDeDenuncias.chamadas).toBe(1);
      // Uma denúncia nova aparece no pedido seguinte: nunca vem do cache.
      await db().execute(sql`
        INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
        VALUES (${protocolo}, ${'0'.repeat(64)}, 'outro', 'Assunto fictício', 'Relato fictício', 'nova',
                DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'), DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`);
      const b = corpo<RH.PainelResposta>(await chamar('comissao', 'GET', '/painel'));
      expect(b.blocos.denuncias_abertas).toBe(a.blocos.denuncias_abertas! + 1);
      expect(contagemDeDenuncias.chamadas).toBe(2);
      // Nem chave própria nem dentro do valor comum (que existe e tem os blocos comuns da c).
      expect(await redis().get(chaveDoBlocoDoPainel('denuncias_abertas'))).toBeNull();
      const comum = JSON.parse(String(await redis().get(chavePainel()))) as Record<string, unknown>;
      expect(comum).toHaveProperty('vagas_abertas');
      expect(comum).not.toHaveProperty('denuncias_abertas');
      const chaves = await redis().keys(`${prefixo}*`);
      for (const k of chaves) expect(k).not.toMatch(/denunc|complaint/i);
      for (const k of chaves.filter((c) => c.startsWith(`${prefixo}rh:painel:`))) {
        expect(String(await redis().get(k.slice(prefixo.length)))).not.toMatch(/denunc/i);
      }
      // Sem rastro de quem viu: nenhuma auditoria da pessoa e nenhum log sobre as denúncias.
      expect(await auditoria()).toBe(auditoriaAntes);
      expect(logs.slice(logsAntes).join('')).not.toMatch(/denunc|complaint/i);
    } finally {
      await db().execute(sql`DELETE FROM rh_complaints WHERE protocol = ${protocolo}`);
      await esquecerPainel(redis());
    }
  });

  it('aniversariantes: quem nasceu no mês entra com nome e dia; o valor do cache não tem o ano nem a data de nascimento', async () => {
    const nascimento = `1977-${hoje().slice(5, 7)}-01`;
    const nome = `${P}Elis Ficticia`;
    const elis = await funcionario('Elis Ficticia', 65, { birth_date: nascimento });
    try {
      await esquecerPainel(redis());
      const r = corpo<RH.PainelResposta>(await chamar('visual', 'GET', '/painel'));
      const esperado = { nome, dia: 1, departamento: `${P}Setor` };
      expect(r.blocos.aniversariantes!.find((x) => x.nome === nome)).toEqual(esperado);
      const bruto = String(await redis().get(chavePainel()));
      const valor = JSON.parse(bruto) as { aniversariantes: Record<string, unknown>[] };
      expect(valor.aniversariantes.find((x) => x.nome === nome)).toEqual(esperado);
      for (const x of valor.aniversariantes)
        expect(Object.keys(x).sort()).toEqual(['departamento', 'dia', 'nome']);
      expect(bruto).not.toContain('1977');
      expect(bruto).not.toContain(nascimento);
    } finally {
      await db().execute(sql`DELETE FROM rh_employees WHERE id = ${elis}`);
      await esquecerPainel(redis());
    }
  });
  // parte (c): fim
});

// ---------------------------------------------------------------------------
// Busca (RHD44, RHD45; DR309, XR309, XR310, XR322, XR323)
// ---------------------------------------------------------------------------

describe('busca', () => {
  it('grupos por permissão; JSON sem CPF nem e-mail; CPF só com os 11 dígitos', async () => {
    const r = corpo<RH.BuscaResposta>(await chamar('rh', 'POST', '/busca', { termo: 'Ficticia' }));
    const func = r.grupos.find((g) => g.id === 'funcionarios');
    expect(func?.itens.map((i) => i.titulo)).toEqual(
      expect.arrayContaining([`${P}Ana Ficticia`, `${P}Bia Ficticia`]),
    );
    expect(func?.itens.find((i) => i.titulo === `${P}Ana Ficticia`)).toEqual({
      titulo: `${P}Ana Ficticia`,
      subtitulo: `${P}Cargo · ${P}Setor`,
      url: `/rh/funcionarios/${ana}`,
    });
    const texto = JSON.stringify(r);
    for (const n of [61, 62, 63]) expect(texto).not.toContain(cpfFicticioRh(n));
    expect(texto).not.toMatch(/@example\.com|"cpf"|"email"|"telefone"|"nascimento"/);
    for (const g of r.grupos) for (const i of g.itens) expect(RH.ItemBusca.safeParse(i).success).toBe(true);
    const cpf = corpo<RH.BuscaResposta>(await chamar('rh', 'POST', '/busca', { termo: cpfFicticioRh(61) }));
    expect(cpf.grupos.find((g) => g.id === 'funcionarios')?.itens.map((i) => i.url)).toEqual([
      `/rh/funcionarios/${ana}`,
    ]);
    const parte = corpo<RH.BuscaResposta>(
      await chamar('rh', 'POST', '/busca', { termo: cpfFicticioRh(61).slice(0, 7) }),
    );
    expect(parte.grupos.find((g) => g.id === 'funcionarios')).toBeUndefined();
    const venc = corpo<RH.BuscaResposta>(await chamar('soVenc', 'POST', '/busca', { termo: 'Ficticia' }));
    expect(venc.grupos.map((g) => g.id)).toEqual(['vencimentos']);
  });

  it('tetos: menos de 2, grupos vazios; mais de 100, 422; sem chave de grupo, 403 (XR322)', async () => {
    expect(corpo(await chamar('rh', 'POST', '/busca', { termo: ' a ' }))).toEqual({ grupos: [], termo: 'a' });
    const longo = await chamar('rh', 'POST', '/busca', { termo: 'a'.repeat(101) });
    expect(longo.statusCode).toBe(422);
    expect(corpo(longo).mensagem).toBe(APP.termoDaBusca);
    expect((await chamar('outro', 'POST', '/busca', { termo: 'Ficticia' })).statusCode).toBe(403);
  });

  it('a descrição da agenda conta sem o CID do retorno do atestado (XR323)', async () => {
    await db().execute(sql`INSERT INTO rh_schedules (employee_id, title, description, event_date, event_type)
      VALUES (${ana}, ${RH.MENSAGENS_RH.agendaRetornoTitulo}, 'Fim previsto do atestado médico (3 dia(s)) — CID Z99.9', '2098-01-01', 'compromisso')`);
    const cid = corpo<RH.BuscaResposta>(await chamar('rh', 'POST', '/busca', { termo: 'Z99.9' }));
    expect(cid.grupos.find((g) => g.id === 'agenda')).toBeUndefined();
    const fim = corpo<RH.BuscaResposta>(
      await chamar('rh', 'POST', '/busca', { termo: 'atestado médico (3' }),
    );
    expect(fim.grupos.find((g) => g.id === 'agenda')?.itens.length).toBeGreaterThan(0);
    await db().execute(
      sql`DELETE FROM rh_schedules WHERE employee_id = ${ana} AND event_date = '2098-01-01'`,
    );
  });
});

// ---------------------------------------------------------------------------
// Anonimização (RHD47; DR316, DR322)
// ---------------------------------------------------------------------------

describe('anonimização da parte (d)', () => {
  it('atacante: nada da pessoa sobra nas solicitações, nos resgates nem nos avisos com o nome', async () => {
    const f = await funcionario('Genoveva Quintanilha', 65, { status: 'desligado' });
    const [rw] = await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Camisa`}`);
    await db().execute(sql`INSERT INTO rh_requests (employee_id, type, subject, body, status, response)
      VALUES (${f}, 'outro', 'Pedido de Genoveva Quintanilha', 'Texto de Genoveva', 'aprovada', 'Resposta a Genoveva')`);
    await db()
      .execute(sql`INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status, notes, response)
      VALUES (${Number(rw!.id)}, ${f}, 1, 'cancelada', 'Obs de Quintanilha', 'Resposta a Quintanilha')`);
    await db().execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link) VALUES
      (${usuarios.get('rh')!}, 'rh', 'info', 'Nova solicitação: Pedido de Genoveva Quintanilha', ${`${P}Genoveva Quintanilha abriu uma solicitação.`}, ${RH.LINKS_AVISOS_RH_D.solicitacoesPendentes}),
      (${usuarios.get('rh')!}, 'rh', 'info', 'Resgate de brinde: y', ${`${P}Genoveva Quintanilha solicitou o brinde "y" por 1 pontos.`}, ${RH.LINKS_AVISOS_RH_D.resgatesPendentes})`);
    const r = await chamar('admin', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);
    const tabelas = (
      await q(sql`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND (TABLE_NAME LIKE 'rh\\_%' OR TABLE_NAME = 'notifications')
                    AND DATA_TYPE IN ('varchar','text','mediumtext','longtext','char','tinytext')`)
    ).map((l) => [String(l.t), String(l.c)] as const);
    for (const marca of ['Genoveva', 'Quintanilha', cpfFicticioRh(65)]) {
      for (const [t, c] of tabelas) {
        const [l] = await q(
          sql`SELECT COUNT(*) AS n FROM ${sql.raw(`\`${t}\``)} WHERE ${sql.raw(`\`${c}\``)} LIKE ${`%${marca}%`}`,
        );
        expect(Number(l?.n), `${marca} em ${t}.${c}`).toBe(0);
      }
    }
    // A estatística fica: o resgate (brinde, pontos, situação) e a solicitação (tipo, situação).
    expect(
      await q(
        sql`SELECT points_spent, status, notes, response FROM rh_reward_redemptions WHERE employee_id = ${f}`,
      ),
    ).toEqual([{ points_spent: 1, status: 'cancelada', notes: null, response: null }]);
    expect(await q(sql`SELECT type, status, body FROM rh_requests WHERE employee_id = ${f}`)).toEqual([
      { type: 'outro', status: 'aprovada', body: null },
    ]);
  });
});

describe('anonimização: os avisos pela identidade, não pelo nome atual (revisão 1)', () => {
  /** Uma conta do portal vinculada ao funcionário, com sessão aberta. */
  async function contaVinculada(quem: string, emp: number): Promise<number> {
    const login = `${P}${quem}`;
    const id = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
    });
    await conceder(db(), 'user', id, 'rh', ['my.view', 'requests.view', 'requests.create', 'rewards.view']);
    await db().execute(
      sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${id}, ${emp}, ${depto})`,
    );
    await limparTentativas(amb.deps);
    sessoes.set(quem, (await entrar(amb.app, login, SENHA)).sessao!);
    return id;
  }
  const comMarca = async (marca: string) =>
    Number(
      (
        await q(
          sql`SELECT COUNT(*) AS n FROM notifications WHERE title LIKE ${`%${marca}%`} OR message LIKE ${`%${marca}%`}`,
        )
      )[0]!.n,
    );

  it('seg1-02: o aviso do comprovante de vacina enviado pela Minha Área sai na anonimização', async () => {
    const f = await funcionario('Rosalinda Teixeira', 66);
    await contaVinculada('anonVac', f);
    const [vac] = await q(sql`SELECT id FROM rh_vaccines WHERE active = 1 ORDER BY id LIMIT 1`);
    const r = await enviar(
      'anonVac',
      'POST',
      '/minha-area/vacinas/comprovante',
      { vaccine_id: String(vac!.id), applied_at: '2026-01-10', notes: '' },
      { file: { nome: 'comprovante.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    expect(r.statusCode, r.body).toBe(200);
    const link = `index.php?m=rh&page=employees&action=show&id=${f}#tabVacinas`;
    expect(
      Number((await q(sql`SELECT COUNT(*) AS n FROM notifications WHERE link = ${link}`))[0]!.n),
    ).toBeGreaterThan(0);
    expect(await comMarca('Rosalinda')).toBeGreaterThan(0);
    await db().execute(sql`UPDATE rh_employees SET status = 'desligado' WHERE id = ${f}`);
    const a = await chamar('admin', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect(await comMarca('Rosalinda')).toBe(0);
    expect(await comMarca('Teixeira')).toBe(0);
    expect(Number((await q(sql`SELECT COUNT(*) AS n FROM notifications WHERE link = ${link}`))[0]!.n)).toBe(
      0,
    );
  });

  it('seg1-03: depois de trocar de nome (com o histórico), os avisos com o nome antigo e o assunto saem', async () => {
    const f = await funcionario('Genesia Albuquerque', 67);
    await contaVinculada('anonNome', f);
    await db().execute(
      sql`INSERT INTO rh_employee_scores (employee_id, points, reason, category) VALUES (${f}, 50, 'Motivo fictício', NULL)`,
    );
    await db().execute(
      sql`INSERT INTO rh_rewards (name, points_cost, stock, active) VALUES (${`${P}Brinde V3`}, 10, NULL, 1)`,
    );
    const [rw] = await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Brinde V3`}`);
    const s = await chamar('anonNome', 'POST', '/solicitacoes', { tipo: 'outro', assunto: `${P}Assunto V3` });
    expect(s.statusCode, s.body).toBe(200);
    const g = await chamar('anonNome', 'POST', `/brindes/${Number(rw!.id)}/resgate`, {});
    expect(g.statusCode, g.body).toBe(200);
    expect(await comMarca('Albuquerque')).toBeGreaterThan(0);
    // A troca de nome como a edição grava (o histórico "Nome: A → B") e, de quebra, o brinde renomeado.
    await db().execute(
      sql`UPDATE rh_employees SET full_name = ${`${P}Genesia Casada`}, status = 'desligado' WHERE id = ${f}`,
    );
    await db()
      .execute(sql`INSERT INTO rh_employee_records (employee_id, record_type, record_date, description)
      VALUES (${f}, 'alteracao', CURDATE(), ${`Nome: ${P}Genesia Albuquerque → ${P}Genesia Casada`})`);
    await db().execute(
      sql`UPDATE rh_rewards SET name = ${`${P}Brinde V3 novo`} WHERE id = ${Number(rw!.id)}`,
    );
    const a = await chamar('admin', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect(await comMarca('Albuquerque')).toBe(0);
    expect(await comMarca('Casada')).toBe(0);
    expect(await comMarca('Assunto V3')).toBe(0);
  });

  it('seg1-04: anonimizar um homônimo não apaga os avisos da solicitação pendente do outro', async () => {
    const desligado = await funcionario('Maria Homonima', 68, { status: 'desligado' });
    const ativo = await funcionario('Maria Homonima', 69);
    await contaVinculada('anonHomo', ativo);
    await db().execute(sql`INSERT INTO rh_requests (employee_id, type, subject, status)
      VALUES (${desligado}, 'outro', ${`${P}Pedido antigo da A`}, 'aprovada')`);
    const s = await chamar('anonHomo', 'POST', '/solicitacoes', {
      tipo: 'outro',
      assunto: `${P}Pedido da Maria B`,
    });
    expect(s.statusCode, s.body).toBe(200);
    const doB = async () =>
      Number(
        (
          await q(
            sql`SELECT COUNT(*) AS n FROM notifications WHERE title = ${RH.tituloNovaSolicitacao(`${P}Pedido da Maria B`)}`,
          )
        )[0]!.n,
      );
    const antes = await doB();
    expect(antes).toBeGreaterThan(0);
    const a = await chamar('admin', 'POST', `/funcionarios/${desligado}/anonimizar`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect(await doB()).toBe(antes);
  });

  it('seg1-04 (correção das correções): anonimizar X não apaga os avisos de Y, de outro nome, com o mesmo assunto e o mesmo brinde na janela', async () => {
    const x = await funcionario('Xisto Ficticio', 160);
    const y = await funcionario('Yara Ficticia', 161);
    // Z: o nome de X com acento — outra pessoa, que a collation do banco (utf8mb4_unicode_ci) igualaria.
    const z = await funcionario('Xisto Fictício', 162);
    await contaVinculada('anonX', x);
    await contaVinculada('anonY', y);
    await contaVinculada('anonZ', z);
    for (const f of [x, y, z]) {
      await db().execute(
        sql`INSERT INTO rh_employee_scores (employee_id, points, reason, category) VALUES (${f}, 50, 'Motivo fictício', NULL)`,
      );
    }
    await db().execute(
      sql`INSERT INTO rh_rewards (name, points_cost, stock, active) VALUES (${`${P}Caneca D`}, 5, NULL, 1)`,
    );
    const [rw] = await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Caneca D`}`);
    // Os dois, com segundos de diferença: o mesmo assunto e o mesmo brinde pelos mesmos pontos.
    for (const quem of ['anonX', 'anonY', 'anonZ']) {
      const s = await chamar(quem, 'POST', '/solicitacoes', {
        tipo: 'outro',
        assunto: `${P}Declaração de vínculo`,
      });
      expect(s.statusCode, s.body).toBe(200);
      const g = await chamar(quem, 'POST', `/brindes/${Number(rw!.id)}/resgate`, {});
      expect(g.statusCode, g.body).toBe(200);
    }
    /** Os avisos aos responsáveis com o nome da pessoa, por tipo (solicitação e resgate). */
    const avisosDe = async (nome: string) => {
      const l = await q(sql`
        SELECT link, COUNT(*) AS n FROM notifications
         WHERE module = 'rh' AND BINARY message LIKE ${`${P}${nome} %`}
           AND link IN (${RH.LINKS_AVISOS_RH_D.solicitacoesPendentes}, ${RH.LINKS_AVISOS_RH_D.resgatesPendentes})
         GROUP BY link`);
      const de = (link: string) => Number(l.find((r) => r.link === link)?.n ?? 0);
      return {
        solicitacao: de(RH.LINKS_AVISOS_RH_D.solicitacoesPendentes),
        resgate: de(RH.LINKS_AVISOS_RH_D.resgatesPendentes),
      };
    };
    const antesY = await avisosDe('Yara Ficticia');
    expect(antesY.solicitacao).toBeGreaterThan(0);
    expect(antesY.resgate).toBeGreaterThan(0);
    const antesX = await avisosDe('Xisto Ficticio');
    expect(antesX).toEqual(antesY);
    await db().execute(sql`UPDATE rh_employees SET status = 'desligado' WHERE id = ${x}`);
    const a = await chamar('admin', 'POST', `/funcionarios/${x}/anonimizar`, {});
    expect(a.statusCode, a.body).toBe(200);
    // Os de X saem; os de Y (outro nome, mesmo assunto, mesmo brinde, mesmos pontos, mesma janela) ficam.
    expect(await avisosDe('Xisto Ficticio')).toEqual({ solicitacao: 0, resgate: 0 });
    expect(await avisosDe('Yara Ficticia')).toEqual(antesY);
    // O nome comparado byte a byte: o de Z (só o acento muda) não é o de X.
    expect(await avisosDe('Xisto Fictício')).toEqual(antesY);
    // E as linhas de Y e de Z continuam nas listas.
    for (const f of [y, z]) {
      expect(
        Number((await q(sql`SELECT COUNT(*) AS n FROM rh_requests WHERE employee_id = ${f}`))[0]!.n),
      ).toBe(1);
      expect(
        Number(
          (await q(sql`SELECT COUNT(*) AS n FROM rh_reward_redemptions WHERE employee_id = ${f}`))[0]!.n,
        ),
      ).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

describe('logs', () => {
  it('nenhum log com nome, CPF, e-mail, assunto, resposta ou termo de busca', () => {
    const texto = logs.join('\n');
    expect(texto.length).toBeGreaterThan(0);
    for (const n of [61, 62, 63, 64, 65, 66, 67, 68, 69, 160, 161, 162]) {
      expect(texto).not.toContain(cpfFicticioRh(n));
    }
    expect(texto).not.toMatch(
      /Ficticia|Ficticio|Genoveva|Quintanilha|Rosalinda|Albuquerque|Casada|Homonima|Xisto|Yara|Resposta fictícia|Sem retirada|Declaração de vínculo/,
    );
    expect(texto).not.toMatch(/rh6dt_[a-z]+@example\.com/);
    expect(texto).not.toContain('da Bia');
    expect(texto).not.toContain('Z99.9');
  });
});
