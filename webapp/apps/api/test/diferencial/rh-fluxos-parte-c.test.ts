/**
 * Fluxos do RH, parte (c), NOS DOIS LADOS (docs/porte-rh-parte-c.md §7.2,
 * etapa Integrar): o PHP de verdade (php -S, porta da etapa) e o app novo
 * (inject), com as mesmas pessoas e as mesmas entradas, no mesmo banco.
 * Depois de cada gesto se comparam, linha a linha, as gravações (menos ids,
 * datas de gravação e o que é por construção de cada lado: título, nome,
 * e-mail e CPF levam o marcador "Lado-P" ou "Lado-A"), a auditoria e o aviso:
 *
 *  - canal de denúncias: abrir (a linha sem protocolo nem chave, as horas na
 *    hora cheia, nenhuma auditoria), a resposta do denunciante pelo
 *    acompanhamento sem login, a mensagem da comissão e a apuração (a linha,
 *    a auditoria `update` com a situação de/para e o aviso). O PHP avisa a
 *    comissão no próprio pedido e o app só na tarefa da hora (XR203);
 *  - comunicado criado já publicado (a linha, as notificações, a fila de
 *    e-mail, a auditoria e o aviso) e editado (a linha, a auditoria, nenhum
 *    aviso nem e-mail a mais);
 *  - pesquisa com os 8 tipos de pergunta (as perguntas com `options` em JSON
 *    igual e a ordem), respondida identificada; pesquisa anônima respondida
 *    (U4: resposta sem conta, na data da pesquisa às 00:00, id aleatório;
 *    participação às 00:00:00); os resultados das duas no app (as linhas
 *    gravadas pelo PHP dão a mesma estatística que as gravadas pelo app);
 *  - vaga (a linha e as 5 etapas), candidatura pública (o candidato, o aceite
 *    LGPD e a linha de controle por IP), mover e avaliar (reprovado com nota:
 *    o progresso, as notas, o banco de talentos, a auditoria, o aviso) e a
 *    linha do candidato no CSV do banco de talentos;
 *  - onboarding: modelo com itens, atribuir e marcar (as linhas, a auditoria
 *    e o aviso);
 *  - aniversariantes: a auditoria do cartaz e da passagem ao modo avançado
 *    (a configuração do cartaz volta ao que era no fim).
 *
 * Dados fictícios (prefixo rh6cf_, CPF 000.000.0XX-XX, e-mails @example.com).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'rh6cf_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const PHP_RH = 'index.php?m=rh&page=';
const MC = RH.MENSAGENS_RH_PARTE_C;
const RESPOSTA_REGISTRADA = 'Resposta registrada. Obrigado por participar!';

type Quem = 'rh' | 'comissao' | 'func';
type Linha = Record<string, unknown>;

let amb: AmbienteTeste;
let php: ServidorPhp;
let pasta = '';
const ids = {} as Record<Quem, number>;
const sessoes = {} as Record<Quem, Sessao>;
const clientes = {} as Record<Quem, ClientePhp>;
let depto = 0;
let eFunc = 0;
let eOnbP = 0;
let eOnbA = 0;
const db = () => amb.deps.banco.db;

async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** CPF fictício válido 000.000.0NN-DV. */
function cpfFicticio(n: number): string {
  const base = `000000${String(n).padStart(3, '0')}`;
  const dv = (b: string) => {
    const soma = [...b].reduce((s, d, i) => s + Number(d) * (b.length + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  return `${base}${d1}${dv(base + d1)}`;
}

/** O marcador de cada lado vira um só, para comparar textos. */
const neutro = (v: unknown): unknown =>
  typeof v === 'string' ? v.replace(/Lado-[PA]/g, 'Lado-X').replace(/lado_[pa]/g, 'lado_x') : v;

/** A linha sem as colunas que se passam (ids, datas de gravação), com os marcadores neutros. */
function sem(linha: Linha | undefined, fora: string[] = []): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    if (['id', 'created_at', 'updated_at', ...fora].includes(k)) continue;
    r[k] = v instanceof Date ? v.toISOString() : neutro(v);
  }
  return r;
}

const ultimoAudit = async () => Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]!.m);
/**
 * Última notificação antes dos casos: outros arquivos deixam no banco de teste
 * avisos com links de id fixo (o tradutor usa `...&id=5`, por exemplo), e um
 * deles pode coincidir com um id gerado aqui. Os casos só olham o que veio depois.
 */
let notifDesde = 0;
/** Auditoria de `quem` depois de `desde`, com os ids trocados por nomes (`nomes`). */
async function auditoriaDesde(desde: number, quem: Quem, nomes: Record<string, number>) {
  const linhas = await q(
    sql`SELECT module, action, entity, CAST(entity_id AS CHAR) AS entity_id, CAST(details AS CHAR) AS details FROM audit_log WHERE id > ${desde} AND user_id = ${ids[quem]} ORDER BY id`,
  );
  const troca = (t: string) => {
    let s = t;
    for (const [nome, id] of Object.entries(nomes))
      s = s.replace(new RegExp(`\\b${id}\\b`, 'g'), `<${nome}>`);
    return s;
  };
  return linhas.map((l) => ({
    modulo: l.module,
    acao: l.action,
    entidade: l.entity,
    alvo: troca(typeof l.entity_id === 'string' ? l.entity_id : ''),
    detalhes: troca(typeof l.details === 'string' ? l.details : ''),
  }));
}

const avisoPhp = (r: { avisos: { texto: string }[] }) => r.avisos.map((a) => a.texto).join(' | ');

const app = (quem: Quem, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });

const enviar = (quem: Quem, method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const mp = multipart(campos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    payload: mp.payload,
    ...comSessao(sessoes[quem], mp.headers),
  });
};

const semRastro = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/sem-rastro/rh${url}`,
    payload: payload as Record<string, unknown>,
    headers: { origin: amb.deps.config.origem, ...headers },
  });

const publico = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/publico/rh${url}`,
    payload: payload as Record<string, unknown>,
    headers: { origin: amb.deps.config.origem, ...headers },
  });

/** Notificações de um link (com o id trocado por <id>), para comparar os lados. */
async function avisosDoLink(link: string, id: number) {
  const l = await q(
    sql`SELECT user_id, module, type, title, message, link FROM notifications WHERE id > ${notifDesde} AND link = ${link} ORDER BY user_id`,
  );
  return l.map((n): Linha => ({
    ...sem(n),
    link: String(n.link).replace(new RegExp(`id=${id}$`), 'id=<id>'),
  }));
}

