/**
 * Fluxos do RH, parte (d), NOS DOIS LADOS (docs/porte-rh-parte-d.md §7.1):
 * o PHP de verdade (php -S) e o app novo (inject), com as mesmas entradas, no
 * mesmo banco. Cada lado age com o seu funcionário (Pessoa 0 pelo PHP, Pessoa
 * 1 pelo app; mesmos dados, mesmas permissões) e depois de cada gesto se
 * comparam, linha a linha, as gravações (menos ids, datas de gravação e o que
 * é de cada lado), a auditoria e os avisos:
 *
 *  - solicitações: abrir (o aviso a quem responde), responder (em análise e
 *    aprovada; o aviso ao solicitante), o tipo fora da lista (XR305) e as
 *    férias pedidas no portal e decididas na tela Solicitações;
 *  - brindes: cadastrar, editar, resgatar (o aviso a quem responde),
 *    aprovar (os pontos negativos e o estoque), cancelar (a devolução),
 *    excluir com resgates (DR320: só desativa; a auditoria é `update`) e sem;
 *  - leituras nos DOIS sentidos (harness php/rh-parte-d.php): a Minha Área
 *    (MyController::index), a lista de solicitações (RequestController::index,
 *    com os filtros), a gestão de brindes (RewardController::index), o saldo
 *    e o estoque — o app lê o que o PHP gravou e o PHP lê o que o app gravou;
 *  - painel: cada bloco contra as consultas do DashboardController;
 *  - busca: os grupos e os itens contra a resposta JSON do SearchController
 *    (menos o subtítulo com CPF/e-mail, XR309, e os achados só por CPF
 *    parcial ou e-mail, XR309).
 *
 * As imagens dos brindes não passam pelo PHP aqui: o Upload do PHP grava na
 * pasta pública do repositório; a imagem é coberta pela integração.
 * Dados fictícios (prefixo rh6df_, CPF 000.000.0XX-XX, e-mails @example.com).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { listarSolicitacoes } from '../../src/modulos/rh/solicitacoes';
import { pontosDoFuncionario } from '../../src/modulos/rh/brindes';
import { esquecerPainel, hoje } from '../../src/modulos/rh/comum';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { consultarPhp } from '../apoio/php';
import { cpfFicticioRh } from '../apoio/rh-banco';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'rh6df_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const PHP_RH = 'index.php?m=rh&page=';
const HARNESS = new URL('./php/rh-parte-d.php', import.meta.url).pathname;
const CHAVES_FUNC = [
  'my.view',
  'requests.view',
  'requests.create',
  'rewards.view',
  // As abas Comunicados e Pesquisas da parte (c) (junção, §12.2).
  'announcements.view',
  'surveys.view',
];

let amb: AmbienteTeste;
let php: ServidorPhp;
let depto = 0;
let adm = 0;
const emp: number[] = [];
const conta: number[] = [];
const ts: Sessao[] = []; // [0] adm, [1] func0, [2] func1
const cli: ClientePhp[] = []; // idem
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}
const harness = <T>(consultas: Record<string, unknown>[]) => consultarPhp<T>(consultas as never, HARNESS);

/** A linha sem as colunas que se passam (ids, datas de gravação, o que é de cada lado). */
function sem(linha: Linha | undefined, fora: string[]): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    if (['id', 'created_at', 'updated_at', ...fora].includes(k)) continue;
    r[k] = v;
  }
  return r;
}

const ultimoAudit = async () => Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]!.m);
/** A auditoria de um gesto, com o id do alvo e os ids de `chaves` (no JSON) trocados por nomes. */
async function auditoria(desde: number, quem: number, alvo: number, chaves: Record<string, number> = {}) {
  const linhas = await q(
    sql`SELECT action, entity, CAST(entity_id AS CHAR) AS entity_id, CAST(details AS CHAR) AS details
          FROM audit_log WHERE id > ${desde} AND user_id = ${quem} ORDER BY id`,
  );
  return linhas.map((l) => {
    let d = typeof l.details === 'string' ? l.details : '';
    for (const [chave, id] of Object.entries(chaves)) {
      d = d.replace(new RegExp(`("${chave}":"?)${id}(?![0-9])`, 'g'), `$1<${chave}>`);
    }
    return {
      acao: l.action,
      entidade: l.entity,
      alvo: l.entity_id === String(alvo) ? '<alvo>' : l.entity_id,
      detalhes: d,
    };
  });
}

