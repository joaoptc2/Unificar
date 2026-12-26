/**
 * Regressões da revisão 1 da parte (c) do RH (docs/porte-rh-parte-c.md
 * §17.11, "Revisão, rodada 1"): cada caso falhava com o defeito e passa com
 * a correção.
 *
 *  - canal: o bilhete não deixa marca nem prazo relativo no Redis e não
 *    renova a sessão (seg1-01); cota por conta com teto global que reserva o
 *    primeiro bilhete de cada conta (seg1-02, carga1-05); as datas da
 *    denúncia só com a hora cheia (seg1-03; a mensagem da comissão
 *    conferida sozinha, antes da apuração, desde a correção das correções,
 *    §20); abertura sem bilhete válido não toca o disco (seg1-07); o passo
 *    `canal` com marcador (carga1-03, carga1-07), conta mensagens (fid1-05)
 *    e procura o aviso pelo índice de user_id (carga1-04);
 *  - candidatura pública: vaga encerrada antes da duplicidade, que conta no
 *    teto (seg1-05); envios simultâneos (carga1-01); nome "0" (fid1-04);
 *  - pesquisas: texto "0" nas estatísticas (fid1-01); anonimização sem JOIN
 *    por instante nem por vizinhança de id (seg1-06);
 *  - vaga e onboarding com "0" (fid1-02, fid1-03);
 *  - despacho que falha não deixa a marca de enviado (carga1-02);
 *  - prévia do cartaz: uma por pessoa e com teto (carga1-06).
 *
 * Dados fictícios.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { passoAniversarios } from '../../src/modulos/rh/aniversariantes';
import { CHAVE_ULTIMA_HORA_DO_CANAL, PASTA_ESPERA_DO_CANAL, passoCanal } from '../../src/modulos/rh/canal';
import { MENSAGENS_ONBOARDING } from '../../src/modulos/rh/onboarding';
import { MENSAGENS_RECRUTAMENTO } from '../../src/modulos/rh/recrutamento';
import { MENSAGEM_PREVIA_GRANDE } from '../../src/modulos/rh/rotasAniversariantes';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { espiarBanco } from '../apoio/espiaoDoBanco';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';

const P = 'rh6r_';
const SENHA = 'Senha@Forte1';
const MC = RH.MENSAGENS_RH_PARTE_C;
type Quem = 'funcA' | 'funcB' | 'funcC' | 'comissao' | 'gestor';
const CHAVES: Record<Quem, string[]> = {
  funcA: ['my.view', 'complaints.create', 'surveys.view'],
  funcB: ['my.view', 'complaints.create'],
  funcC: ['my.view', 'complaints.create'],
  comissao: ['complaints.view', 'complaints.respond'],
  gestor: [
    'announcements.view',
    'announcements.create',
    'announcements.edit',
    'surveys.view',
    'surveys.create',
    'surveys.edit',
    'recruitment.view',
    'recruitment.create',
    'recruitment.edit',
    'onboarding.view',
    'onboarding.edit',
    'onboarding.manage_templates',
    'birthdays.view',
    'birthdays.configure',
    'employees.view',
    'employees.delete',
  ],
};
const ids = {} as Record<Quem, number>;
const sessoes = {} as Record<Quem, Sessao>;
const sessoesTeto = {} as Partial<Record<Quem, Sessao>>;
let amb: AmbienteTeste;
let ambTeto: AmbienteTeste;
let pasta = '';
const denuncias: number[] = [];
let dep = 0;
let fA = 0;
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(c)) as unknown as [Linha[]])[0];
}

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

/** As cotas são por hora cheia: não começar um caso a segundos da virada. */
async function longeDaVirada(): Promise<void> {
  const resto = 3_600_000 - (Date.now() % 3_600_000);
  if (resto < 30_000) await new Promise((ok) => setTimeout(ok, resto + 1_000));
}

/**
 * No primeiro segundo da hora, NOW() já termina em `:00:00` e um NOW() no
 * lugar da hora cheia passaria despercebido: esperar esse segundo passar
 * (pelo relógio do banco, que é quem grava).
 */
async function foraDoPrimeiroSegundo(): Promise<void> {
  const [l] = await q(sql`SELECT DATE_FORMAT(NOW(), '%i:%s') AS ms`);
  if (String(l!.ms) === '00:00') await new Promise((ok) => setTimeout(ok, 1_100));
}