async function limparTudo(): Promise<void> {
  const den = await q(sql`SELECT id FROM rh_complaints WHERE subject LIKE ${`${P}%`}`);
  for (const d of den) {
    await db().execute(sql`DELETE FROM rh_complaint_messages WHERE complaint_id = ${d.id}`);
    await db().execute(
      sql`DELETE FROM notifications WHERE module = 'rh' AND link LIKE ${`index.php?m=rh&page=complaints%id=${String(d.id)}`}`,
    );
    await db().execute(sql`DELETE FROM rh_complaints WHERE id = ${d.id}`);
  }
  const com = await q(sql`SELECT id FROM rh_announcements WHERE title LIKE ${`${P}%`}`);
  for (const c of com) {
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${c.id}`);
    await db()
      .execute(sql`DELETE FROM rh_announcement_reads WHERE announcement_id = ${c.id}`)
      .catch(() => undefined);
    await db().execute(sql`DELETE FROM rh_announcements WHERE id = ${c.id}`);
  }
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`}`);
  const pes = await q(sql`SELECT id FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  for (const s of pes) {
    for (const t of ['rh_survey_responses', 'rh_survey_participations', 'rh_survey_questions']) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE survey_id = ${s.id}`);
    }
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'survey' AND ref_id = ${s.id}`);
    await db().execute(sql`DELETE FROM rh_surveys WHERE id = ${s.id}`);
  }
  const cand = await q(sql`SELECT id FROM rh_candidates WHERE email LIKE ${`${P}%`}`);
  for (const c of cand) {
    await db().execute(sql`DELETE FROM rh_candidate_progress WHERE candidate_id = ${c.id}`);
    await db().execute(sql`DELETE FROM rh_candidates WHERE id = ${c.id}`);
  }
  await db().execute(sql`DELETE FROM rh_public_submissions WHERE email LIKE ${`${P}%`}`);
  const vagas = await q(sql`SELECT id FROM rh_recruitment_jobs WHERE title LIKE ${`${P}%`}`);
  for (const v of vagas) {
    await db().execute(sql`DELETE FROM rh_recruitment_steps WHERE job_id = ${v.id}`);
    await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE id = ${v.id}`);
  }
  const mods = await q(sql`SELECT id FROM rh_onboarding_templates WHERE name LIKE ${`${P}%`}`);
  for (const m of mods) {
    await db().execute(sql`DELETE FROM rh_onboarding_progress WHERE template_id = ${m.id}`);
    await db().execute(sql`DELETE FROM rh_onboarding_template_items WHERE template_id = ${m.id}`);
    await db().execute(sql`DELETE FROM rh_onboarding_templates WHERE id = ${m.id}`);
  }
  const emps = await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`);
  for (const e of emps) {
    await db().execute(sql`DELETE FROM rh_user_profile WHERE employee_id = ${e.id}`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id = ${e.id}`);
  }
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  const contas = await q(sql`SELECT id FROM users WHERE username LIKE ${`${P}%`}`);
  for (const c of contas) {
    await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${c.id}`);
    await db().execute(sql`DELETE FROM notifications WHERE user_id = ${c.id}`);
  }
}