const ultimoAviso = async () =>
  Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM notifications`))[0]!.m);
/** Os avisos gravados depois de `desde`, com o nome e o texto de cada lado trocados por marcas. */
async function avisos(desde: number, trocas: Record<string, string>) {
  const l = await q(
    sql`SELECT user_id, module, type, title, message, link FROM notifications WHERE id > ${desde} ORDER BY user_id, id`,
  );
  const t = (s: unknown) => {
    let r = typeof s === 'string' ? s : '';
    for (const [de, para] of Object.entries(trocas)) r = r.split(de).join(para);
    return r;
  };
  return l.map((a) => ({ ...a, user_id: Number(a.user_id), title: t(a.title), message: t(a.message) }));
}

async function limpar(): Promise<void> {
  const ids = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  await db().execute(
    sql`DELETE FROM rh_reward_redemptions WHERE reward_id IN (SELECT id FROM rh_rewards WHERE name LIKE ${`${P}%`})`,
  );
  if (ids.length) {
    const lista = sql.join(
      ids.map((e) => sql`${e}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_reward_redemptions WHERE employee_id IN (${lista})`);
    for (const t of [
      'rh_requests',
      'rh_employee_scores',
      'rh_vacations',
      'rh_schedules',
      'rh_expirations',
      'rh_user_profile',
    ]) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_rewards WHERE name LIKE ${`${P}%`}`);
  // Os da parte (c) desta suíte (junção).
  const pesq = sql`SELECT id FROM rh_surveys WHERE title LIKE ${`${P}%`}`;
  await db().execute(sql`DELETE FROM rh_survey_participations WHERE survey_id IN (${pesq})`);
  await db().execute(sql`DELETE FROM rh_survey_questions WHERE survey_id IN (${pesq})`);
  await db().execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM rh_announcement_reads WHERE announcement_id IN (SELECT id FROM rh_announcements WHERE title LIKE ${`${P}%`})`,
  );
  await db().execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_candidates WHERE full_name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_schedules WHERE title LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR message LIKE ${`%${P}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(
    process.env.DB_NAME ?? 'unificar_webapp_test',
    {},
    { sessoesProprias: true },
  );
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  for (let i = 0; i < 3; i++) {
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, department_id, status, contract_type)
      VALUES (${`${P}Pessoa ${i}`}, ${cpfFicticioRh(80 + i)}, '1990-01-01', 'O', ${`${P}p${i}@example.com`},
              '2020-01-01', ${depto}, 'ativo', 'clt')`);
    emp.push(Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(80 + i)}`))[0]!.id));
  }
  const hash = await gerarHashSenha(SENHA);
  adm = await criarUsuario(db(), {
    username: `${P}adm`,
    hash,
    nome: 'Pessoa do RH',
    email: `${P}adm@example.com`,
    admin: true,
  });
  for (let i = 0; i < 2; i++) {
    const id = await criarUsuario(db(), {
      username: `${P}f${i}`,
      hash,
      nome: `Conta ${i}`,
      email: `${P}f${i}@example.com`,
    });
    await conceder(db(), 'user', id, 'rh', CHAVES_FUNC);
    await db().execute(
      sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${id}, ${emp[i]!}, ${depto})`,
    );
    conta.push(id);
    // Os mesmos pontos dos dois lados.
    await db().execute(sql`INSERT INTO rh_employee_scores (employee_id, points, reason, category)
      VALUES (${emp[i]!}, 30, 'Crédito fictício', 'destaque'), (${emp[i]!}, -5, 'Débito fictício', NULL)`);
  }
  for (const login of [`${P}adm`, `${P}f0`, `${P}f1`]) {
    await limparTentativas(amb.deps);
    ts.push((await entrar(amb.app, login, SENHA)).sessao!);
    const c = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await c.entrar(login, SENHA);
    cli.push(c);
  }
}, 180_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

const app = (quem: number, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(ts[quem]!, payload === undefined ? {} : { 'content-type': 'application/json' }),
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
  });
const appForm = (method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const m = multipart(campos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(ts[0]!, m.headers),
    payload: m.payload,
  });
};
const corpo = <T = Record<string, unknown>>(r: { body: string }) => JSON.parse(r.body) as T;
const nome = (i: number) => `${P}Pessoa ${i}`;

// ---------------------------------------------------------------------------
// Solicitações
// ---------------------------------------------------------------------------

describe('solicitações', () => {
  let solPhp = 0;
  let solApp = 0;

  it('abrir: mesma linha, mesma auditoria e o mesmo aviso a quem responde', async () => {
    let desde = await ultimoAudit();
    let av = await ultimoAviso();
    await cli[1]!.postar(`${PHP_RH}requests&action=store`, {
      type: 'declaracao',
      subject: `${P}Declaração de vínculo`,
      body: '  Texto fictício\r\ncom duas linhas  ',
    });
    const [sPhp] = await q(
      sql`SELECT * FROM rh_requests WHERE employee_id = ${emp[0]!} AND subject = ${`${P}Declaração de vínculo`}`,
    );
    solPhp = Number(sPhp!.id);
    const audPhp = await auditoria(desde, conta[0]!, solPhp);
    const avPhp = await avisos(av, { [nome(0)]: '<nome>' });
    desde = await ultimoAudit();
    av = await ultimoAviso();
    const r = await app(2, 'POST', '/solicitacoes', {
      tipo: 'declaracao',
      assunto: `${P}Declaração de vínculo`,
      corpo: '  Texto fictício\r\ncom duas linhas  ',
    });
    expect(r.statusCode, r.body).toBe(200);
    solApp = Number(corpo(r).id);
    const [sApp] = await q(sql`SELECT * FROM rh_requests WHERE id = ${solApp}`);
    expect(sem(sApp, ['employee_id', 'requested_by'])).toEqual(sem(sPhp, ['employee_id', 'requested_by']));
    expect([sPhp!.requested_by, sApp!.requested_by]).toEqual([conta[0], conta[1]]);
    expect(await auditoria(desde, conta[1]!, solApp)).toEqual(audPhp);
    const avApp = await avisos(av, { [nome(1)]: '<nome>' });
    expect(avApp).toEqual(avPhp);
    expect(avApp.length).toBeGreaterThan(0);
    expect(avApp.map((a) => a.user_id)).toContain(adm);
  });

  it('tipo fora da lista: o PHP grava "outro" em silêncio; o app recusa (XR305)', async () => {
    await cli[1]!.postar(`${PHP_RH}requests&action=store`, { type: 'ferias', subject: `${P}Tipo trocado` });
    expect(await q(sql`SELECT type FROM rh_requests WHERE subject = ${`${P}Tipo trocado`}`)).toEqual([
      { type: 'outro' },
    ]);
    const r = await app(2, 'POST', '/solicitacoes', { tipo: 'ferias', assunto: `${P}Tipo trocado app` });
    expect(r.statusCode).toBe(422);
    await db().execute(sql`DELETE FROM rh_requests WHERE subject = ${`${P}Tipo trocado`}`);
  });

  it('responder em análise e depois aprovada: mesmas linhas, auditoria e avisos ao solicitante', async () => {
    for (const [status, resposta] of [
      ['em_analise', ''],
      ['aprovada', 'Resposta fictícia'],
    ] as const) {
      let desde = await ultimoAudit();
      let av = await ultimoAviso();
      await cli[0]!.postar(`${PHP_RH}requests&action=respond`, {
        id: String(solPhp),
        status,
        response: resposta,
      });
      const audPhp = await auditoria(desde, adm, solPhp);
      const avPhp = await avisos(av, {});
      desde = await ultimoAudit();
      av = await ultimoAviso();
      const r = await app(0, 'POST', `/solicitacoes/${solApp}/resposta`, { status, resposta });
      expect(r.statusCode, r.body).toBe(200);
      expect(await auditoria(desde, adm, solApp)).toEqual(audPhp);
      const avApp = await avisos(av, {});
      expect(
        avApp.map((a) => ({ ...a, user_id: a.user_id === conta[1] ? 'solicitante' : a.user_id })),
      ).toEqual(avPhp.map((a) => ({ ...a, user_id: a.user_id === conta[0] ? 'solicitante' : a.user_id })));
      const [a] = await q(sql`SELECT * FROM rh_requests WHERE id = ${solPhp}`);
      const [b] = await q(sql`SELECT * FROM rh_requests WHERE id = ${solApp}`);
      expect(sem(b, ['employee_id', 'requested_by', 'responded_at'])).toEqual(
        sem(a, ['employee_id', 'requested_by', 'responded_at']),
      );
      expect(b!.responded_at).not.toBeNull();
    }
  });

  it('férias pedidas no portal e aprovadas na tela Solicitações: férias, solicitação, agenda e avisos iguais', async () => {
    const campos = {
      start_date: '2099-05-04',
      end_date: '2099-05-13',
      sold_days: '2',
      notes: 'Observação fictícia',
    };
    let desde = await ultimoAudit();
    let av = await ultimoAviso();
    await cli[1]!.postar(`${PHP_RH}vacations&action=request`, campos);
    const [vPhp] = await q(
      sql`SELECT * FROM rh_vacations WHERE employee_id = ${emp[0]!} AND start_date = '2099-05-04'`,
    );
    const [rPhp] = await q(sql`SELECT * FROM rh_requests WHERE vacation_id = ${Number(vPhp!.id)}`);
    const audPhp = await auditoria(desde, conta[0]!, Number(vPhp!.id), { request_id: Number(rPhp!.id) });
    const avPhp = await avisos(av, { [nome(0)]: '<nome>' });
    desde = await ultimoAudit();
    av = await ultimoAviso();
    const r = await app(2, 'POST', '/minha-area/ferias', { ...campos, sold_days: 2 });
    expect(r.statusCode, r.body).toBe(200);
    const { idFerias, idSolicitacao } = corpo<{ idFerias: number; idSolicitacao: number }>(r);
    const [vApp] = await q(sql`SELECT * FROM rh_vacations WHERE id = ${idFerias}`);
    const [rApp] = await q(sql`SELECT * FROM rh_requests WHERE id = ${idSolicitacao}`);
    expect(sem(vApp, ['employee_id', 'created_by'])).toEqual(sem(vPhp, ['employee_id', 'created_by']));
    expect(sem(rApp, ['employee_id', 'requested_by', 'vacation_id'])).toEqual(
      sem(rPhp, ['employee_id', 'requested_by', 'vacation_id']),
    );
    expect(await auditoria(desde, conta[1]!, idFerias, { request_id: idSolicitacao })).toEqual(audPhp);
    expect(await avisos(av, { [nome(1)]: '<nome>' })).toEqual(avPhp);

    // A decisão pela tela Solicitações (o serviço de férias da parte b).
    desde = await ultimoAudit();
    av = await ultimoAviso();
    await cli[0]!.postar(`${PHP_RH}requests&action=respond`, {
      id: String(rPhp!.id),
      status: 'aprovada',
      response: '',
    });
    const audPhpD = await auditoria(desde, adm, Number(rPhp!.id), { vacation_id: Number(vPhp!.id) });
    const avPhpD = await avisos(av, {});
    desde = await ultimoAudit();
    av = await ultimoAviso();
    const d = await app(0, 'POST', `/solicitacoes/${idSolicitacao}/resposta`, {
      status: 'aprovada',
      resposta: '',
    });
    expect(d.statusCode, d.body).toBe(200);
    const trocaAlvo = (l: Awaited<ReturnType<typeof auditoria>>, ferias: number) =>
      l.map((x) => ({ ...x, alvo: x.alvo === String(ferias) ? '<ferias>' : x.alvo }));
    expect(
      trocaAlvo(await auditoria(desde, adm, idSolicitacao, { vacation_id: idFerias }), idFerias),
    ).toEqual(trocaAlvo(audPhpD, Number(vPhp!.id)));
    const semDono = (l: Awaited<ReturnType<typeof avisos>>, dono: number) =>
      l.map((a) => ({ ...a, user_id: a.user_id === dono ? 'funcionario' : a.user_id }));
    expect(semDono(await avisos(av, {}), conta[1]!)).toEqual(semDono(avPhpD, conta[0]!));
    const [vPhp2] = await q(sql`SELECT * FROM rh_vacations WHERE id = ${Number(vPhp!.id)}`);
    const [vApp2] = await q(sql`SELECT * FROM rh_vacations WHERE id = ${idFerias}`);
    expect(sem(vApp2, ['employee_id', 'created_by', 'approved_at'])).toEqual(
      sem(vPhp2, ['employee_id', 'created_by', 'approved_at']),
    );
    expect(vApp2!.status).toBe('aprovada');
    const [rPhp2] = await q(sql`SELECT * FROM rh_requests WHERE id = ${Number(rPhp!.id)}`);
    const [rApp2] = await q(sql`SELECT * FROM rh_requests WHERE id = ${idSolicitacao}`);
    expect(sem(rApp2, ['employee_id', 'requested_by', 'vacation_id', 'responded_at'])).toEqual(
      sem(rPhp2, ['employee_id', 'requested_by', 'vacation_id', 'responded_at']),
    );
    // vacation_id: a divergência da migração do D 002 (DR109; etapa 11,
    // virada.md DV2) — o bloco do app nasce ligado às férias pela coluna.
    const agenda = async (f: number) =>
      (await q(sql`SELECT * FROM rh_schedules WHERE title LIKE ${RH.likeDoBlocoDeFerias(f)}`)).map((l) =>
        sem(l, ['title', 'employee_id', 'created_by', 'vacation_id']),
      );
    expect(
      (
        await q(
          sql`SELECT vacation_id FROM rh_schedules WHERE title LIKE ${RH.likeDoBlocoDeFerias(idFerias)}`,
        )
      ).map((l) => l.vacation_id),
    ).toEqual([idFerias]);
    // XR110 (PDR109): pela tela Solicitações o PHP não refaz o bloco da agenda;
    // o app decide pelo serviço único da parte (b), que sempre sincroniza.
    expect(await agenda(Number(vPhp!.id))).toEqual([]);
    expect(await agenda(idFerias)).toEqual([
      {
        description: null,
        end_time: null,
        event_date: '2099-05-04',
        event_time: null,
        event_type: 'compromisso',
        color: '#6610f2',
        expiration_id: null,
      },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Brindes
// ---------------------------------------------------------------------------

describe('brindes', () => {
  let bPhp = 0;
  let bApp = 0;

  it('cadastrar e editar: mesmas linhas e auditoria (sem imagem)', async () => {
    const campos = (n: string) => ({
      name: n,
      points_cost: '10',
      description: '  Caneca fictícia  ',
      stock: '-2',
      active: '1',
    });
    let desde = await ultimoAudit();
    await cli[0]!.postar(`${PHP_RH}rewards&action=store`, campos(`${P}Brinde PHP`));
    const [rPhp] = await q(sql`SELECT * FROM rh_rewards WHERE name = ${`${P}Brinde PHP`}`);
    bPhp = Number(rPhp!.id);
    const audPhp = await auditoria(desde, adm, bPhp);
    desde = await ultimoAudit();
    const r = await appForm('POST', '/brindes', {
      nome: `${P}Brinde App`,
      custo: '10',
      descricao: '  Caneca fictícia  ',
      estoque: '-2',
      ativo: '1',
    });
    expect(r.statusCode, r.body).toBe(200);
    bApp = Number(corpo(r).id);
    const [rApp] = await q(sql`SELECT * FROM rh_rewards WHERE id = ${bApp}`);
    expect(sem(rApp, ['name'])).toEqual(sem(rPhp, ['name']));
    expect(await auditoria(desde, adm, bApp)).toEqual(audPhp);

    // Edição: estoque 3, vazio = ilimitado no meio, inativo e de volta.
    for (const mudanca of [{ stock: '' }, { stock: '3', active: '' }, { stock: '3', active: '1' }]) {
      desde = await ultimoAudit();
      await cli[0]!.postar(`${PHP_RH}rewards&action=update`, {
        id: String(bPhp),
        ...campos(`${P}Brinde PHP`),
        ...mudanca,
      });
      const audPhpE = await auditoria(desde, adm, bPhp);
      desde = await ultimoAudit();
      const re = await appForm('PUT', `/brindes/${bApp}`, {
        nome: `${P}Brinde App`,
        custo: '10',
        descricao: '  Caneca fictícia  ',
        estoque: mudanca.stock,
        ativo: 'active' in mudanca ? mudanca.active! : '1',
      });
      expect(re.statusCode, re.body).toBe(200);
      expect(await auditoria(desde, adm, bApp)).toEqual(audPhpE);
      const [a] = await q(sql`SELECT * FROM rh_rewards WHERE id = ${bPhp}`);
      const [b] = await q(sql`SELECT * FROM rh_rewards WHERE id = ${bApp}`);
      expect(sem(b, ['name'])).toEqual(sem(a, ['name']));
    }
  });

  let redPhp = 0;
  let redApp = 0;

  it('resgatar: mesmo resgate, mesma auditoria, mesmo aviso; o saldo e o estoque iguais pelos dois códigos', async () => {
    let desde = await ultimoAudit();
    let av = await ultimoAviso();
    await cli[1]!.postar(`${PHP_RH}rewards&action=redeem`, { reward_id: String(bPhp) });
    const [dPhp] = await q(sql`SELECT * FROM rh_reward_redemptions WHERE reward_id = ${bPhp}`);
    redPhp = Number(dPhp!.id);
    const audPhp = await auditoria(desde, conta[0]!, redPhp, { reward_id: bPhp });
    const avPhp = await avisos(av, { [nome(0)]: '<nome>', [`${P}Brinde PHP`]: '<brinde>' });
    desde = await ultimoAudit();
    av = await ultimoAviso();
    const r = await app(2, 'POST', `/brindes/${bApp}/resgate`, {});
    expect(r.statusCode, r.body).toBe(200);
    redApp = Number(corpo(r).id);
    const [dApp] = await q(sql`SELECT * FROM rh_reward_redemptions WHERE id = ${redApp}`);
    expect(sem(dApp, ['reward_id', 'employee_id'])).toEqual(sem(dPhp, ['reward_id', 'employee_id']));
    expect(await auditoria(desde, conta[1]!, redApp, { reward_id: bApp })).toEqual(audPhp);
    expect(await avisos(av, { [nome(1)]: '<nome>', [`${P}Brinde App`]: '<brinde>' })).toEqual(avPhp);

    const [s0, s1, e0, e1] = harness<unknown>([
      { tipo: 'saldo', funcionario: emp[0] },
      { tipo: 'saldo', funcionario: emp[1] },
      { tipo: 'estoque', brinde: bPhp },
      { tipo: 'estoque', brinde: bApp },
    ]);
    expect(await pontosDoFuncionario(db(), emp[0]!)).toEqual(s0);
    expect(await pontosDoFuncionario(db(), emp[1]!)).toEqual(s1);
    expect(s0).toEqual({ total: 25, reservado: 10, disponivel: 15 });
    expect([e0, e1]).toEqual([2, 2]);
  });

  it('aprovar e cancelar: mesmos pontos negativos, estoque, auditoria e avisos', async () => {
    for (const acao of ['aprovar', 'cancelar'] as const) {
      let desde = await ultimoAudit();
      let av = await ultimoAviso();
      await cli[0]!.postar(`${PHP_RH}rewards&action=respond`, {
        id: String(redPhp),
        decision: acao,
        response: '',
      });
      const audPhp = await auditoria(desde, adm, redPhp);
      const avPhp = (await avisos(av, { [`${P}Brinde PHP`]: '<brinde>' })).map((a) => ({
        ...a,
        user_id: 'f',
      }));
      desde = await ultimoAudit();
      av = await ultimoAviso();
      const r = await app(0, 'POST', `/brindes/resgates/${redApp}/resposta`, { acao, resposta: '' });
      expect(r.statusCode, r.body).toBe(200);
      expect(await auditoria(desde, adm, redApp)).toEqual(audPhp);
      expect(
        (await avisos(av, { [`${P}Brinde App`]: '<brinde>' })).map((a) => ({ ...a, user_id: 'f' })),
      ).toEqual(avPhp);
      const [a] = await q(sql`SELECT * FROM rh_reward_redemptions WHERE id = ${redPhp}`);
      const [b] = await q(sql`SELECT * FROM rh_reward_redemptions WHERE id = ${redApp}`);
      expect(sem(b, ['reward_id', 'employee_id', 'score_id', 'responded_at'])).toEqual(
        sem(a, ['reward_id', 'employee_id', 'score_id', 'responded_at']),
      );
      expect(b!.score_id === null).toBe(a!.score_id === null);
      if (a!.score_id !== null) {
        const [sa] = await q(sql`SELECT * FROM rh_employee_scores WHERE id = ${Number(a!.score_id)}`);
        const [sb] = await q(sql`SELECT * FROM rh_employee_scores WHERE id = ${Number(b!.score_id)}`);
        expect(sem(sb, ['employee_id', 'reason'])).toEqual(sem(sa, ['employee_id', 'reason']));
        expect([sa!.reason, sb!.reason]).toEqual([`Resgate: ${P}Brinde PHP`, `Resgate: ${P}Brinde App`]);
      }
      const est = await q(sql`SELECT id, stock FROM rh_rewards WHERE id IN (${bPhp}, ${bApp}) ORDER BY id`);
      expect(est[0]!.stock).toBe(est[1]!.stock);
    }
  });

  it('ação inválida para a situação: nenhum dos dois grava', async () => {
    const antes = await q(
      sql`SELECT id, status FROM rh_reward_redemptions WHERE id IN (${redPhp}, ${redApp}) ORDER BY id`,
    );
    await cli[0]!.postar(`${PHP_RH}rewards&action=respond`, { id: String(redPhp), decision: 'entregar' });
    const r = await app(0, 'POST', `/brindes/resgates/${redApp}/resposta`, { acao: 'entregar' });
    expect(r.statusCode).toBe(409);
    expect(
      await q(
        sql`SELECT id, status FROM rh_reward_redemptions WHERE id IN (${redPhp}, ${redApp}) ORDER BY id`,
      ),
    ).toEqual(antes);
  });

  it('excluir com resgates: os dois só desativam; a auditoria do app é `update` (DR320); sem resgates, os dois apagam', async () => {
    let desde = await ultimoAudit();
    await cli[0]!.postar(`${PHP_RH}rewards&action=delete`, { id: String(bPhp) });
    expect(await auditoria(desde, adm, bPhp)).toEqual([
      { acao: 'delete', entidade: 'rewards', alvo: '<alvo>', detalhes: '' },
    ]);
    desde = await ultimoAudit();
    expect((await app(0, 'DELETE', `/brindes/${bApp}`)).statusCode).toBe(200);
    expect(await auditoria(desde, adm, bApp)).toEqual([
      { acao: 'update', entidade: 'rewards', alvo: '<alvo>', detalhes: '{"new":{"active":0}}' },
    ]);
    expect(await q(sql`SELECT active FROM rh_rewards WHERE id IN (${bPhp}, ${bApp})`)).toEqual([
      { active: 0 },
      { active: 0 },
    ]);

    await cli[0]!.postar(`${PHP_RH}rewards&action=store`, {
      name: `${P}Solto PHP`,
      points_cost: '3',
      active: '1',
    });
    const r = await appForm('POST', '/brindes', { nome: `${P}Solto App`, custo: '3', ativo: '1' });
    const [sPhp] = await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Solto PHP`}`);
    const idApp = Number(corpo(r).id);
    desde = await ultimoAudit();
    await cli[0]!.postar(`${PHP_RH}rewards&action=delete`, { id: String(sPhp!.id) });
    const audPhp = await auditoria(desde, adm, Number(sPhp!.id));
    desde = await ultimoAudit();
    await app(0, 'DELETE', `/brindes/${idApp}`);
    expect(await auditoria(desde, adm, idApp)).toEqual(audPhp);
    expect(await q(sql`SELECT id FROM rh_rewards WHERE id IN (${Number(sPhp!.id)}, ${idApp})`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Leituras nos dois sentidos
// ---------------------------------------------------------------------------

describe('leituras (o app lê o que o PHP gravou e o PHP lê o que o app gravou)', () => {
  it('Minha Área: pontos, histórico, elogios, próximos vencimentos, solicitações, catálogo e resgates', async () => {
    const dia = hoje();
    for (const i of [0, 1]) {
      await db().execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES (${emp[i]!}, 'outro', ${`${P}Venc ${i}`}, DATE_ADD(${dia}, INTERVAL 15 DAY), 30)`);
    }
    // Um brinde ativo com estoque, para o catálogo ter linha.
    await db().execute(
      sql`INSERT INTO rh_rewards (name, description, points_cost, stock, active) VALUES (${`${P}Catálogo`}, ${'d'.repeat(130)}, 7, 4, 1)`,
    );
    // Parte (c) (junção): um comunicado do portal lido por uma das contas, uma
    // pesquisa anônima respondida (só o dia gravado) e uma identificada.
    await db().execute(sql`INSERT INTO rh_announcements (title, body, published_at, show_in_portal)
      VALUES (${`${P}Comunicado`}, 'Texto fictício', NOW() - INTERVAL 1 HOUR, 1)`);
    const [com] = await q(sql`SELECT id FROM rh_announcements WHERE title = ${`${P}Comunicado`}`);
    await db().execute(
      sql`INSERT INTO rh_announcement_reads (announcement_id, user_id) VALUES (${com!.id}, ${conta[0]!})`,
    );
    const idsPesq: number[] = [];
    for (const [titulo, anonima, quem, quando] of [
      [`${P}Pesquisa anônima`, 1, conta[0]!, '2026-12-20 00:00:00'],
      [`${P}Pesquisa identificada`, 0, conta[1]!, '2026-12-20 10:11:12'],
    ] as const) {
      await db().execute(sql`INSERT INTO rh_surveys (title, status, anonymous, show_in_portal)
        VALUES (${titulo}, 'ativa', ${anonima}, 1)`);
      const [s] = await q(sql`SELECT id FROM rh_surveys WHERE title = ${titulo}`);
      idsPesq.push(Number(s!.id));
      await db().execute(
        sql`INSERT INTO rh_survey_questions (survey_id, question) VALUES (${s!.id}, 'Pergunta?')`,
      );
      await db().execute(sql`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
        VALUES (${s!.id}, ${quem}, ${quando})`);
    }
    const [h] = harness<{ php: string; banco: string }>([{ tipo: 'hoje' }]);
    for (const i of [0, 1]) {
      const [p] = harness<Record<string, unknown>>([{ tipo: 'portal', usuario: conta[i] }]);
      const m = corpo<RH.MinhaAreaResposta>(await app(i + 1, 'GET', '/minha-area'));
      const ini = m.dados.inicio!;
      expect(ini.pontos).toEqual(p!.pontos);
      expect(
        ini.historico.map((x) => ({ pontos: x.pontos, motivo: x.motivo, categoria: x.categoria })),
      ).toEqual(
        (p!.historico as Linha[]).map((x) => ({
          pontos: x.pontos,
          motivo: x.motivo,
          categoria: x.categoria,
        })),
      );
      if (h!.banco === dia) {
        // Os 60 dias contam do dia de São Paulo (D10); o PHP, do CURDATE() do banco.
        expect(
          ini.proximasPendencias.map((x) => ({
            id: x.id,
            titulo: x.titulo,
            tipo: x.tipo,
            vencimento: x.vencimento,
          })),
        ).toEqual(p!.proximos);
      }
      expect(m.dados.solicitacoes!.lista).toEqual(p!.solicitacoes);
      expect(m.dados.brindes!.catalogo).toEqual(p!.catalogo);
      expect(m.dados.brindes!.resgates).toEqual(p!.resgates);
      expect(m.dados.brindes!.pontos).toEqual(p!.pontos);
      expect(m.dados.ferias!.lista.map((f) => f.id)).toEqual(p!.ferias);
      // Parte (c): os não lidos, as respondidas (anônima só com o dia) e o cartão "Pendências".
      type ComPhp = { id: number; lido: boolean };
      type PesqPhp = { id: number; respondida: boolean; perguntas: number; respondidaEm: string | null };
      expect(
        m.dados
          .comunicados!.lista.filter((c) => c.id === Number(com!.id))
          .map((c) => ({ id: c.id, lido: c.lido })),
      ).toEqual((p!.comunicados as ComPhp[]).filter((c) => c.id === Number(com!.id)));
      const daSuite = <T extends { id: number }>(l: T[]) => l.filter((s) => idsPesq.includes(s.id));
      expect(
        daSuite(m.dados.pesquisas!.lista).map((s) => ({
          id: s.id,
          respondida: s.respondida,
          perguntas: s.perguntas,
          respondidaEm: s.respondidaEm,
        })),
      ).toEqual(daSuite(p!.pesquisas as PesqPhp[]));
      expect(ini.pendenciasDoPortal).toEqual(p!.pendencias);
      expect(m.abas.find((a) => a.id === 'comunicados')?.selo ?? 0).toBe(
        (p!.pendencias as { comunicados: number }).comunicados,
      );
    }
    // A anônima respondida mostra só o dia (U4); a identificada, a hora.
    const m0 = corpo<RH.MinhaAreaResposta>(await app(1, 'GET', '/minha-area'));
    expect(m0.dados.pesquisas!.lista.find((s) => s.id === idsPesq[0])?.respondidaEm).toBe('2026-12-20');
  });

  it('lista de solicitações: quem responde vê todas; o funcionário, só as dele; os filtros como o PHP', async () => {
    const casos: [number, number, Record<string, string>][] = [
      [adm, 0, {}],
      [adm, 0, { status: 'aprovada' }],
      [adm, 0, { tipo: 'ferias' }],
      [adm, 0, { status: 'xyz' }],
      [adm, 0, { status: '0' }],
      [conta[0]!, 1, {}],
      [conta[1]!, 2, { status: 'aprovada' }],
    ];
    for (const [usuario, sessao, f] of casos) {
      const [php_] = harness<RH.LinhaSolicitacao[]>([
        { tipo: 'solicitacoes', usuario, status: f.status ?? null, tipoFiltro: f.tipo ?? null },
      ]);
      const qs = new URLSearchParams(f).toString();
      const r = corpo<RH.ListaSolicitacoesResposta>(
        await app(sessao, 'GET', `/solicitacoes${qs ? `?${qs}` : ''}`),
      );
      // Só as linhas desta suíte (o banco pode ter outras de outros testes).
      const minhas = (l: RH.LinhaSolicitacao[]) => l.filter((x) => x.funcionario.nome.startsWith(P));
      expect(minhas(r.itens), JSON.stringify(f)).toEqual(minhas(php_!));
    }
    // O mesmo pelo serviço (sem a rota).
    const direto = await listarSolicitacoes(db(), { status: '', tipo: '', soDoFuncionario: emp[0]! });
    expect(direto.every((x) => x.funcionario.id === emp[0])).toBe(true);
  });

  it('gestão de brindes: catálogo com resgatados/pendentes e a lista de resgates, com e sem filtro', async () => {
    for (const status of [undefined, 'cancelada', 'lixo']) {
      const [p] = harness<{ brindes: RH.LinhaBrindeGestao[]; resgates: RH.LinhaResgate[] }>([
        { tipo: 'brindes', usuario: adm, status: status ?? null },
      ]);
      const r = corpo<RH.GestaoBrindesResposta>(
        await app(0, 'GET', `/brindes${status ? `?status=${status}` : ''}`),
      );
      const minhosB = (l: RH.LinhaBrindeGestao[]) => l.filter((x) => x.nome.startsWith(P));
      const minhosR = (l: RH.LinhaResgate[]) => l.filter((x) => x.funcionario.nome.startsWith(P));
      expect(minhosB(r.brindes)).toEqual(minhosB(p!.brindes));
      expect(minhosR(r.resgates)).toEqual(minhosR(p!.resgates));
    }
  });
});

