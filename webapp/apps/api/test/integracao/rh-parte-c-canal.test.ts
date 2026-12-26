/**
 * Integração do canal de denúncias e da rotina da parte (c) do RH
 * (docs/porte-rh-parte-c.md §7.4, §7.7): o bilhete de uso único (XR202), a
 * abertura no contexto sem rastro (sem conta, sem IP, hora cheia, anexo
 * renomeado), o recibo só na resposta (XR201), a consulta e a resposta só por
 * POST (XR205), as falhas contadas sem IP (XR204), a comissão (lista,
 * apuração, mensagens com a hora cheia: XR206), o administrador global com
 * RH_CANAL_ADMIN_GLOBAL=nao (XR209), o passo `canal` da rh-rotina (XR203) e
 * o passo `aniversarios` (só contagens: XR222). Varre o Redis e o log atrás
 * do protocolo, da chave e do endereço.
 */
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { passoAniversarios } from '../../src/modulos/rh/aniversariantes';
import { CHAVE_ULTIMA_HORA_DO_CANAL, PASTA_ESPERA_DO_CANAL, passoCanal } from '../../src/modulos/rh/canal';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';

const P = 'rh6k_';
const SENHA = 'Senha@Forte1';
type Quem = 'admin' | 'comissao' | 'func' | 'nada';
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let ambNao: AmbienteTeste;
let pasta = '';
const logs: string[] = [];
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(c)) as unknown as [Linha[]])[0];
}
let recibo: RH.ReciboDenuncia;
let denunciaId = 0;
let fAniversario = 0;