async function inserirFuncionario(nome: string, n: number): Promise<number> {
  await db().execute(sql`
    INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type, status, department_id)
    VALUES (${`${P}${nome}`}, ${cpfFicticio(n)}, '1990-02-01', 'O', ${`${P}${nome.toLowerCase()}@example.com`},
            '2020-01-01', 'CLT', 'ativo', ${depto})`);
  const [l] = await q(
    sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(n)} ORDER BY id DESC LIMIT 1`,
  );
  return Number(l?.id);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6cf-'));
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
  });
  await limparTudo();
  await limparFixtures(db(), P);
  // A linha de controle da candidatura pública conta por IP: as deste
  // endereço (de outros arquivos de teste) ficariam no limite dos dois lados.
  await db().execute(sql`DELETE FROM rh_public_submissions WHERE ip_address IN ('127.0.0.1', '::1')`);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  const hash = await gerarHashSenha(SENHA);
  const chaves: Record<Quem, string[]> = {
    rh: expandir('rh', presetsDoModulo('rh').rh!.chaves),
    comissao: ['complaints.view', 'complaints.respond'],
    func: ['my.view', 'announcements.view', 'surveys.view', 'complaints.create'],
  };
  for (const quem of ['rh', 'comissao', 'func'] as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
    });
    await conceder(db(), 'user', ids[quem], 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
    clientes[quem] = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await clientes[quem].entrar(login, SENHA);
  }
  eFunc = await inserirFuncionario('Funcionaria', 81);
  eOnbP = await inserirFuncionario('NovatoP', 82);
  eOnbA = await inserirFuncionario('NovatoA', 83);
  await db().execute(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${ids.func}, ${eFunc})`);
  notifDesde = Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM notifications`))[0]!.m);
}, 120_000);

afterAll(async () => {
  await limparTudo();
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
describe('canal de denúncias', () => {
  const den = { php: 0, app: 0 };
  const cred = { php: { protocolo: '', chave: '' }, app: { protocolo: '', chave: '' } };
  const linhaDen = async (id: number) => (await q(sql`SELECT * FROM rh_complaints WHERE id = ${id}`))[0];
  const FORA_DEN = ['protocol', 'key_hash'];

  it('abrir: a mesma linha (sem protocolo nem chave), horas na hora cheia, nenhuma auditoria; o PHP avisa a comissão no pedido e o app não (XR203)', async () => {
    const desde = await ultimoAudit();
    const relato = 'Relato fictício com mais de vinte caracteres para o canal.';
    const rp = await clientes.func.postar(`${PHP_RH}complaints&action=store`, {
      category: 'assedio_moral',
      subject: `${P}Assunto Lado-P`,
      body: relato,
      consent: '1',
    });
    cred.php.protocolo = /DEN-\d{4}-[A-Z0-9]{6}/.exec(rp.corpo)?.[0] ?? '';
    cred.php.chave = /value="([0-9a-f]{32})"/.exec(rp.corpo)?.[1] ?? '';
    expect(cred.php.protocolo, avisoPhp(rp)).not.toBe('');
    expect(cred.php.chave).not.toBe('');

    const b = await app('func', 'POST', '/denuncias/bilhete', {});
    expect(b.statusCode, b.body).toBe(200);
    const mp = multipart({
      bilhete: b.json<{ bilhete: string }>().bilhete,
      categoria: 'assedio_moral',
      assunto: `${P}Assunto Lado-A`,
      relato,
      consentimento: '1',
    });
    const ra = await semRastro('/denuncias', mp.payload, mp.headers);
    expect(ra.statusCode, ra.body).toBe(201);
    const recibo = ra.json<RH.ReciboDenuncia>();
    cred.app = { protocolo: recibo.protocolo, chave: recibo.chave };

    const [lp] = await q(sql`SELECT * FROM rh_complaints WHERE protocol = ${cred.php.protocolo}`);
    const [la] = await q(sql`SELECT * FROM rh_complaints WHERE protocol = ${cred.app.protocolo}`);
    den.php = Number(lp!.id);
    den.app = Number(la!.id);
    expect(sem(la, FORA_DEN)).toEqual(sem(lp, FORA_DEN));
    const horas = async (id: number) =>
      (
        await q(
          sql`SELECT DATE_FORMAT(created_at, '%i:%s') AS ms, created_at = updated_at AS iguais FROM rh_complaints WHERE id = ${id}`,
        )
      )[0];
    expect(await horas(den.php)).toEqual({ ms: '00:00', iguais: 1 });
    expect(await horas(den.app)).toEqual({ ms: '00:00', iguais: 1 });
    expect(await q(sql`SELECT id FROM audit_log WHERE id > ${desde} AND entity = 'complaints'`)).toHaveLength(
      0,
    );
    const avisos = async (id: number) =>
      q(
        sql`SELECT user_id FROM notifications WHERE id > ${notifDesde} AND module = 'rh' AND link = ${`index.php?m=rh&page=complaints&action=show&id=${id}`}`,
      );
    expect((await avisos(den.php)).map((n) => Number(n.user_id))).toContain(ids.comissao);
    expect(await avisos(den.app)).toHaveLength(0);
  });

  it('resposta do denunciante pelo acompanhamento sem login: a mesma mensagem (sem conta, na hora cheia), nenhuma auditoria', async () => {
    const desde = await ultimoAudit();
    const anonimo = new ClientePhp(php.url);
    await anonimo.get(`${PHP_RH}complaint_track`);
    const rp = await anonimo.postar(`${PHP_RH}complaint_track`, {
      protocol: cred.php.protocolo,
      key: cred.php.chave,
      reply: 'Complemento Lado-P do relato.',
    });
    expect(rp.corpo).toContain('Mensagem enviada à comissão.');
    const ra = await semRastro('/denuncias/resposta', {
      protocolo: cred.app.protocolo,
      chave: cred.app.chave,
      mensagem: 'Complemento Lado-A do relato.',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe('Mensagem enviada à comissão.');
    const msg = async (id: number) =>
      q(
        sql`SELECT author, user_id, body, DATE_FORMAT(created_at, '%i:%s') AS ms FROM rh_complaint_messages WHERE complaint_id = ${id} ORDER BY id`,
      );
    const mp = await msg(den.php);
    expect((await msg(den.app)).map((m) => sem(m))).toEqual(mp.map((m) => sem(m)));
    expect(mp).toEqual([
      { author: 'denunciante', user_id: null, body: 'Complemento Lado-P do relato.', ms: '00:00' },
    ]);
    expect(sem(await linhaDen(den.app), FORA_DEN)).toEqual(sem(await linhaDen(den.php), FORA_DEN));
    expect(await q(sql`SELECT id FROM audit_log WHERE id > ${desde} AND entity = 'complaints'`)).toHaveLength(
      0,
    );
  });

  it('mensagem da comissão: a mesma mensagem (menos a hora, XR206), a denúncia passa a "em apuração" com quem tratou, sem auditoria, mesmo aviso', async () => {
    const desde = await ultimoAudit();
    const rp = await clientes.comissao.postar(`${PHP_RH}complaints&action=message`, {
      id: String(den.php),
      body: 'Pergunta Lado-P da comissão.',
    });
    const ra = await app('comissao', 'POST', `/denuncias/${den.app}/mensagens`, {
      mensagem: 'Pergunta Lado-A da comissão.',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    expect(avisoPhp(rp)).toBe(MC.mensagemComissaoEnviada);
    const msg = async (id: number) =>
      q(
        sql`SELECT author, user_id, body FROM rh_complaint_messages WHERE complaint_id = ${id} AND author = 'comissao'`,
      );
    expect((await msg(den.app)).map((m) => sem(m))).toEqual((await msg(den.php)).map((m) => sem(m)));
    const la = await linhaDen(den.app);
    // responded_at: o PHP grava o segundo exato; o app, a hora cheia (revisão 1, seg1-03)
    expect(sem(la, [...FORA_DEN, 'responded_at'])).toEqual(
      sem(await linhaDen(den.php), [...FORA_DEN, 'responded_at']),
    );
    expect(String(la!.responded_at)).toMatch(/ \d{2}:00:00$/);
    expect(la).toMatchObject({ status: 'em_apuracao', handled_by: ids.comissao });
    expect(await auditoriaDesde(desde, 'comissao', {})).toEqual([]);
  });

  it('apuração: a mesma linha (resposta e encerramento presentes), a mesma auditoria de/para e o mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.comissao.postar(`${PHP_RH}complaints&action=update`, {
      id: String(den.php),
      status: 'concluida',
      internal_notes: 'Nota interna fictícia.',
      response: 'Conclusão fictícia da comissão.',
    });
    const auditPhp = await auditoriaDesde(desde, 'comissao', { den: den.php });
    desde = await ultimoAudit();
    const ra = await app('comissao', 'PUT', `/denuncias/${den.app}/apuracao`, {
      situacao: 'concluida',
      notasInternas: 'Nota interna fictícia.',
      conclusao: 'Conclusão fictícia da comissão.',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    const fora = [...FORA_DEN, 'responded_at', 'closed_at'];
    const lp = await linhaDen(den.php);
    const la = await linhaDen(den.app);
    expect(sem(la, fora)).toEqual(sem(lp, fora));
    for (const l of [lp!, la!]) {
      expect(l.responded_at).not.toBeNull();
      expect(l.closed_at).not.toBeNull();
    }
    // no app, só a hora cheia (revisão 1, seg1-03)
    expect(String(la!.responded_at)).toMatch(/ \d{2}:00:00$/);
    expect(String(la!.closed_at)).toMatch(/ \d{2}:00:00$/);
    expect(await auditoriaDesde(desde, 'comissao', { den: den.app })).toEqual(auditPhp);
    expect(auditPhp.map((a) => a.acao)).toEqual(['update']);
  });
});

// ---------------------------------------------------------------------------
describe('comunicados', () => {
  const com = { php: 0, app: 0 };
  const linkLeitura = (id: number) => `index.php?m=rh&page=my&action=announcement&id=${id}`;
  const linhaCom = async (id: number) => (await q(sql`SELECT * FROM rh_announcements WHERE id = ${id}`))[0];
  const fila = async (id: number) =>
    (
      await q(
        sql`SELECT to_email, subject, module, ref_type FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${id} ORDER BY to_email`,
      )
    ).map((m) => sem(m));
  const FORA_COM = ['published_at', 'notified_at', 'emailed_at'];

  it('criar já publicado: a mesma linha, as mesmas notificações e e-mails, a mesma auditoria e o mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}announcements&action=store`, {
      title: `${P}Comunicado Lado-P`,
      summary: 'Resumo fictício',
      body_html: '<p>Corpo <b>forte</b> do comunicado.</p>',
      type: 'urgente',
      department_id: String(depto),
      publish_now: '1',
      pinned: '1',
      show_in_portal: '1',
      send_email: '1',
    });
    com.php = Number(
      (await q(sql`SELECT id FROM rh_announcements WHERE title = ${`${P}Comunicado Lado-P`}`))[0]!.id,
    );
    const auditPhp = await auditoriaDesde(desde, 'rh', { com: com.php });
    desde = await ultimoAudit();
    const ra = await enviar('rh', 'POST', '/comunicados', {
      titulo: `${P}Comunicado Lado-A`,
      resumo: 'Resumo fictício',
      corpoHtml: '<p>Corpo <b>forte</b> do comunicado.</p>',
      tipo: 'urgente',
      departamentoId: String(depto),
      publicarAgora: '1',
      fixar: '1',
      portal: '1',
      enviarEmail: '1',
    });
    expect(ra.statusCode, ra.body).toBe(201);
    com.app = ra.json<{ id: number }>().id;
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    const lp = await linhaCom(com.php);
    const la = await linhaCom(com.app);
    expect(sem(la, FORA_COM)).toEqual(sem(lp, FORA_COM));
    for (const l of [lp!, la!]) for (const c of FORA_COM) expect(l[c], c).not.toBeNull();
    const nPhp = await avisosDoLink(linkLeitura(com.php), com.php);
    expect(nPhp.map((n) => n.user_id)).toEqual([ids.func]);
    expect(await avisosDoLink(linkLeitura(com.app), com.app)).toEqual(nPhp);
    // O e-mail vai a todo funcionário do setor com e-mail (com ou sem conta):
    // a funcionária e os dois novatos.
    const fPhp = await fila(com.php);
    expect(fPhp).toHaveLength(3);
    expect(await fila(com.app)).toEqual(fPhp);
    expect(await auditoriaDesde(desde, 'rh', { com: com.app })).toEqual(auditPhp);
    expect(auditPhp.map((a) => a.acao)).toEqual(['create']);
  });

  it('editar com departamento ativo: a mesma linha, a mesma auditoria, o mesmo aviso, sem notificar de novo', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}announcements&action=update`, {
      id: String(com.php),
      title: `${P}Comunicado Lado-P editado`,
      summary: 'Resumo novo',
      body_html: '<p>Corpo editado.</p>',
      type: 'informativo',
      department_id: String(depto),
      show_in_portal: '1',
      send_email: '1',
    });
    const auditPhp = await auditoriaDesde(desde, 'rh', { com: com.php });
    desde = await ultimoAudit();
    const ra = await enviar('rh', 'PUT', `/comunicados/${com.app}`, {
      titulo: `${P}Comunicado Lado-A editado`,
      resumo: 'Resumo novo',
      corpoHtml: '<p>Corpo editado.</p>',
      tipo: 'informativo',
      departamentoId: String(depto),
      portal: '1',
      enviarEmail: '1',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    expect(sem(await linhaCom(com.app), FORA_COM)).toEqual(sem(await linhaCom(com.php), FORA_COM));
    expect(await auditoriaDesde(desde, 'rh', { com: com.app })).toEqual(auditPhp);
    expect(auditPhp.map((a) => a.acao)).toEqual(['update']);
    expect(await avisosDoLink(linkLeitura(com.php), com.php)).toHaveLength(1);
    expect(await avisosDoLink(linkLeitura(com.app), com.app)).toHaveLength(1);
    expect(await fila(com.app)).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
describe('pesquisas', () => {
  const pes = { php: 0, app: 0, anonPhp: 0, anonApp: 0 };
  const perguntas = [
    { question: 'Nota geral', type: 'rating', required: '1' },
    { question: 'Escala', type: 'scale', min: '1', max: '5', min_label: 'Ruim', max_label: 'Ótimo' },
    { question: 'Recomenda?', type: 'yes_no', required: '1' },
    { question: 'Turno', type: 'choice', options: 'Manhã\nTarde' },
    { question: 'Benefícios', type: 'multiple', options: 'Creche\nPlano\nVale' },
    { question: 'Comentário', type: 'text', help_text: 'Opcional' },
    { question: 'Anos de casa', type: 'number' },
    { question: 'Admissão', type: 'date' },
  ];
  const camposPhp = (lista: typeof perguntas) => {
    const c: Record<string, string> = {};
    lista.forEach((p, i) => {
      for (const [k, v] of Object.entries(p)) c[`questions[${i}][${k}]`] = v;
    });
    return c;
  };
  const respostas = [
    '4',
    '3',
    'sim',
    'Tarde',
    ['Creche', 'Vale'],
    'Texto livre',
    '12',
    '2020-01-01',
  ] as const;
  const questoes = async (id: number) =>
    q(
      sql`SELECT id, question, type, CAST(options AS CHAR) AS options, required, help_text, sort_order FROM rh_survey_questions WHERE survey_id = ${id} ORDER BY sort_order, id`,
    );
  const FORA_PES = ['title', 'notified_at', 'emailed_at'];

  async function criar(lado: 'P' | 'A', anonima: boolean, lista: typeof perguntas) {
    const titulo = `${P}Pesquisa${anonima ? ' anônima' : ''} Lado-${lado}`;
    if (lado === 'P') {
      const r = await clientes.rh.postar(`${PHP_RH}surveys&action=store`, {
        title: titulo,
        description: 'Descrição fictícia',
        type: 'clima',
        status: 'ativa',
        anonymous: anonima ? '1' : undefined,
        department_id: String(depto),
        show_in_portal: '1',
        ...camposPhp(lista),
      });
      const id = Number((await q(sql`SELECT id FROM rh_surveys WHERE title = ${titulo}`))[0]!.id);
      return { id, aviso: avisoPhp(r) };
    }
    const r = await app('rh', 'POST', '/pesquisas', {
      titulo,
      descricao: 'Descrição fictícia',
      tipo: 'clima',
      situacao: 'ativa',
      anonima: anonima ? '1' : '',
      departamentoId: String(depto),
      portal: '1',
      perguntas: lista,
    });
    expect(r.statusCode, r.body).toBe(201);
    return { id: r.json<{ id: number }>().id, aviso: r.json<{ mensagem: string }>().mensagem };
  }

  async function responder(lado: 'P' | 'A', id: number, valores: readonly (string | readonly string[])[]) {
    const qs = await questoes(id);
    if (lado === 'P') {
      const c: Record<string, string | string[]> = { survey_id: String(id) };
      qs.forEach((x, i) => {
        const v = valores[i];
        if (v !== undefined) c[`answers[${String(x.id)}]`] = typeof v === 'string' ? v : [...v];
      });
      const r = await clientes.func.postar(`${PHP_RH}surveys&action=respond`, c);
      return avisoPhp(r);
    }
    const resp: Record<string, string | string[]> = {};
    qs.forEach((x, i) => {
      const v = valores[i];
      if (v !== undefined) resp[String(x.id)] = typeof v === 'string' ? v : [...v];
    });
    const r = await app('func', 'POST', `/pesquisas/${id}/respostas`, { respostas: resp });
    expect(r.statusCode, r.body).toBe(200);
    return r.json<{ mensagem: string }>().mensagem;
  }

  /** As respostas pela ordem da pergunta (sem ids nem datas). */
  const respostasDe = async (id: number) =>
    q(sql`
      SELECT q.sort_order, r.user_id, r.rating, r.answer
        FROM rh_survey_responses r JOIN rh_survey_questions q ON q.id = r.question_id
       WHERE r.survey_id = ${id} ORDER BY q.sort_order`);

  it('criar com os 8 tipos: a mesma pesquisa, as mesmas perguntas (options em JSON igual, ordem), notificações, auditoria e aviso', async () => {
    let desde = await ultimoAudit();
    const p = await criar('P', false, perguntas);
    pes.php = p.id;
    const auditPhp = await auditoriaDesde(desde, 'rh', { pes: p.id });
    desde = await ultimoAudit();
    const a = await criar('A', false, perguntas);
    pes.app = a.id;
    expect(a.aviso).toBe(p.aviso);
    expect(sem((await q(sql`SELECT * FROM rh_surveys WHERE id = ${a.id}`))[0], FORA_PES)).toEqual(
      sem((await q(sql`SELECT * FROM rh_surveys WHERE id = ${p.id}`))[0], FORA_PES),
    );
    const semIds = (l: Linha[]) =>
      l.map((x) => ({
        ...sem(x, ['survey_id']),
        options: x.options === null ? null : (JSON.parse(x.options as string) as unknown),
      }));
    const qp = await questoes(p.id);
    expect(qp.map((x) => x.type)).toEqual(perguntas.map((x) => x.type));
    expect(semIds(await questoes(a.id))).toEqual(semIds(qp));
    expect(await auditoriaDesde(desde, 'rh', { pes: a.id })).toEqual(auditPhp);
    const avisos = async (id: number) =>
      (
        await q(
          sql`SELECT user_id, module, type, title, message, link FROM notifications WHERE id > ${notifDesde} AND link LIKE ${`%page=my&action=survey&id=${id}`} ORDER BY user_id`,
        )
      ).map((n): Linha => ({ ...sem(n), link: String(n.link).replace(new RegExp(`id=${id}$`), 'id=<id>') }));
    const nPhp = await avisos(p.id);
    expect(nPhp.map((n) => n.user_id)).toEqual([ids.func]);
    expect(await avisos(a.id)).toEqual(nPhp);
  });

  it('responder identificada: as mesmas respostas (rating/answer por pergunta), a mesma participação, o mesmo aviso', async () => {
    await responder('P', pes.php, respostas);
    const avA = await responder('A', pes.app, respostas);
    // O PHP volta ao portal (index.php?m=rh&page=my#pesquisas), que mostra o
    // aviso fora do layout administrativo: compara com o texto do controlador
    // (C/SurveyController.php:254).
    expect(avA).toBe(RESPOSTA_REGISTRADA);
    const rp = await respostasDe(pes.php);
    expect(rp).toHaveLength(8);
    expect(rp.every((r) => Number(r.user_id) === ids.func)).toBe(true);
    expect(await respostasDe(pes.app)).toEqual(rp);
    const part = async (id: number) =>
      q(
        sql`SELECT user_id, completed_at IS NOT NULL AS feito FROM rh_survey_participations WHERE survey_id = ${id}`,
      );
    expect(await part(pes.app)).toEqual(await part(pes.php));
  });

  it('responder anônima (U4): resposta sem conta na data da pesquisa às 00:00 e id aleatório abaixo de 2^40; participação às 00:00:00', async () => {
    const curtas = [perguntas[0]!, perguntas[5]!];
    pes.anonPhp = (await criar('P', true, curtas)).id;
    pes.anonApp = (await criar('A', true, curtas)).id;
    await responder('P', pes.anonPhp, ['5', 'Sem identificação']);
    expect(await responder('A', pes.anonApp, ['5', 'Sem identificação'])).toBe(RESPOSTA_REGISTRADA);
    expect(await respostasDe(pes.anonApp)).toEqual(await respostasDe(pes.anonPhp));
    for (const id of [pes.anonPhp, pes.anonApp]) {
      const r = await q(sql`
        SELECT r.id, r.user_id, DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS em, DATE_FORMAT(s.created_at, '%Y-%m-%d') AS dia
          FROM rh_survey_responses r JOIN rh_surveys s ON s.id = r.survey_id WHERE r.survey_id = ${id}`);
      expect(r).toHaveLength(2);
      for (const x of r) {
        expect(x.user_id).toBeNull();
        expect(x.em).toBe(`${String(x.dia)} 00:00:00`);
        expect(BigInt(String(x.id)) < 2n ** 40n).toBe(true);
      }
      const [pa] = await q(
        sql`SELECT user_id, DATE_FORMAT(completed_at, '%H:%i:%s') AS h FROM rh_survey_participations WHERE survey_id = ${id}`,
      );
      expect(pa).toEqual({ user_id: ids.func, h: '00:00:00' });
    }
  });

  it('resultados no app: as linhas gravadas pelo PHP dão a mesma estatística que as gravadas pelo app', async () => {
    for (const [p, a] of [
      [pes.php, pes.app],
      [pes.anonPhp, pes.anonApp],
    ] as const) {
      const rp = await app('rh', 'GET', `/pesquisas/${p}/resultados`);
      const ra = await app('rh', 'GET', `/pesquisas/${a}/resultados`);
      expect(rp.statusCode, rp.body).toBe(200);
      const est = (r: typeof rp) => {
        const b = r.json<RH.ResultadoPesquisa>();
        return {
          taxa: b.taxa,
          perguntas: b.perguntas.map((x) => ({ ...x.estatistica, perguntaId: undefined })),
        };
      };
      expect(est(ra)).toEqual(est(rp));
    }
  });
});

// ---------------------------------------------------------------------------
describe('recrutamento', () => {
  const vaga = { php: 0, app: 0 };
  const cand = { php: 0, app: 0 };
  const etapas = async (id: number) =>
    q(
      sql`SELECT id, name, step_order, description FROM rh_recruitment_steps WHERE job_id = ${id} ORDER BY step_order`,
    );
  const linhaCand = async (id: number) =>
    (
      await q(sql`
        SELECT c.*, s.step_order AS etapa FROM rh_candidates c
          LEFT JOIN rh_recruitment_steps s ON s.id = c.current_step_id WHERE c.id = ${id}`)
    )[0];
  const FORA_CAND = [
    'job_id',
    'full_name',
    'email',
    'cpf',
    'access_token',
    'current_step_id',
    'lgpd_consent_at',
  ];

  it('criar vaga: a mesma linha, as mesmas 5 etapas, a mesma auditoria e o mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}recruitment&action=store`, {
      title: `${P}Vaga Lado-P`,
      description: 'Descrição fictícia',
      requirements: 'Requisitos fictícios',
      department_id: String(depto),
      status: 'aberta',
    });
    vaga.php = Number(
      (await q(sql`SELECT id FROM rh_recruitment_jobs WHERE title = ${`${P}Vaga Lado-P`}`))[0]!.id,
    );
    const auditPhp = await auditoriaDesde(desde, 'rh', { vaga: vaga.php });
    desde = await ultimoAudit();
    const ra = await app('rh', 'POST', '/recrutamento/vagas', {
      titulo: `${P}Vaga Lado-A`,
      descricao: 'Descrição fictícia',
      requisitos: 'Requisitos fictícios',
      departamentoId: String(depto),
      situacao: 'aberta',
    });
    expect(ra.statusCode, ra.body).toBe(201);
    vaga.app = ra.json<{ id: number }>().id;
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    expect(
      sem((await q(sql`SELECT * FROM rh_recruitment_jobs WHERE id = ${vaga.app}`))[0], ['title']),
    ).toEqual(sem((await q(sql`SELECT * FROM rh_recruitment_jobs WHERE id = ${vaga.php}`))[0], ['title']));
    const ep = await etapas(vaga.php);
    expect(ep).toHaveLength(5);
    expect((await etapas(vaga.app)).map((e) => sem(e))).toEqual(ep.map((e) => sem(e)));
    expect(await auditoriaDesde(desde, 'rh', { vaga: vaga.app })).toEqual(auditPhp);
  });

  it('candidatura pública: o mesmo candidato (aceite LGPD com o IP), a mesma linha de controle', async () => {
    const anonimo = new ClientePhp(php.url);
    await anonimo.get(`${PHP_RH}public_recruitment&action=apply&job_id=${vaga.php}`);
    const carimbo = String(Math.floor(Date.now() / 1000) - 10);
    const rp = await anonimo.postar(`${PHP_RH}public_recruitment&action=submit`, {
      job_id: String(vaga.php),
      website: '',
      form_ts: carimbo,
      full_name: `${P}Candidata Lado-P`,
      email: `${P}cand_lado_p@example.com`,
      cpf: cpfFicticio(84),
      area: 'Enfermagem',
      experience: 'Experiência fictícia',
      lgpd_consent: '1',
    });
    const mp = multipart({
      vagaId: String(vaga.app),
      nome: `${P}Candidata Lado-A`,
      email: `${P}cand_lado_a@example.com`,
      cpf: cpfFicticio(85),
      area: 'Enfermagem',
      experiencia: 'Experiência fictícia',
      aceite: '1',
      carimbo,
      site: '',
    });
    const ra = await publico('/candidaturas', mp.payload, mp.headers);
    expect(ra.statusCode, ra.body).toBe(201);
    const [cp] = await q(sql`SELECT id FROM rh_candidates WHERE email = ${`${P}cand_lado_p@example.com`}`);
    expect(cp, avisoPhp(rp)).toBeDefined();
    cand.php = Number(cp!.id);
    cand.app = Number(
      (await q(sql`SELECT id FROM rh_candidates WHERE email = ${`${P}cand_lado_a@example.com`}`))[0]!.id,
    );
    const lp = await linhaCand(cand.php);
    const la = await linhaCand(cand.app);
    expect(sem(la, FORA_CAND)).toEqual(sem(lp, FORA_CAND));
    expect(lp!.lgpd_consent_at).not.toBeNull();
    expect(la!.lgpd_consent_at).not.toBeNull();
    const ctl = async (email: string, vagaId: number) =>
      (await q(sql`SELECT ip_address, job_id FROM rh_public_submissions WHERE email = ${email}`)).map(
        (l) => ({
          ip: l.ip_address,
          vaga: Number(l.job_id) === vagaId,
        }),
      );
    expect(await ctl(`${P}cand_lado_a@example.com`, vaga.app)).toEqual(
      await ctl(`${P}cand_lado_p@example.com`, vaga.php),
    );
  });

  it('mover para a 2ª etapa: o mesmo candidato e progresso, a mesma auditoria e o mesmo aviso', async () => {
    const [, e2p] = await etapas(vaga.php);
    const [, e2a] = await etapas(vaga.app);
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}recruitment&action=move_candidate`, {
      candidate_id: String(cand.php),
      step_id: String(e2p!.id),
      job_id: String(vaga.php),
      notes: 'Nota do movimento',
    });
    const auditPhp = await auditoriaDesde(desde, 'rh', { cand: cand.php });
    desde = await ultimoAudit();
    const ra = await app('rh', 'POST', `/recrutamento/vagas/${vaga.app}/mover`, {
      candidatoId: cand.app,
      etapaId: e2a!.id,
      notas: 'Nota do movimento',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    expect(sem(await linhaCand(cand.app), FORA_CAND)).toEqual(sem(await linhaCand(cand.php), FORA_CAND));
    expect((await linhaCand(cand.app))!.etapa).toBe(2);
    const prog = async (id: number) =>
      (
        await q(sql`
          SELECT s.step_order, p.status, p.notes, p.evaluated_by, p.evaluated_at IS NOT NULL AS avaliado
            FROM rh_candidate_progress p JOIN rh_recruitment_steps s ON s.id = p.step_id WHERE p.candidate_id = ${id} ORDER BY p.id`)
      ).map((l) => sem(l));
    expect(await prog(cand.app)).toEqual(await prog(cand.php));
    expect(await auditoriaDesde(desde, 'rh', { cand: cand.app })).toEqual(auditPhp);
  });

  it('avaliar reprovado com nota: as mesmas notas, banco de talentos, auditoria e aviso', async () => {
    const [, e2a] = await etapas(vaga.app);
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}recruitment&action=evaluate_candidate`, {
      candidate_id: String(cand.php),
      candidate_status: 'reprovado',
      job_id: String(vaga.php),
      notes: 'Perfil não atende',
    });
    const auditPhp = await auditoriaDesde(desde, 'rh', { cand: cand.php });
    desde = await ultimoAudit();
    const ra = await app('rh', 'POST', `/recrutamento/vagas/${vaga.app}/avaliar`, {
      candidatoId: cand.app,
      etapaId: e2a!.id,
      resultado: 'reprovado',
      notas: 'Perfil não atende',
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    const la = await linhaCand(cand.app);
    expect(sem(la, FORA_CAND)).toEqual(sem(await linhaCand(cand.php), FORA_CAND));
    expect(la).toMatchObject({ status: 'reprovado', in_talent_pool: 1 });
    expect(String(la!.notes)).toMatch(/\n\d{2}\/\d{2}\/\d{4}: Perfil não atende$/);
    expect(await auditoriaDesde(desde, 'rh', { cand: cand.app })).toEqual(auditPhp);
  });

  it('banco de talentos: a linha do candidato no CSV é a mesma nos dois lados', async () => {
    const rp = await clientes.rh.baixar(`${PHP_RH}talent_pool&action=export`);
    expect(rp.status).toBe(200);
    const ra = await app('rh', 'GET', '/banco-de-talentos/exportar.csv');
    expect(ra.statusCode, ra.body).toBe(200);
    const linhaDe = (csv: string, email: string) => csv.split(/\r?\n/).find((l) => l.includes(email)) ?? '';
    const cabecalho = (csv: string) => csv.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
    const csvP = rp.bytes.toString('utf8');
    const csvA = ra.rawPayload.toString('utf8');
    expect(csvA.startsWith('\uFEFF')).toBe(csvP.startsWith('\uFEFF'));
    expect(cabecalho(csvA)).toBe(cabecalho(csvP));
    const lp = linhaDe(csvP, `${P}cand_lado_p@example.com`);
    expect(lp).not.toBe('');
    const tira = (l: string) => String(neutro(l)).replace(/000\.000\.0\d\d-\d\d|000000\d{5}/g, '<cpf>');
    expect(tira(linhaDe(csvA, `${P}cand_lado_a@example.com`))).toBe(tira(lp));
  });
});