// ---------------------------------------------------------------------------
// Painel e busca
// ---------------------------------------------------------------------------

describe('painel', () => {
  /** A chave de ordem do app (XR324) para as listas do painel; os outros blocos ficam como vieram. */
  const texto = (v: unknown) => (typeof v === 'string' ? v : '');
  const CHAVES: Record<string, (x: Record<string, unknown>) => (string | number)[]> = {
    proximos_vencimentos: (x) => [texto(x.vencimento), Number(x.id)],
    compromissos_hoje: (x) => [texto(x.hora), Number(x.id)],
    por_departamento: (x) => [-Number(x.total), texto(x.rotulo)],
    por_contrato: (x) => [-Number(x.total), texto(x.rotulo)],
    // Os da parte (c) (junção): o PHP ordena só pelo dia e pelo total.
    aniversariantes: (x) => [Number(x.dia), texto(x.nome)],
    candidatos_por_status: (x) => [-Number(x.total), texto(x.status)],
  };
  const comparar = (a: (string | number)[], b: (string | number)[]) => {
    for (let i = 0; i < a.length; i++) {
      const [x, y] = [a[i]!, b[i]!];
      if (x !== y)
        return typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1;
    }
    return 0;
  };
  const desempatar = (bloco: string, v: unknown) => {
    const chave = CHAVES[bloco];
    if (!chave || !Array.isArray(v)) return v;
    return [...(v as Record<string, unknown>[])].sort((a, b) => comparar(chave(a), chave(b)));
  };

  it('cada bloco igual ao das consultas do DashboardController', async () => {
    const [h] = harness<{ php: string; banco: string }>([{ tipo: 'hoje' }]);
    if (h!.banco !== hoje() || h!.php !== hoje()) return; // perto da meia-noite os dias diferem (D10)
    await db().execute(sql`INSERT INTO rh_schedules (employee_id, title, event_date, event_time, event_type)
      VALUES (${emp[2]!}, ${`${P}Compromisso de hoje`}, ${hoje()}, '08:30:00', 'reuniao')`);
    await esquecerPainel(amb.deps.redis);
    const [p] = harness<Record<string, unknown>>([{ tipo: 'painel', usuario: adm }]);
    const r = corpo<RH.PainelResposta>(await app(0, 'GET', '/painel'));
    // XR324: o PHP deixa a ordem dos empates ao banco (ORDER BY só pela data, pela
    // hora ou pelo total); o app desempata. Nas listas, a ordem principal tem de ser
    // a mesma, e os itens empatados os mesmos (comparados na mesma ordem de desempate).
    for (const [bloco, valor] of Object.entries(r.blocos)) {
      const chave = CHAVES[bloco];
      if (chave && Array.isArray(valor)) {
        const doPhp = p![bloco] as Record<string, unknown>[];
        const principal = (l: Record<string, unknown>[]) => l.map((x) => chave(x)[0]);
        expect(principal(valor as Record<string, unknown>[]), bloco).toEqual(principal(doPhp));
        expect(desempatar(bloco, valor), bloco).toEqual(desempatar(bloco, doPhp));
      } else expect(valor, bloco).toEqual(p![bloco]);
    }
    expect(Object.keys(r.blocos).sort()).toEqual(Object.keys(p!).sort());
    await esquecerPainel(amb.deps.redis);
  });
});