async function limpar(): Promise<void> {
  await db().execute(sql`DROP TRIGGER IF EXISTS rh6r_falha_aviso`);
  await db().execute(sql`DROP TRIGGER IF EXISTS rh6r_falha_email`);
  if (denuncias.length) {
    const lista = sql.join(
      denuncias.map((d) => sql`${d}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_complaints WHERE id IN (${lista})`);
    for (const d of denuncias) {
      await db().execute(
        sql`DELETE FROM notifications WHERE module = 'rh' AND link = ${`index.php?m=rh&page=complaints&action=show&id=${d}`}`,
      );
    }
  }
  await db().execute(sql`DELETE FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`);
  await db().execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_candidates WHERE email LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM rh_public_submissions WHERE email LIKE ${`${P}%`} OR ip_address LIKE '198.51.100.%' OR ip_address = '127.0.0.1'`,
  );
  await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${`${P}%`} OR title = '0'`);
  await db().execute(sql`DELETE FROM rh_onboarding_templates WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`}`);
  const emps = (
    await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`} OR cpf LIKE 'ANON%'`)
  ).map((l) => Number(l.id));
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_user_profile WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employee_records WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6r-'));
  const dirs = { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') };
  amb = await montarAmbiente({
    extra: {
      ...dirs,
      RH_CANDIDATURAS_POR_HORA: '2',
      RH_CANAL_BILHETES_POR_CONTA: '3',
      RH_CANAL_BILHETES_POR_HORA: '100',
    },
  });
  ambTeto = await montarAmbiente({ extra: { ...dirs, RH_CANAL_BILHETES_POR_HORA: '2' } });
  await limparFixtures(db(), P);
  await limpar();
  const hash = await gerarHashSenha(SENHA);
  for (const quem of Object.keys(CHAVES) as Quem[]) {
    const login = `${P}${quem.toLowerCase()}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: false,
    });
    await conceder(db(), 'user', ids[quem], 'rh', CHAVES[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  dep = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  await db().execute(
    sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type, status, department_id)
        VALUES (${`${P}Funcionaria A`}, ${cpfFicticio(81)}, '1990-03-04', 'O', ${`${P}funca@example.com`}, '2020-01-01', 'CLT', 'ativo', ${dep})`,
  );
  fA = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(81)}`))[0]!.id);
  await db().execute(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${ids.funcA}, ${fA})`);
}, 120_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND entity IN ('complaints','announcements','surveys','recruitment_jobs','onboarding_templates','birthdays','employees')`,
  );
  await limparFixtures(db(), P);
  await ambTeto?.encerrar();
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

const rh = (quem: Quem, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, a = amb) =>
  a.app.inject({
    method,
    url: `${API}/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(a === amb ? sessoes[quem] : sessoesTeto[quem]!),
  });

const enviar = (quem: Quem, method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const mp = multipart(campos);
  return amb.app.inject({
    method,
    url: `${API}/rh${url}`,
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

const abrir = (bilhete: string, arquivo?: { nome: string; tipo: string; bytes: Buffer }) => {
  const mp = multipart(
    {
      bilhete,
      categoria: 'assedio_moral',
      assunto: 'Assunto fictício',
      relato: 'Relato fictício com mais de vinte caracteres.',
      consentimento: '1',
    },
    arquivo ? { anexo: arquivo } : {},
  );
  return semRastro('/denuncias', mp.payload, mp.headers);
};

async function novaDenuncia(quem: Quem = 'funcA'): Promise<{ id: number; recibo: RH.ReciboDenuncia }> {
  const b = await rh(quem, 'POST', '/denuncias/bilhete', {});
  expect(b.statusCode, b.body).toBe(200);
  const r = await abrir(b.json<{ bilhete: string }>().bilhete);
  expect(r.statusCode, r.body).toBe(201);
  const recibo = r.json<RH.ReciboDenuncia>();
  const [l] = await q(sql`SELECT id FROM rh_complaints WHERE protocol = ${recibo.protocolo}`);
  const id = Number(l!.id);
  denuncias.push(id);
  return { id, recibo };
}

const publico = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/publico/rh${url}`,
    payload: payload as Record<string, unknown>,
    headers: { origin: amb.deps.config.origem, ...headers },
  });