// ---------------------------------------------------------------------------
describe('onboarding', () => {
  const mod = { php: 0, app: 0 };
  const itens = async (id: number) =>
    q(
      sql`SELECT id, title, description, responsible_role, sort_order FROM rh_onboarding_template_items WHERE template_id = ${id} ORDER BY sort_order`,
    );
  const progresso = async (emp: number) =>
    q(sql`
      SELECT p.id, i.sort_order, p.completed, p.completed_by, p.completed_at IS NOT NULL AS feito, p.notes
        FROM rh_onboarding_progress p JOIN rh_onboarding_template_items i ON i.id = p.item_id
       WHERE p.employee_id = ${emp} ORDER BY i.sort_order`);

  it('modelo com itens: a mesma linha, os mesmos itens, a mesma auditoria e o mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}onboarding&action=store_template`, {
      name: `${P}Modelo Lado-P`,
      type: 'onboarding',
      department_id: String(depto),
      'items[0][title]': 'Entregar crachá',
      'items[0][description]': 'Na recepção',
      'items[0][role]': 'RH',
      'items[1][title]': 'Treinamento inicial',
      'items[1][description]': '',
      'items[1][role]': 'Gestor',
    });
    mod.php = Number(
      (await q(sql`SELECT id FROM rh_onboarding_templates WHERE name = ${`${P}Modelo Lado-P`}`))[0]!.id,
    );
    const auditPhp = await auditoriaDesde(desde, 'rh', { mod: mod.php });
    desde = await ultimoAudit();
    const ra = await app('rh', 'POST', '/onboarding/modelos', {
      nome: `${P}Modelo Lado-A`,
      tipo: 'onboarding',
      departamentoId: String(depto),
      itens: [
        { titulo: 'Entregar crachá', descricao: 'Na recepção', responsavel: 'RH' },
        { titulo: 'Treinamento inicial', descricao: '', responsavel: 'Gestor' },
      ],
    });
    expect(ra.statusCode, ra.body).toBe(201);
    mod.app = ra.json<{ id: number }>().id;
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    expect(
      sem((await q(sql`SELECT * FROM rh_onboarding_templates WHERE id = ${mod.app}`))[0], ['name']),
    ).toEqual(sem((await q(sql`SELECT * FROM rh_onboarding_templates WHERE id = ${mod.php}`))[0], ['name']));
    const ip = await itens(mod.php);
    expect(ip).toHaveLength(2);
    // XRI202: a descrição vazia fica '' (o app gravava NULL).
    expect(ip[1]!.description).toBe('');
    expect((await itens(mod.app)).map((i) => sem(i))).toEqual(ip.map((i) => sem(i)));
    expect(await auditoriaDesde(desde, 'rh', { mod: mod.app })).toEqual(auditPhp);
  });

  it('atribuir e marcar: o mesmo progresso, a mesma auditoria e o mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await clientes.rh.postar(`${PHP_RH}onboarding&action=assign_store`, {
      employee_id: String(eOnbP),
      template_id: String(mod.php),
    });
    /** O registro com o alvo e o modelo trocados por nomes (os ids dos dois podem coincidir). */
    const atribuicao = async (de: number, func: number, modelo: number) =>
      (await auditoriaDesde(de, 'rh', {})).map((a) => {
        const d = JSON.parse(a.detalhes) as { new?: { template_id?: number } };
        if (d.new?.template_id === modelo) d.new.template_id = -1;
        return { ...a, alvo: a.alvo === String(func) ? '<func>' : a.alvo, detalhes: d };
      });
    const auditPhp = await atribuicao(desde, eOnbP, mod.php);
    desde = await ultimoAudit();
    const ra = await app('rh', 'POST', '/onboarding/atribuicoes', {
      funcionarioId: eOnbA,
      modeloId: mod.app,
    });
    expect(ra.statusCode, ra.body).toBe(200);
    expect(ra.json<{ mensagem: string }>().mensagem).toBe(avisoPhp(rp));
    // XRI203: sem "old" quando não há dados antigos, como o AuditLog::log do RH.
    expect(await atribuicao(desde, eOnbA, mod.app)).toEqual(auditPhp);
    expect(auditPhp[0]!.detalhes).toEqual({ new: { template_id: -1, items: 2 } });
    const pp = await progresso(eOnbP);
    expect(pp).toHaveLength(2);
    expect((await progresso(eOnbA)).map((l) => sem(l))).toEqual(pp.map((l) => sem(l)));

    desde = await ultimoAudit();
    await clientes.rh.postar(`${PHP_RH}onboarding&action=toggle_item`, {
      progress_id: String(pp[0]!.id),
      employee_id: String(eOnbP),
    });
    const auditPhpT = await auditoriaDesde(desde, 'rh', { prog: Number(pp[0]!.id) });
    desde = await ultimoAudit();
    const pa = await progresso(eOnbA);
    const rt = await app('rh', 'POST', `/onboarding/progresso/${String(pa[0]!.id)}/alternar`, {});
    expect(rt.statusCode, rt.body).toBe(200);
    expect(await auditoriaDesde(desde, 'rh', { prog: Number(pa[0]!.id) })).toEqual(auditPhpT);
    const depoisP = await progresso(eOnbP);
    expect((await progresso(eOnbA)).map((l) => sem(l))).toEqual(depoisP.map((l) => sem(l)));
    expect(depoisP[0]).toMatchObject({ completed: 1, completed_by: ids.rh, feito: 1 });
  });
});