describe('busca', () => {
  type GrupoPhp = { label: string; items: { title: string; subtitle: string; url: string }[] };
  const doPhp = async (termo: string) => {
    const r = await cli[0]!.get(`${PHP_RH}search&q=${encodeURIComponent(termo)}`);
    return (JSON.parse(r.corpo) as { groups: GrupoPhp[] }).groups;
  };
  const idDaUrl = (u: string) => Number(/id=(\d+)/.exec(u)?.[1] ?? /\/(\d+)$/.exec(u)?.[1] ?? NaN);
  const ROTULO: Record<string, string> = {
    Funcionários: 'funcionarios',
    Vencimentos: 'vencimentos',
    Agenda: 'agenda',
    Candidatos: 'candidatos',
  };

  it('pelo nome: os mesmos grupos, títulos e destinos (o subtítulo sem CPF nem e-mail, XR309)', async () => {
    for (const termo of [`${P}Pessoa`, `${P}Venc`, `${P}Compromisso`]) {
      const p = (await doPhp(termo)).filter((g) => ROTULO[g.label]);
      const a = corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo }));
      expect(a.grupos.map((g) => g.id)).toEqual(p.map((g) => ROTULO[g.label]));
      for (const g of a.grupos) {
        const gp = p.find((x) => ROTULO[x.label] === g.id)!;
        expect(g.itens.map((i) => [i.titulo, idDaUrl(i.url)])).toEqual(
          gp.items.map((i) => [i.title, idDaUrl(i.url)]),
        );
      }
    }
  });

  it('candidatos (parte c, junção): os do PHP pelo nome, na ordem dele; sem e-mail no JSON nem como critério; destino que abre (XR329)', async () => {
    await db().execute(sql`INSERT INTO rh_recruitment_jobs (title) VALUES (${`${P}Vaga`})`);
    const [vaga] = await q(sql`SELECT id FROM rh_recruitment_jobs WHERE title = ${`${P}Vaga`}`);
    await db().execute(sql`INSERT INTO rh_candidates (full_name, email, job_id, created_at)
      VALUES (${`${P}Cand Um`}, ${`${P}um@example.com`}, ${vaga!.id}, '2026-12-01 10:00:00')`);
    await db().execute(sql`INSERT INTO rh_candidates (full_name, email, in_talent_pool, created_at)
      VALUES (${`${P}Cand Dois`}, ${`${P}dois@example.com`}, 1, '2026-12-02 10:00:00')`);
    const [dois] = await q(sql`SELECT id FROM rh_candidates WHERE full_name = ${`${P}Cand Dois`}`);
    const p = (await doPhp(`${P}Cand`)).find((g) => g.label === 'Candidatos')!;
    const r = corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo: `${P}Cand` }));
    const a = r.grupos.find((g) => g.id === 'candidatos')!;
    expect(a.itens.map((i) => [i.titulo, i.subtitulo])).toEqual(p.items.map((i) => [i.title, i.subtitle]));
    expect(a.itens.map((i) => i.url)).toEqual([
      `/rh/banco-de-talentos/${Number(dois!.id)}`,
      `/rh/recrutamento/${Number(vaga!.id)}`,
    ]);
    expect(JSON.stringify(r)).not.toContain('@example.com');
    expect((await doPhp(`${P}um@`)).some((g) => g.label === 'Candidatos')).toBe(true);
    expect(
      corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo: `${P}um@` })).grupos.find(
        (g) => g.id === 'candidatos',
      ),
    ).toBeUndefined();
  });

  it('CPF parcial e e-mail: o PHP acha, o app não (XR309); CPF exato: os dois acham', async () => {
    const parcial = cpfFicticioRh(80).replace(/\D/g, '').slice(0, 6);
    expect((await doPhp(parcial)).some((g) => g.label === 'Funcionários')).toBe(true);
    expect(
      corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo: parcial })).grupos.find(
        (g) => g.id === 'funcionarios',
      ),
    ).toBeUndefined();
    expect((await doPhp(`${P}p0@`)).some((g) => g.label === 'Funcionários')).toBe(true);
    expect(
      corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo: `${P}p0@` })).grupos.find(
        (g) => g.id === 'funcionarios',
      ),
    ).toBeUndefined();
    const exato = cpfFicticioRh(80);
    const a = corpo<RH.BuscaResposta>(await app(0, 'POST', '/busca', { termo: exato }));
    const p = (await doPhp(exato)).find((g) => g.label === 'Funcionários')!;
    expect(a.grupos.find((g) => g.id === 'funcionarios')!.itens.map((i) => idDaUrl(i.url))).toEqual(
      p.items.map((i) => idDaUrl(i.url)),
    );
  });
});