// ---------------------------------------------------------------------------
describe('canal (seg1-01, seg1-02, seg1-03, seg1-07)', () => {
  let recibo: RH.ReciboDenuncia;
  let denuncia = 0;

  it('seg1-01: emitir o bilhete não cria chave nem renova a sessão; as chaves do canal vencem em fronteiras de 15 min', async () => {
    await longeDaVirada();
    const r = amb.deps.redis;
    const pre = amb.deps.config.REDIS_PREFIX;
    const chavesDoCanal = async () => (await r.keys(`${pre}rh:canal:*`)).sort();
    const fotoDasSessoes = async () => {
      const foto: [string, string | null, number][] = [];
      for (const c of (await r.keys(`${pre}sess:*`)).sort()) {
        const k = c.slice(pre.length);
        if ((await r.type(k)) !== 'hash') continue;
        foto.push([k, await r.hget(k, 'atividade'), await r.pexpiretime(k)]);
      }
      return foto;
    };
    const canalAntes = await chavesDoCanal();
    const sessoesAntes = await fotoDasSessoes();
    expect(sessoesAntes.length).toBeGreaterThan(0);
    await new Promise((ok) => setTimeout(ok, 15));
    const b = await rh('funcA', 'POST', '/denuncias/bilhete', {});
    expect(b.statusCode, b.body).toBe(200);
    // Nada no Redis pela emissão e a sessão intacta (atividade e prazo).
    expect(await chavesDoCanal()).toEqual(canalAntes);
    expect(await fotoDasSessoes()).toEqual(sessoesAntes);
    // Gastar o bilhete e errar uma consulta: a única chave que surge (a das
    // falhas; o gasto e o sal ficam só na memória do processo desde a
    // revisão 2, seg2-01/seg2-03) vence numa fronteira fixa de 15 min, nunca
    // num prazo contado do pedido (PEXPIRETIME múltiplo de 900 000 ms).
    const a = await abrir(b.json<{ bilhete: string }>().bilhete);
    expect(a.statusCode, a.body).toBe(201);
    recibo = a.json<RH.ReciboDenuncia>();
    denuncia = Number(
      (await q(sql`SELECT id FROM rh_complaints WHERE protocol = ${recibo.protocolo}`))[0]!.id,
    );
    denuncias.push(denuncia);
    const erro = await semRastro(
      '/denuncias/consulta',
      { protocolo: recibo.protocolo, chave: 'ERRADA' },
      { 'x-unificar-canal-origem': '198.51.100.8' },
    );
    expect(erro.statusCode).toBe(422);
    const depois = await chavesDoCanal();
    expect(depois.some((c) => c.includes('rh:canal:falhas:'))).toBe(true);
    expect(depois.every((c) => c.includes('rh:canal:falhas:'))).toBe(true);
    for (const c of depois) {
      const vence = await r.pexpiretime(c.slice(pre.length));
      expect(vence, c).toBeGreaterThan(0);
      expect(vence % 900_000, c).toBe(0);
    }
  });

  it('seg1-02: uma conta esgota a própria cota e outra ainda recebe; o teto global reserva o primeiro de cada conta', async () => {
    await longeDaVirada();
    // Cota por conta = 3 (teto global folgado).
    for (let i = 0; i < 3; i++) {
      expect((await rh('funcB', 'POST', '/denuncias/bilhete', {})).statusCode).toBe(200);
    }
    const quarta = await rh('funcB', 'POST', '/denuncias/bilhete', {});
    expect(quarta.statusCode).toBe(429);
    expect(quarta.json<{ mensagem: string }>().mensagem).toBe(MC.canalOcupado);
    expect((await rh('funcA', 'POST', '/denuncias/bilhete', {})).statusCode).toBe(200);
    // Teto global = 2 (outro processo): a conta A leva 2 e esbarra no teto;
    // a conta B ainda recebe o primeiro dela, e o segundo de B esbarra.
    for (const quem of ['funcA', 'funcB'] as const) {
      await limparTentativas(ambTeto.deps);
      sessoesTeto[quem] = (await entrar(ambTeto.app, `${P}${quem.toLowerCase()}`, SENHA)).sessao!;
    }
    expect((await rh('funcA', 'POST', '/denuncias/bilhete', {}, ambTeto)).statusCode).toBe(200);
    expect((await rh('funcA', 'POST', '/denuncias/bilhete', {}, ambTeto)).statusCode).toBe(200);
    expect((await rh('funcA', 'POST', '/denuncias/bilhete', {}, ambTeto)).statusCode).toBe(429);
    expect((await rh('funcB', 'POST', '/denuncias/bilhete', {}, ambTeto)).statusCode).toBe(200);
    expect((await rh('funcB', 'POST', '/denuncias/bilhete', {}, ambTeto)).statusCode).toBe(429);
  });

  // Correção das correções (seg1-03): a mensagem da comissão grava
  // responded_at e updated_at em duas escritas (gravarMensagem e, na denúncia
  // `nova`, mensagemDaComissao), e a apuração do caso seguinte regrava os
  // dois; por isso este caso confere a mensagem SOZINHA, antes de qualquer
  // apuração. As datas são recuadas para uma hora cheia antiga antes de cada
  // mensagem: o que se lê depois só pode ter vindo da escrita da mensagem.
  it('seg1-03: a mensagem da comissão, sozinha, grava responded_at e updated_at na hora cheia (denúncia nova e já em apuração)', async () => {
    await longeDaVirada();
    await foraDoPrimeiroSegundo();
    const recuar = (colunas: 'u' | 'ru') =>
      db().execute(
        colunas === 'u'
          ? sql`UPDATE rh_complaints SET updated_at = DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00')
                 WHERE id = ${denuncia}`
          : sql`UPDATE rh_complaints SET responded_at = DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00'),
                                         updated_at = DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00')
                 WHERE id = ${denuncia}`,
      );
    type Datas = { status: string; handled_by: number | null; r: string | null; u: string; hora: string };
    const datas = async () => {
      const [d] = (await q(sql`
        SELECT status, handled_by,
               DATE_FORMAT(responded_at, '%Y-%m-%d %H:%i:%s') AS r, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS u,
               DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS hora
          FROM rh_complaints WHERE id = ${denuncia}`)) as Datas[];
      return {
        status: d!.status,
        handledBy: d!.handled_by === null ? null : Number(d!.handled_by),
        r: d!.r,
        u: d!.u,
        hora: d!.hora,
      };
    };
    const comissaoEscreve = async (mensagem: string) => {
      const m = await rh('comissao', 'POST', `/denuncias/${denuncia}/mensagens`, { mensagem });
      expect(m.statusCode, m.body).toBe(200);
    };

    // (1) Denúncia `nova`, sem resposta: a mensagem passa a `em_apuracao`
    // (mensagemDaComissao) e grava responded_at (gravarMensagem) e
    // updated_at (as duas escritas) na hora cheia corrente.
    const antes = await datas();
    expect(antes.status).toBe('nova');
    expect(antes.r).toBeNull();
    await recuar('u');
    await comissaoEscreve('Primeira mensagem fictícia da comissão.');
    const depois1 = await datas();
    expect(depois1.status).toBe('em_apuracao');
    expect(depois1.handledBy).toBe(ids.comissao);
    expect({ r: depois1.r, u: depois1.u }).toEqual({ r: depois1.hora, u: depois1.hora });
    expect([depois1.r!.slice(-5), depois1.u.slice(-5)]).toEqual(['00:00', '00:00']);

    // (2) Já em apuração: só gravarMensagem escreve (o UPDATE de
    // mensagemDaComissao exige `nova`), e as duas colunas voltam à hora
    // cheia corrente.
    await recuar('ru');
    const recuadas = await datas();
    expect(recuadas.r).not.toBe(recuadas.hora);
    expect(recuadas.u).not.toBe(recuadas.hora);
    await comissaoEscreve('Segunda mensagem fictícia da comissão.');
    const depois2 = await datas();
    expect(depois2.status).toBe('em_apuracao');
    expect(depois2.handledBy).toBe(ids.comissao);
    expect({ r: depois2.r, u: depois2.u }).toEqual({ r: depois2.hora, u: depois2.hora });
    expect([depois2.r!.slice(-5), depois2.u.slice(-5)]).toEqual(['00:00', '00:00']);
  });

  it('seg1-03: a apuração concluída deixa responded_at, closed_at e updated_at na hora cheia', async () => {
    await longeDaVirada();
    const msg = await rh('comissao', 'POST', `/denuncias/${denuncia}/mensagens`, {
      mensagem: 'Mensagem fictícia da comissão.',
    });
    expect(msg.statusCode, msg.body).toBe(200);
    const ap = await rh('comissao', 'PUT', `/denuncias/${denuncia}/apuracao`, {
      situacao: 'concluida',
      notasInternas: 'nota fictícia',
      conclusao: 'Conclusão fictícia.',
    });
    expect(ap.statusCode, ap.body).toBe(200);
    const [d] = await q(sql`
      SELECT responded_at, closed_at,
             DATE_FORMAT(created_at, '%i:%s') AS c, DATE_FORMAT(responded_at, '%i:%s') AS r,
             DATE_FORMAT(closed_at, '%i:%s') AS f, DATE_FORMAT(updated_at, '%i:%s') AS u
        FROM rh_complaints WHERE id = ${denuncia}`);
    expect(d!.responded_at).not.toBeNull();
    expect(d!.closed_at).not.toBeNull();
    expect([d!.c, d!.r, d!.f, d!.u]).toEqual(['00:00', '00:00', '00:00', '00:00']);
    // Nenhuma data das denúncias e mensagens deste arquivo fora da hora cheia.
    const lista = sql.join(
      denuncias.map((x) => sql`${x}`),
      sql`, `,
    );
    const fora = await q(sql`
      SELECT 'c' AS t FROM rh_complaints
       WHERE id IN (${lista}) AND (
             DATE_FORMAT(created_at, '%i:%s') <> '00:00' OR DATE_FORMAT(updated_at, '%i:%s') <> '00:00'
          OR (responded_at IS NOT NULL AND DATE_FORMAT(responded_at, '%i:%s') <> '00:00')
          OR (closed_at IS NOT NULL AND DATE_FORMAT(closed_at, '%i:%s') <> '00:00'))
      UNION ALL
      SELECT 'm' FROM rh_complaint_messages
       WHERE complaint_id IN (${lista}) AND DATE_FORMAT(created_at, '%i:%s') <> '00:00'`);
    expect(fora).toEqual([]);
  });

  it('seg1-07: bilhete inválido com anexo → 403 sem tocar o disco (nem temporário)', async () => {
    const dir = join(pasta, 'storage', 'uploads', 'rh', 'complaints');
    const espera = join(dir, PASTA_ESPERA_DO_CANAL);
    mkdirSync(espera, { recursive: true });
    const marca = () => [statSync(dir, { bigint: true }).mtimeNs, statSync(espera, { bigint: true }).mtimeNs];
    const antes = marca();
    await new Promise((ok) => setTimeout(ok, 20));
    const r = await abrir('A'.repeat(43), { nome: 'prova.png', tipo: 'image/png', bytes: PNG_1PX });
    expect(r.statusCode).toBe(403);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(MC.bilheteInvalido);
    // Criar e apagar um temporário mudaria o mtime da pasta.
    expect(marca()).toEqual(antes);
    expect(readdirSync(espera)).toEqual([]);
    expect(readdirSync(dir).filter((n) => !n.startsWith('.'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('passo canal (carga1-03, carga1-07, fid1-05, carga1-04)', () => {
  const horaDoBanco = async (horasAtras: number) =>
    String(
      (await q(sql`SELECT DATE_FORMAT(NOW() - INTERVAL ${horasAtras} HOUR, '%Y-%m-%d %H:00:00') AS h`))[0]!.h,
    );
  const marcar = async (hora: string) =>
    db().execute(sql`
      INSERT INTO settings (setting_key, setting_value) VALUES (${CHAVE_ULTIMA_HORA_DO_CANAL}, ${hora})
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
  const avisos = (id: number, titulo: string) =>
    q(sql`
      SELECT user_id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS h FROM notifications
       WHERE module = 'rh' AND title = ${titulo} AND link = ${`index.php?m=rh&page=complaints&action=show&id=${id}`}`);

  it('carga1-03/07: depois de 100 h parado, a denúncia de 90 h atrás é avisada; a 2ª rodada não reconta', async () => {
    await longeDaVirada();
    const { id, recibo } = await novaDenuncia('funcC');
    const ha90 = await horaDoBanco(90);
    await db().execute(
      sql`UPDATE rh_complaints SET created_at = ${ha90}, updated_at = ${ha90} WHERE id = ${id}`,
    );
    await marcar(await horaDoBanco(101));
    const r1 = await passoCanal({ db: db(), config: amb.deps.config, simular: false });
    expect(r1.canalDenuncias).toBeGreaterThanOrEqual(1);
    const ns = await avisos(id, `Nova denúncia ${recibo.protocolo}`);
    expect(ns.map((n) => Number(n.user_id))).toContain(ids.comissao);
    expect(ns.every((n) => n.h === ha90)).toBe(true);
    // O marcador avançou para a última hora encerrada: nada a recontar.
    const [m] = await q(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`,
    );
    expect(m!.v).toBe(await horaDoBanco(1));
    const r2 = await passoCanal({ db: db(), config: amb.deps.config, simular: false });
    expect(r2.canalDenuncias).toBe(0);
    expect(r2.canalRespostas).toBe(0);
    expect(r2.canalNotificacoes).toBe(0);
  });

  it('fid1-05: duas respostas na mesma hora contam 2 e geram um aviso por conta', async () => {
    await longeDaVirada();
    const { id, recibo } = await novaDenuncia('funcC');
    const ha3 = await horaDoBanco(3);
    await db().execute(
      sql`UPDATE rh_complaints SET created_at = ${ha3}, updated_at = ${ha3} WHERE id = ${id}`,
    );
    const ha2 = await horaDoBanco(2);
    await db().execute(sql`
      INSERT INTO rh_complaint_messages (complaint_id, author, user_id, body, created_at)
      VALUES (${id}, 'denunciante', NULL, 'Resposta fictícia 1.', ${ha2}),
             (${id}, 'denunciante', NULL, 'Resposta fictícia 2.', ${ha2})`);
    await marcar(await horaDoBanco(4));
    const r = await passoCanal({ db: db(), config: amb.deps.config, simular: false });
    expect(r.canalDenuncias).toBe(1);
    expect(r.canalRespostas).toBe(2);
    const ns = await avisos(id, `Nova mensagem na denúncia ${recibo.protocolo}`);
    const porConta = new Map<number, number>();
    for (const n of ns) porConta.set(Number(n.user_id), (porConta.get(Number(n.user_id)) ?? 0) + 1);
    expect(porConta.get(ids.comissao)).toBe(1);
    expect([...porConta.values()].every((v) => v === 1)).toBe(true);
  });

  it('carga1-04: a procura do aviso já gravado vai pelo índice de user_id (canal e aniversários)', async () => {
    await db().execute(sql`DELETE FROM settings WHERE setting_key = ${CHAVE_ULTIMA_HORA_DO_CANAL}`);
    // Uma aniversariante de hoje (o passo só procura avisos quando há quem avisar).
    const mmdd = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(5, 10);
    if (mmdd !== '02-29') {
      await db().execute(
        sql`INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, contract_type, status)
            VALUES (${`${P}Aniversariante`}, ${cpfFicticio(88)}, ${`1990-${mmdd}`}, '2020-01-01', 'CLT', 'ativo')`,
      );
    }
    const m = await espiarBanco(amb.deps.banco, async () => {
      await passoCanal({ db: db(), config: amb.deps.config, simular: true });
      await passoAniversarios({ db: db(), simular: true });
    });
    const sobreAvisos = m.consultas.filter((c) => /FROM\s+notifications/i.test(c));
    expect(sobreAvisos.length).toBeGreaterThan(0);
    for (const c of sobreAvisos) {
      expect(c, c).toMatch(/user_id\s+IN\s*\(/i);
      expect(c, c).not.toMatch(/DATE\s*\(\s*created_at\s*\)/i);
    }
    // E o plano pode usar o índice (a mesma forma, com valores quaisquer): com
    // DATE(created_at) e sem user_id, idx_notif_user nem entrava nas chaves
    // possíveis. A chave escolhida depende do tamanho da tabela (num banco
    // recém-criado o otimizador prefere ler tudo), por isso o teste confere
    // as possíveis, não a escolhida.
    const plano = await q(sql`
      EXPLAIN SELECT COUNT(*) AS n FROM notifications
       WHERE user_id IN (${ids.comissao}, ${ids.gestor}) AND module = 'rh' AND title = 'x' AND link = 'y'
         AND created_at BETWEEN '2026-01-01 00:00:00' AND '2026-01-01 01:00:00'`);
    const possiveis = (plano[0]!.possible_keys as string | null) ?? '';
    expect(possiveis.split(',')).toContain('idx_notif_user');
  });
});

// ---------------------------------------------------------------------------
describe('candidatura pública (seg1-05, carga1-01, fid1-04)', () => {
  let vaga = 0;
  const carimbo = () => String(Math.floor(Date.now() / 1000) - 10);
  const form = (email: string, extra: Record<string, string> = {}) =>
    multipart({
      vagaId: String(vaga),
      nome: `${P}Candidata`,
      email,
      cpf: '',
      aceite: '1',
      carimbo: carimbo(),
      ...extra,
    });
  const candidatar = (email: string, extra: Record<string, string> = {}, ip?: string) => {
    const f = form(email, extra);
    return publico('/candidaturas', f.payload, { ...f.headers, ...(ip ? { 'x-forwarded-for': ip } : {}) });
  };

  beforeAll(async () => {
    await db().execute(sql`DELETE FROM rh_public_submissions WHERE ip_address = '127.0.0.1'`);
    const r = await rh('gestor', 'POST', '/recrutamento/vagas', { titulo: `${P}Vaga` });
    expect(r.statusCode, r.body).toBe(201);
    vaga = r.json<{ id: number }>().id;
  });

  it('fid1-04: nome "0" é vazio (empty do PHP)', async () => {
    const r = await candidatar(`${P}zero@example.com`, { nome: '0' }, '198.51.100.40');
    expect(r.statusCode).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(MENSAGENS_RECRUTAMENTO.nomeEEmail);
  });

  it('seg1-05: vaga encerrada responde "encerrada" mesmo para quem já se candidatou; a repetida conta no teto', async () => {
    const ip = '198.51.100.41';
    expect((await candidatar(`${P}ana@example.com`, {}, ip)).statusCode).toBe(201);
    await db().execute(sql`UPDATE rh_recruitment_jobs SET status = 'fechada' WHERE id = ${vaga}`);
    const fechadaRepetida = await candidatar(`${P}ana@example.com`, {}, '198.51.100.42');
    const fechadaNova = await candidatar(`${P}outra@example.com`, {}, '198.51.100.43');
    // A mesma resposta para os dois e-mails: nada diz se um deles já se candidatou.
    expect(fechadaRepetida.statusCode).toBe(404);
    expect(fechadaNova.statusCode).toBe(404);
    expect(fechadaRepetida.json<{ mensagem: string }>().mensagem).toBe(MENSAGENS_RECRUTAMENTO.vagaEncerrada);
    expect(fechadaNova.json<{ mensagem: string }>().mensagem).toBe(MENSAGENS_RECRUTAMENTO.vagaEncerrada);
    await db().execute(sql`UPDATE rh_recruitment_jobs SET status = 'aberta' WHERE id = ${vaga}`);
    // Aberta: a repetida é 409 e conta no teto (2 por hora): a próxima já é 429.
    expect((await candidatar(`${P}ana@example.com`, {}, ip)).statusCode).toBe(409);
    expect((await candidatar(`${P}bia@example.com`, {}, ip)).statusCode).toBe(429);
  });

  it('carga1-01: 12 envios simultâneos do mesmo IP gravam exatamente o teto; o mesmo e-mail por IPs diferentes grava uma vez', async () => {
    const ip = '198.51.100.50';
    const rs = await Promise.all(
      Array.from({ length: 12 }, (_, i) => candidatar(`${P}par${i}@example.com`, {}, ip)),
    );
    const codigos = rs.map((r) => r.statusCode).sort();
    expect(codigos.filter((c) => c === 201)).toHaveLength(2);
    expect(codigos.filter((c) => c === 429)).toHaveLength(10);
    const [n] = await q(sql`SELECT COUNT(*) AS n FROM rh_public_submissions WHERE ip_address = ${ip}`);
    expect(Number(n!.n)).toBe(2);
    const mesmo = await Promise.all(
      Array.from({ length: 6 }, (_, i) => candidatar(`${P}mesmo@example.com`, {}, `198.51.100.${60 + i}`)),
    );
    expect(mesmo.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(mesmo.filter((r) => r.statusCode === 409)).toHaveLength(5);
    expect(
      await q(
        sql`SELECT id FROM rh_candidates WHERE job_id = ${vaga} AND email = ${`${P}mesmo@example.com`}`,
      ),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe('"0" como vazio: vaga (fid1-03) e onboarding (fid1-02)', () => {
  it('fid1-03: título "0" recusado ao criar e ao editar', async () => {
    const r0 = await rh('gestor', 'POST', '/recrutamento/vagas', { titulo: '0' });
    expect(r0.statusCode).toBe(422);
    const r = await rh('gestor', 'POST', '/recrutamento/vagas', { titulo: `${P}Editar` });
    expect(r.statusCode).toBe(201);
    const id = r.json<{ id: number }>().id;
    const e = await rh('gestor', 'PUT', `/recrutamento/vagas/${id}`, { titulo: '0' });
    expect(e.statusCode).toBe(422);
    const [v] = await q(sql`SELECT title FROM rh_recruitment_jobs WHERE id = ${id}`);
    expect(v!.title).toBe(`${P}Editar`);
  });

  it('fid1-02: nome "0" recusado; item com título "0" descartado', async () => {
    const r0 = await rh('gestor', 'POST', '/onboarding/modelos', {
      nome: '0',
      tipo: 'onboarding',
      itens: [{ titulo: 'Crachá' }],
    });
    expect(r0.statusCode).toBe(422);
    expect(r0.json<{ mensagem: string }>().mensagem).toBe(MENSAGENS_ONBOARDING.nomeObrigatorio);
    const r = await rh('gestor', 'POST', '/onboarding/modelos', {
      nome: `${P}Modelo`,
      tipo: 'onboarding',
      itens: [{ titulo: '0' }, { titulo: 'Crachá' }],
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json<{ mensagem: string }>().mensagem).toBe('Template criado com 1 itens.');
  });
});

// ---------------------------------------------------------------------------
describe('pesquisas (fid1-01, seg1-06)', () => {
  it('fid1-01: a resposta de texto "0" entra nas estatísticas (só a data "0" sai)', async () => {
    const r = await rh('gestor', 'POST', '/pesquisas', {
      titulo: `${P}Zero`,
      situacao: 'ativa',
      perguntas: [
        { question: 'Texto', type: 'text' },
        { question: 'Data', type: 'date' },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    const sid = r.json<{ id: number }>().id;
    const [qt, qd] = await q(
      sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${sid} ORDER BY sort_order`,
    );
    await db().execute(sql`
      INSERT INTO rh_survey_responses (survey_id, question_id, user_id, answer)
      VALUES (${sid}, ${qt!.id}, NULL, '0'), (${sid}, ${qt!.id}, NULL, 'abc'),
             (${sid}, ${qd!.id}, NULL, '0'), (${sid}, ${qd!.id}, NULL, '2026-01-05')`);
    const res = await rh('gestor', 'GET', `/pesquisas/${sid}/resultados`);
    expect(res.statusCode, res.body).toBe(200);
    const corpo = res.json<RH.ResultadoPesquisa>();
    expect([...corpo.perguntas[0]!.estatistica.lista].sort()).toEqual(['0', 'abc']);
    expect(corpo.perguntas[1]!.estatistica.lista).toEqual(['05/01/2026']);
  });

  it('seg1-06: anonimizada, a resposta identificada não liga à participação por instante, dia nem id vizinho', async () => {
    const nome = `${P}Pessoa Anonimizavel`;
    await db().execute(
      sql`INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, contract_type, status, email)
          VALUES (${nome}, ${cpfFicticio(87)}, '1985-05-06', '2020-01-01', 'CLT', 'desligado', ${`${P}anon@example.com`})`,
    );
    const f = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(87)}`))[0]!.id);
    const conta = await criarUsuario(db(), {
      username: `${P}anon`,
      hash: await gerarHashSenha(SENHA),
      nome,
      email: `${P}anon@example.com`,
      admin: false,
    });
    await db().execute(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta}, ${f})`);
    const r = await rh('gestor', 'POST', '/pesquisas', {
      titulo: `${P}Identificada`,
      situacao: 'ativa',
      perguntas: [
        { question: 'Nota', type: 'rating' },
        { question: 'Fale', type: 'text' },
      ],
    });
    const sid = r.json<{ id: number }>().id;
    await db().execute(sql`UPDATE rh_surveys SET created_at = '2026-12-01 09:15:00' WHERE id = ${sid}`);
    const qs = await q(sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${sid} ORDER BY sort_order`);
    const instante = '2026-12-20 14:37:12';
    await db().execute(sql`
      INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer, created_at)
      VALUES (${sid}, ${qs[0]!.id}, ${conta}, 4, NULL, ${instante}),
             (${sid}, ${qs[1]!.id}, ${conta}, NULL, ${`Sou ${nome}`}, ${instante})`);
    await db().execute(sql`
      INSERT INTO rh_survey_participations (survey_id, user_id, completed_at) VALUES (${sid}, ${conta}, ${instante})`);
    const antes = (await q(sql`SELECT id FROM rh_survey_responses WHERE survey_id = ${sid} ORDER BY id`)).map(
      (l) => BigInt(String(l.id)),
    );
    const an = await rh('gestor', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(an.statusCode, an.body).toBe(200);
    const resp = await q(sql`
      SELECT id, user_id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS c
        FROM rh_survey_responses WHERE survey_id = ${sid} ORDER BY id`);
    expect(resp).toHaveLength(2);
    const novos = resp.map((l) => BigInt(String(l.id)));
    for (const x of resp) {
      expect(x.user_id).toBeNull();
      // O dia em que a pesquisa foi criada, à meia-noite: nada do instante da resposta.
      expect(x.c).toBe('2026-12-01 00:00:00');
    }
    for (const n of novos) {
      expect(n <= BigInt(2 ** 40)).toBe(true);
      expect(antes).not.toContain(n);
    }
    // Sorteados: não ficam lado a lado como as linhas gravadas juntas.
    expect(novos[1]! - novos[0]!).not.toBe(1n);
    const [p] = await q(sql`
      SELECT DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS c FROM rh_survey_participations
       WHERE survey_id = ${sid} AND user_id = ${conta}`);
    expect(p!.c).toBe('2026-12-20 00:00:00');
    // O atacante: JOIN pelo instante e pelo dia não devolve a resposta à conta.
    const ligadas = await q(sql`
      SELECT r.id FROM rh_survey_responses r
        JOIN rh_survey_participations p ON p.survey_id = r.survey_id
             AND (p.completed_at = r.created_at OR DATE(p.completed_at) = DATE(r.created_at))
       WHERE r.survey_id = ${sid} AND p.user_id = ${conta}`);
    expect(ligadas).toEqual([]);
    expect(
      await q(
        sql`SELECT id FROM rh_survey_responses WHERE survey_id = ${sid} AND answer LIKE ${`%${nome}%`}`,
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('carga1-02: despacho que falha não marca enviado', () => {
  it('aviso que falha: sucesso com o aviso de pendência, notified_at vazio; salvar de novo despacha', async () => {
    const titulo = `${P}despacho`;
    await db().execute(
      sql.raw(`
      CREATE TRIGGER rh6r_falha_aviso BEFORE INSERT ON notifications FOR EACH ROW
      BEGIN
        IF NEW.title LIKE '%rh6r_despacho%' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha de teste';
        END IF;
      END`),
    );
    const campos = {
      titulo,
      tipo: 'informativo',
      resumo: 'Resumo fictício',
      corpoHtml: '<p>Corpo</p>',
      departamentoId: String(dep),
      portal: '1',
      enviarEmail: '1',
      publicarAgora: '1',
    };
    const r = await enviar('gestor', 'POST', '/comunicados', campos);
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json<{ mensagem: string }>().mensagem).toContain(MC.despachoPendente.trim());
    const id = r.json<{ id: number }>().id;
    const linha = async () =>
      (await q(sql`SELECT notified_at, emailed_at FROM rh_announcements WHERE id = ${id}`))[0]!;
    expect((await linha()).notified_at).toBeNull();
    expect(await q(sql`SELECT id FROM notifications WHERE title LIKE ${`%${titulo}%`}`)).toEqual([]);
    await db().execute(sql`DROP TRIGGER rh6r_falha_aviso`);
    // E-mail que falha: o aviso sai, o e-mail fica pendente.
    await db().execute(
      sql.raw(`
      CREATE TRIGGER rh6r_falha_email BEFORE INSERT ON mail_queue FOR EACH ROW
      BEGIN
        IF NEW.subject LIKE '%rh6r_despacho%' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha de teste';
        END IF;
      END`),
    );
    const r2 = await enviar('gestor', 'PUT', `/comunicados/${id}`, campos);
    expect(r2.statusCode, r2.body).toBe(200);
    expect(r2.json<{ mensagem: string }>().mensagem).toContain(MC.despachoPendente.trim());
    expect((await linha()).notified_at).not.toBeNull();
    expect((await linha()).emailed_at).toBeNull();
    expect(
      await q(sql`SELECT id FROM notifications WHERE title LIKE ${`%${titulo}%`} AND user_id = ${ids.funcA}`),
    ).toHaveLength(1);
    await db().execute(sql`DROP TRIGGER rh6r_falha_email`);
    const r3 = await enviar('gestor', 'PUT', `/comunicados/${id}`, campos);
    expect(r3.statusCode, r3.body).toBe(200);
    expect(r3.json<{ mensagem: string }>().mensagem).not.toContain(MC.despachoPendente.trim());
    expect((await linha()).emailed_at).not.toBeNull();
    expect(await q(sql`SELECT id FROM mail_queue WHERE subject LIKE ${`%${titulo}%`}`)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe('carga1-06: prévia do cartaz', () => {
  it('uma prévia por pessoa (a nova substitui), com teto de bytes e do modo visual', async () => {
    const tela = (await rh('gestor', 'GET', '/config/aniversariantes')).json<RH.TelaConfigCartaz>();
    const r = amb.deps.redis;
    const pre = amb.deps.config.REDIS_PREFIX;
    const p1 = await rh('gestor', 'POST', '/config/aniversariantes/previa', {
      ...tela.config,
      mes: 1,
      ano: 2026,
    });
    expect(p1.statusCode, p1.body).toBe(200);
    const p2 = await rh('gestor', 'POST', '/config/aniversariantes/previa', {
      ...tela.config,
      mes: 2,
      ano: 2026,
    });
    expect(p2.statusCode, p2.body).toBe(200);
    const c1 = RH.PreviaCartaz.parse(p1.json()).previa;
    const c2 = RH.PreviaCartaz.parse(p2.json()).previa;
    expect((await rh('gestor', 'GET', `/config/aniversariantes/previa/${c1}`)).statusCode).toBe(404);
    expect((await rh('gestor', 'GET', `/config/aniversariantes/previa/${c2}`)).statusCode).toBe(200);
    const chaves = await r.keys(`${pre}rh:cartaz:previa:*`);
    expect(chaves).toHaveLength(1);
    const ttl = await r.ttl(chaves[0]!.slice(pre.length));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300);
    // Acima do teto: 413 e a prévia anterior continua a única guardada.
    const grande = await rh('gestor', 'POST', '/config/aniversariantes/previa', {
      ...tela.config,
      css: 'a'.repeat(150_000),
      itemHtml: 'b'.repeat(150_000),
    });
    expect(grande.statusCode).toBe(413);
    expect(grande.json<{ mensagem: string }>().mensagem).toBe(MENSAGEM_PREVIA_GRANDE);
    expect(await r.keys(`${pre}rh:cartaz:previa:*`)).toHaveLength(1);
    expect((await rh('gestor', 'GET', `/config/aniversariantes/previa/${c2}`)).statusCode).toBe(200);
    // O modo visual: no máximo 64 chaves.
    const visual = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`k${i}`, 1]));
    // (o contrato recusa antes da rota: 400 de requisição inválida)
    expect(
      (await rh('gestor', 'POST', '/config/aniversariantes/previa', { ...tela.config, visual })).statusCode,
    ).toBe(400);
    expect(
      (await rh('gestor', 'PUT', '/config/aniversariantes', { ...tela.config, visual })).statusCode,
    ).toBe(400);
  });
});