describe('aniversariantes', () => {
  // XRI203 (etapa Integrar): a auditoria do cartaz e da passagem ao modo
  // avançado sem "old" — o BirthdayController passa old = null e o AuditLog::log
  // do RH só grava "old" quando há dados antigos.
  it('cartaz: a mesma auditoria "export" (mês e ano, sem "old")', async () => {
    let desde = await ultimoAudit();
    await clientes.rh.get(`${PHP_RH}birthdays&action=print&month=12&year=2026`);
    const auditPhp = await auditoriaDesde(desde, 'rh', {});
    desde = await ultimoAudit();
    const ra = await app('rh', 'GET', '/aniversariantes/cartaz?mes=12&ano=2026');
    expect(ra.statusCode, ra.body).toBe(200);
    expect(auditPhp).toHaveLength(1);
    expect(JSON.parse(auditPhp[0]!.detalhes)).toEqual({ new: { month: 12, year: 2026 } });
    expect(await auditoriaDesde(desde, 'rh', {})).toEqual(auditPhp);
  });

  it('modo avançado: a mesma auditoria "configure" (sem "old")', async () => {
    const guardadas = await q(
      sql`SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`,
    );
    try {
      let desde = await ultimoAudit();
      await clientes.rh.postar('index.php?m=admin&a=module&slug=rh&tab=birthdays&action=to_advanced', {
        title: 'Aniversariantes de {{mes}}',
        model: 'cards',
        columns: '3',
        show_photo: '1',
        order: 'day',
      });
      const auditPhp = await auditoriaDesde(desde, 'rh', {});
      desde = await ultimoAudit();
      const ra = await app('rh', 'POST', '/config/aniversariantes/avancado', {
        modo: 'visual',
        layoutId: 0,
        titulo: 'Aniversariantes de {{mes}}',
        introHtml: '',
        itemHtml: '',
        css: '',
        mostrarFoto: true,
        ordem: 'day',
        visual: { model: 'cards', columns: 3 },
      });
      expect(ra.statusCode, ra.body).toBe(200);
      expect(auditPhp).toHaveLength(1);
      expect(JSON.parse(auditPhp[0]!.detalhes)).toEqual({ new: { mode: 'avancado' } });
      expect(await auditoriaDesde(desde, 'rh', {})).toEqual(auditPhp);
    } finally {
      await db().execute(sql`DELETE FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`);
      for (const g of guardadas) {
        await db().execute(
          sql`INSERT INTO settings (setting_key, setting_value) VALUES (${g.setting_key}, ${g.setting_value})`,
        );
      }
    }
  });
});