const coletor = () =>
  new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6k-'));
  const extra = {
    UPLOADS_DIR: join(pasta, 'uploads'),
    STORAGE_DIR: join(pasta, 'storage'),
    RH_CANAL_FALHAS_LIMITE: '3',
  };
  // O log no nível mais verboso (§7.7, item 3: "nem com o nível de
  // depuração"): as rotas do canal são silenciosas pela rota, não pelo nível.
  amb = await montarAmbiente({ extra, logger: { level: 'trace', stream: coletor() } });
  ambNao = await montarAmbiente({ extra: { ...extra, RH_CANAL_ADMIN_GLOBAL: 'nao' } });
  await limparFixtures(db(), P);
  await db().execute(sql`DELETE FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`);
  const hash = await gerarHashSenha(SENHA);
  const chaves: Record<Exclude<Quem, 'admin' | 'nada'>, string[]> = {
    comissao: ['complaints.view', 'complaints.respond'],
    func: ['my.view', 'complaints.create', 'birthdays.view'],
  };
  for (const quem of ['admin', 'comissao', 'func', 'nada'] as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: quem === 'admin',
    });
    if (quem === 'nada') await conceder(db(), 'user', ids[quem], 'intranet', ['documents.view']);
    else if (quem !== 'admin') await conceder(db(), 'user', ids[quem], 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  if (denunciaId) await db().execute(sql`DELETE FROM rh_complaints WHERE id = ${denunciaId}`);
  await db().execute(
    sql`DELETE FROM notifications WHERE (module = 'rh' AND link LIKE 'index.php?m=rh&page=complaints%' AND user_id IN (${ids.admin}, ${ids.comissao})) OR title = 'Aniversariante(s) do dia!'`,
  );
  if (fAniversario) await db().execute(sql`DELETE FROM rh_employees WHERE id = ${fAniversario}`);
  await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh' AND entity = 'complaints'`);
  await db().execute(sql`DELETE FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`);
  await limparFixtures(db(), P);
  await ambNao?.encerrar();
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

const rh = (quem: Quem, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, a = amb) =>
  a.app.inject({
    method,
    url: `${API}/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });
const semRastro = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/sem-rastro/rh${url}`,
    payload: payload as Record<string, unknown>,
    headers: { origin: amb.deps.config.origem, ...headers },
  });

describe('canal: bilhete, abertura sem rastro e recibo (XR201, XR202, XR207)', () => {
  it('abre com o bilhete; o reuso dá 403; a linha não tem conta nem IP e leva a hora cheia', async () => {
    const b = await rh('func', 'POST', '/denuncias/bilhete', {});
    expect(b.statusCode, b.body).toBe(200);
    const { bilhete } = b.json<{ bilhete: string }>();
    const campos = {
      bilhete,
      categoria: 'assedio_moral',
      assunto: 'Assunto fictício',
      relato: 'Relato fictício com mais de vinte caracteres.',
      consentimento: '1',
    };
    const mp = multipart(campos, {
      anexo: { nome: 'prova-nome-real.png', tipo: 'image/png', bytes: PNG_1PX },
    });
    const r = await semRastro('/denuncias', mp.payload, {
      ...mp.headers,
      cookie: `unificar_sessao=${sessoes.func.cookie}`,
      'x-forwarded-for': '203.0.113.9',
    });
    expect(r.statusCode, r.body).toBe(201);
    recibo = r.json<RH.ReciboDenuncia>();
    expect(recibo.protocolo).toMatch(RH.PROTOCOLO_DENUNCIA);
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(String(r.headers['cache-control'])).toContain('no-store');
    const reuso = multipart(campos);
    expect((await semRastro('/denuncias', reuso.payload, reuso.headers)).statusCode).toBe(403);
    const [l] = await q(
      sql`SELECT id, DATE_FORMAT(created_at, '%i:%s') AS ms, attachment_name, attachment_path, key_hash FROM rh_complaints WHERE protocol = ${recibo.protocolo}`,
    );
    denunciaId = Number(l!.id);
    expect(l!.ms).toBe('00:00');
    expect(l!.attachment_name).toBe('anexo.png');
    expect(String(l!.attachment_path)).not.toContain('prova');
    expect(String(l!.key_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(l!.key_hash)).not.toBe(recibo.chave);
    const cols = (await q(sql`SHOW COLUMNS FROM rh_complaints`)).map((c) => String(c.Field));
    expect(cols.some((c) => /user_id|employee_id|ip/.test(c))).toBe(false);
    // A pasta do anexo: o arquivo com nome aleatório e o mtime truncado na
    // hora, na área de espera até a hora seguinte (revisão 1, seg1-04): na
    // pasta final ainda não há nada, e o token já aponta para lá.
    const dir = join(pasta, 'storage', 'uploads', 'rh', 'complaints');
    expect(readdirSync(dir).filter((n) => !n.startsWith('.'))).toEqual([]);
    const espera = join(dir, PASTA_ESPERA_DO_CANAL);
    const [arq] = readdirSync(espera);
    expect(arq).toMatch(/^[0-9a-f]{40}\.png$/);
    expect(String(l!.attachment_path)).toBe(`storage/uploads/complaints/${arq}`);
    expect(statSync(join(espera, arq!)).mtime.getUTCMinutes()).toBe(0);
    // Nenhuma auditoria nem notificação no pedido (XR203).
    expect(await q(sql`SELECT id FROM audit_log WHERE entity = 'complaints'`)).toHaveLength(0);
    expect(
      await q(sql`SELECT id FROM notifications WHERE link LIKE ${`%id=${denunciaId}`} AND module = 'rh'`),
    ).toHaveLength(0);
  });
});

describe('canal: consulta e resposta só por POST (XR204, XR205)', () => {
  it('acerta, erra (sem login_attempts nem IP no Redis) e responde', async () => {
    const ok = await semRastro('/denuncias/consulta', { protocolo: recibo.protocolo, chave: recibo.chave });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<{ denuncia: RH.DenunciaConsultada }>().denuncia.situacao).toBe('nova');
    const tentativas = Number((await q(sql`SELECT COUNT(*) AS n FROM login_attempts`))[0]!.n);
    for (let i = 0; i < 4; i++) {
      const r = await semRastro(
        '/denuncias/consulta',
        { protocolo: recibo.protocolo, chave: 'ERRADA' },
        { 'x-unificar-canal-origem': '198.51.100.7' },
      );
      expect(r.statusCode).toBe(422);
    }
    const bloqueio = await semRastro(
      '/denuncias/consulta',
      { protocolo: recibo.protocolo, chave: 'ERRADA' },
      { 'x-unificar-canal-origem': '198.51.100.7' },
    );
    expect(bloqueio.json<{ mensagem: string }>().mensagem).toBe(RH.MENSAGENS_RH_PARTE_C.muitasTentativas);
    expect(Number((await q(sql`SELECT COUNT(*) AS n FROM login_attempts`))[0]!.n)).toBe(tentativas);
    const r = await semRastro('/denuncias/resposta', {
      protocolo: recibo.protocolo,
      chave: recibo.chave,
      mensagem: 'Complemento fictício.',
    });
    expect(r.statusCode, r.body).toBe(200);
    const [m] = await q(
      sql`SELECT user_id, DATE_FORMAT(created_at, '%i:%s') AS ms FROM rh_complaint_messages WHERE complaint_id = ${denunciaId}`,
    );
    expect(m!.user_id).toBeNull();
    expect(m!.ms).toBe('00:00');
    expect(
      (
        await amb.app.inject({
          method: 'GET',
          url: `${API}/sem-rastro/rh/denuncias/consulta?protocolo=${recibo.protocolo}`,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('canal: comissão (RHC17–RHC20, XR206, XR209)', () => {
  it('lista, detalhe, apuração auditada e mensagem com hora cheia', async () => {
    const l = (await rh('comissao', 'GET', '/denuncias')).json<{ denuncias: RH.DenunciaDaLista[] }>();
    expect(l.denuncias.some((d) => d.id === denunciaId)).toBe(true);
    const d = await rh('comissao', 'GET', `/denuncias/${denunciaId}`);
    expect(d.statusCode).toBe(200);
    // seg1-04: o anexo ainda na área de espera já baixa pela comissão
    const anexo = await rh('comissao', 'GET', `/arquivos/complaint/${denunciaId}`);
    expect(anexo.statusCode, anexo.body).toBe(200);
    const ap = await rh('comissao', 'PUT', `/denuncias/${denunciaId}/apuracao`, {
      situacao: 'em_apuracao',
      notasInternas: 'nota',
      conclusao: '',
    });
    expect(ap.statusCode, ap.body).toBe(200);
    const [aud] = await q(
      sql`SELECT details FROM audit_log WHERE entity = 'complaints' AND entity_id = ${String(denunciaId)}`,
    );
    expect(JSON.parse(String(aud!.details))).toEqual({
      old: { status: 'nova' },
      new: { status: 'em_apuracao' },
    });
    const msg = await rh('comissao', 'POST', `/denuncias/${denunciaId}/mensagens`, {
      mensagem: 'Pergunta da comissão.',
    });
    expect(msg.statusCode, msg.body).toBe(200);
    const [m] = await q(
      sql`SELECT DATE_FORMAT(created_at, '%i:%s') AS ms FROM rh_complaint_messages WHERE complaint_id = ${denunciaId} AND author = 'comissao'`,
    );
    expect(m!.ms).toBe('00:00');
    expect((await rh('func', 'GET', '/denuncias')).statusCode).toBe(403);
  });

  it('RH_CANAL_ADMIN_GLOBAL=nao: o administrador sem a chave dada recebe 403', async () => {
    const s = (await entrar(ambNao.app, `${P}admin`, SENHA)).sessao!;
    const r = await ambNao.app.inject({ method: 'GET', url: `${API}/rh/denuncias`, ...comSessao(s) });
    expect(r.statusCode).toBe(403);
    const c = (await entrar(ambNao.app, `${P}comissao`, SENHA)).sessao!;
    expect(
      (await ambNao.app.inject({ method: 'GET', url: `${API}/rh/denuncias`, ...comSessao(c) })).statusCode,
    ).toBe(200);
  });
});

describe('rotina: passo canal (XR203) e passo aniversarios (XR222)', () => {
  it('notifica a comissão com created_at = a hora cheia encerrada; repetir não duplica', async () => {
    await db().execute(
      sql`UPDATE rh_complaints SET created_at = DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') WHERE id = ${denunciaId}`,
    );
    await db().execute(
      sql`UPDATE rh_complaint_messages SET created_at = DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') WHERE complaint_id = ${denunciaId}`,
    );
    // A hora do envio já passou (agora + 1 h): o anexo sai da área de espera
    // para a pasta final, com as datas na hora cheia (revisão 1, seg1-04).
    const dir = join(pasta, 'storage', 'uploads', 'rh', 'complaints');
    const r1 = await passoCanal({
      db: db(),
      config: amb.deps.config,
      simular: false,
      pastaDenuncias: dir,
      agora: Date.now() + 3_600_000,
    });
    expect(r1.canalDenuncias).toBeGreaterThanOrEqual(1);
    expect(r1.canalAnexos).toBe(1);
    expect(readdirSync(join(dir, PASTA_ESPERA_DO_CANAL))).toEqual([]);
    const [final] = readdirSync(dir).filter((n) => !n.startsWith('.'));
    expect(final).toMatch(/^[0-9a-f]{40}\.png$/);
    const st = statSync(join(dir, final!));
    expect(st.mtime.getUTCMinutes()).toBe(0);
    expect(st.mtime.getUTCSeconds()).toBe(0);
    // o download da comissão acha o arquivo na pasta final
    const baixado = await rh('comissao', 'GET', `/arquivos/complaint/${denunciaId}`);
    expect(baixado.statusCode, baixado.body).toBe(200);
    const ns = await q(
      sql`SELECT user_id, title, DATE_FORMAT(created_at, '%i:%s') AS ms FROM notifications WHERE module = 'rh' AND link = ${`index.php?m=rh&page=complaints&action=show&id=${denunciaId}`}`,
    );
    expect(ns.map((n) => Number(n.user_id))).toEqual(expect.arrayContaining([ids.comissao, ids.admin]));
    expect(ns.every((n) => n.ms === '00:00')).toBe(true);
    expect(ns.some((n) => n.title === `Nova denúncia ${recibo.protocolo}`)).toBe(true);
    const antes = ns.length;
    // carga1-03: a 2ª rodada na mesma hora não relê as horas já tratadas
    const r2 = await passoCanal({ db: db(), config: amb.deps.config, simular: false });
    expect(r2.canalDenuncias).toBe(0);
    await db().execute(sql`DELETE FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`);
    // e, sem o marcador, a janela de 72 horas não duplica o aviso já gravado
    await passoCanal({ db: db(), config: amb.deps.config, simular: false });
    const depois = await q(
      sql`SELECT id FROM notifications WHERE module = 'rh' AND link = ${`index.php?m=rh&page=complaints&action=show&id=${denunciaId}`}`,
    );
    expect(depois).toHaveLength(antes);
  });

  it('aniversários: um aviso por conta por dia; o relatório só tem contagens', async () => {
    const hoje = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 10);
    const mmdd = hoje.slice(5);
    if (mmdd === '02-29') return;
    await db().execute(
      sql`INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, contract_type, status) VALUES (${`${P}Aniversariante`}, '00000009191', ${`1990-${mmdd}`}, '2020-01-01', 'CLT', 'ativo')`,
    );
    fAniversario = Number(
      (await q(sql`SELECT id FROM rh_employees WHERE cpf = '00000009191' ORDER BY id DESC LIMIT 1`))[0]!.id,
    );
    const r = await passoAniversarios({ db: db(), simular: false });
    expect(Object.keys(r).sort()).toEqual(['aniversariantes', 'avisosAniversario']);
    expect(r.aniversariantes).toBeGreaterThanOrEqual(1);
    expect(r.avisosAniversario).toBeGreaterThanOrEqual(2);
    const [n] = await q(
      sql`SELECT message, link FROM notifications WHERE user_id = ${ids.func} AND title = 'Aniversariante(s) do dia!'`,
    );
    expect(String(n!.message)).toContain(`${P}Aniversariante`);
    expect(n!.link).toBe(`index.php?m=rh&page=birthdays&month=${Number(hoje.slice(5, 7))}`);
    expect((await passoAniversarios({ db: db(), simular: false })).avisosAniversario).toBe(0);
  });
});

describe('§7.7: nada do canal no Redis nem no log', () => {
  it('nenhuma chave nem valor do Redis com o protocolo, a chave ou o endereço; o log sem eles', async () => {
    const prefixo = amb.deps.config.REDIS_PREFIX;
    const chaves = await amb.deps.redis.keys(`${prefixo}*`);
    for (const c of chaves) {
      expect(c).not.toContain(recibo.protocolo);
      expect(c).not.toContain('198.51.100.7');
      const tipo = await amb.deps.redis.type(c.slice(prefixo.length));
      if (tipo === 'string') {
        const v = String(await amb.deps.redis.get(c.slice(prefixo.length)));
        expect(v).not.toContain(recibo.chave);
        expect(v).not.toContain(recibo.protocolo);
        expect(v).not.toContain('198.51.100.7');
      }
    }
    const tudo = logs.join('');
    expect(tudo).not.toContain(recibo.protocolo);
    expect(tudo).not.toContain(recibo.chave);
    expect(tudo).not.toContain('198.51.100.7');
    expect(tudo).not.toContain('sem-rastro');
    expect(tudo).not.toContain('denuncias/bilhete');
  });
});
