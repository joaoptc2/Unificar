/**
 * Diferenciais da revisão 2 da parte (c) do RH (docs/porte-rh-parte-c.md,
 * "Revisão, rodada 2"), NOS DOIS LADOS — o PHP de verdade (php -S e o
 * Survey::stats pela linha de comando) e o app (inject), no mesmo banco:
 *
 *  - fid2-01: as estatísticas da pesquisa contam cada resposta pelos bytes
 *    (acento, caixa e espaço no fim separam), com opção renomeada depois e
 *    respostas fora das opções ("outros"), como o Survey::stats;
 *  - fid2-02: a apuração salva sem mensagem anterior — o PHP não grava
 *    responded_at (PDR230: o CASE compara com a coluna já sobrescrita) e o
 *    app grava a hora cheia (XR241); fid2-03: "0" nas notas e na conclusão
 *    vira NULL nos dois lados (e o PHP ainda grava responded_at, pelo mesmo
 *    defeito);
 *  - fid2-03: "0" no resumo do comunicado e no texto de apoio da pergunta
 *    vira NULL nos dois lados (o `?: null` do PHP);
 *  - fid2-04: a linha do banco de talentos no CSV — área vazia sai vazia,
 *    área NULL e candidatura sem vaga saem '-', sem o apóstrofo;
 *  - fid2-05: a idade na lista de aniversariantes num ano anterior ao
 *    nascimento sai negativa, como no PHP.
 *
 * Dados fictícios (prefixo rh6cg_, CPF 000.000.0XX-XX, e-mails @example.com).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RH } from '@unificar/shared';
import { expandir, presetsDoModulo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'rh6cg_';
const SENHA = 'Senha@Forte1';
const PHP_RH = 'index.php?m=rh&page=';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';

type Quem = 'rh' | 'comissao';
type Linha = Record<string, unknown>;

let amb: AmbienteTeste;
let php: ServidorPhp;
let pasta = '';
const ids = {} as Record<Quem, number>;
const sessoes = {} as Record<Quem, Sessao>;
const clientes = {} as Record<Quem, ClientePhp>;
const db = () => amb.deps.banco.db;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(consulta)) as unknown as [Linha[]])[0];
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

async function limparTudo(): Promise<void> {
  const like = `${P}%`;
  await db().execute(sql`DELETE FROM rh_complaints WHERE subject LIKE ${like}`);
  await db().execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${like}`);
  await db().execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${like}`);
  await db().execute(sql`DELETE FROM rh_candidates WHERE email LIKE ${like}`);
  await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${like}`);
  await db().execute(sql`DELETE FROM rh_employees WHERE full_name LIKE ${like}`);
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username LIKE ${like})`,
  );
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6cg-'));
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
  });
  await limparTudo();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(BANCO);
  const hash = await gerarHashSenha(SENHA);
  const chaves: Record<Quem, string[]> = {
    rh: expandir('rh', presetsDoModulo('rh').rh!.chaves),
    comissao: ['complaints.view', 'complaints.respond'],
  };
  for (const quem of ['rh', 'comissao'] as Quem[]) {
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
}, 120_000);

afterAll(async () => {
  if (amb) {
    await limparTudo();
    await limparFixtures(db(), P);
  }
  await php?.parar();
  await amb?.encerrar();
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

const app = (quem: Quem, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${API}/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });

const enviar = (quem: Quem, url: string, campos: Record<string, string>) => {
  const mp = multipart(campos);
  return amb.app.inject({
    method: 'POST',
    url: `${API}/rh${url}`,
    payload: mp.payload,
    ...comSessao(sessoes[quem], mp.headers),
  });
};

/** O Survey::stats do PHP pela linha de comando (counts e total de cada pergunta). */
function estatisticasPhp(pesquisa: number): { total: number; counts: Record<string, number> }[] {
  const saida = execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
       Autoloader::register();
       $out = [];
       foreach (Survey::stats((int) $argv[1]) as $st) {
         $c = [];
         foreach ($st['counts'] as $k => $v) { $c[] = [(string) $k, $v]; }
         $out[] = ['total' => $st['total'], 'counts' => $c];
       }
       echo json_encode($out);`,
      String(pesquisa),
    ],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: BANCO },
    },
  );
  return (JSON.parse(saida) as { total: number; counts: [string, number][] }[]).map((s) => ({
    total: s.total,
    counts: s.counts as unknown as Record<string, number>,
  }));
}

// ---------------------------------------------------------------------------
describe('fid2-01: estatísticas da pesquisa contam pelos bytes, como o Survey::stats', () => {
  it('acento, caixa e espaço no fim separam; opção renomeada e "outros" na ordem do PHP', async () => {
    const r = await app('rh', 'POST', '/pesquisas', {
      titulo: `${P}Pesquisa variantes`,
      situacao: 'ativa',
      perguntas: [
        { question: 'Clima', type: 'choice', options: 'Ótimo\nRuim' },
        { question: 'Pontos', type: 'multiple', options: 'Ótimo\nRuim' },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    const pesquisa = r.json<{ id: number }>().id;
    const [escolha, varias] = (
      await q(
        sql`SELECT id, CAST(options AS CHAR) AS options FROM rh_survey_questions WHERE survey_id = ${pesquisa} ORDER BY sort_order, id`,
      )
    ).map((l) => ({ id: Number(l.id), options: String(l.options) }));
    const responder = async (pergunta: number, resposta: string) =>
      db().execute(sql`
        INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer)
        VALUES (${pesquisa}, ${pergunta}, NULL, NULL, ${resposta})`);
    for (const a of ['Ótimo', 'otimo', 'OTIMO', 'Ótimo ', 'Ruim', 'Ótimo', 'Outro valor']) {
      await responder(escolha!.id, a);
    }
    for (const a of ['["Ótimo","Ruim"]', '["otimo"]', '["OTIMO","Ruim"]', '["\\u00d3timo"]']) {
      await responder(varias!.id, a);
    }
    // A opção renomeada depois das respostas: as antigas viram "outros".
    const opcoes = JSON.parse(escolha!.options) as { options?: string[] };
    expect(opcoes.options).toEqual(['Ótimo', 'Ruim']);
    const renomeada = JSON.stringify({ ...opcoes, options: ['Excelente', 'Ruim'] });
    await db().execute(sql`UPDATE rh_survey_questions SET options = ${renomeada} WHERE id = ${escolha!.id}`);

    const doPhp = estatisticasPhp(pesquisa);
    const resp = await app('rh', 'GET', `/pesquisas/${pesquisa}/resultados`);
    expect(resp.statusCode, resp.body).toBe(200);
    const doApp = resp.json<RH.ResultadoPesquisa>().perguntas.map((p) => p.estatistica);
    expect(doPhp.map((s) => s.counts)).toEqual([
      [
        ['Excelente', 0],
        ['Ruim', 1],
        ['Ótimo', 2],
        ['otimo', 1],
        ['OTIMO', 1],
        ['Ótimo ', 1],
        ['Outro valor', 1],
      ],
      [
        ['Ótimo', 2],
        ['Ruim', 2],
        ['otimo', 1],
        ['OTIMO', 1],
      ],
    ]);
    expect(doApp.map((s) => s.distribuicao.map((d) => [d.rotulo, d.total]))).toEqual(
      doPhp.map((s) => s.counts),
    );
    expect(doApp.map((s) => s.respostas)).toEqual(doPhp.map((s) => s.total));
  });
});

// ---------------------------------------------------------------------------
describe('fid2-02 e fid2-03: apuração da comissão', () => {
  let n = 0;
  async function denuncia(lado: string): Promise<number> {
    n += 1;
    const protocolo = `R2${lado}${String(n).padStart(4, '0')}${Date.now() % 100000}`.slice(0, 20);
    await db().execute(sql`
      INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at)
      VALUES (${protocolo}, ${'f'.repeat(64)}, 'outro', ${`${P}Assunto ${lado}${n}`}, 'Relato fictício.', 'nova',
              DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`);
    return Number((await q(sql`SELECT id FROM rh_complaints WHERE protocol = ${protocolo}`))[0]!.id);
  }
  const linha = async (id: number) =>
    (
      await q(sql`
        SELECT status, internal_notes, response, handled_by,
               DATE_FORMAT(responded_at, '%Y-%m-%d %H:%i:%s') AS responded_at
          FROM rh_complaints WHERE id = ${id}`)
    )[0]!;
  const apurar = async (php: number, doApp: number, notas: string, conclusao: string) => {
    await clientes.comissao.postar(`${PHP_RH}complaints&action=update`, {
      id: String(php),
      status: 'em_apuracao',
      internal_notes: notas,
      response: conclusao,
    });
    const r = await app('comissao', 'PUT', `/denuncias/${doApp}/apuracao`, {
      situacao: 'em_apuracao',
      notasInternas: notas,
      conclusao,
    });
    expect(r.statusCode, r.body).toBe(200);
  };

  it('conclusão salva sem mensagem anterior: o PHP não grava responded_at (PDR230), o app grava a hora cheia (XR241)', async () => {
    const [p, a] = [await denuncia('P'), await denuncia('A')];
    await apurar(p, a, 'Nota fictícia.', 'Conclusão fictícia.');
    const [lp, la] = [await linha(p), await linha(a)];
    expect({ ...la, responded_at: undefined }).toEqual({ ...lp, responded_at: undefined });
    expect(lp.response).toBe('Conclusão fictícia.');
    expect(lp.responded_at).toBeNull();
    expect(String(la.responded_at)).toMatch(/ \d{2}:00:00$/);
  });

  it('"0" nas notas e na conclusão: NULL nos dois lados; o PHP ainda grava responded_at (o mesmo CASE), o app não', async () => {
    const [p, a] = [await denuncia('P'), await denuncia('A')];
    await apurar(p, a, '0', '0');
    const [lp, la] = [await linha(p), await linha(a)];
    for (const l of [lp, la]) {
      expect(l.internal_notes).toBeNull();
      expect(l.response).toBeNull();
    }
    expect(lp.responded_at).not.toBeNull();
    expect(la.responded_at).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe('fid2-03: "0" no resumo do comunicado e no texto de apoio da pergunta', () => {
  it('o resumo "0" vira NULL nos dois lados', async () => {
    await clientes.rh.postar(`${PHP_RH}announcements&action=store`, {
      title: `${P}Comunicado zero Lado-P`,
      summary: '0',
      body_html: '<p>Corpo fictício.</p>',
      type: 'informativo',
      show_in_portal: '1',
    });
    const ra = await enviar('rh', '/comunicados', {
      titulo: `${P}Comunicado zero Lado-A`,
      resumo: '0',
      corpoHtml: '<p>Corpo fictício.</p>',
      tipo: 'informativo',
      portal: '1',
    });
    expect(ra.statusCode, ra.body).toBe(201);
    const resumos = await q(
      sql`SELECT title, summary FROM rh_announcements WHERE title LIKE ${`${P}Comunicado zero%`} ORDER BY title`,
    );
    expect(resumos).toEqual([
      { title: `${P}Comunicado zero Lado-A`, summary: null },
      { title: `${P}Comunicado zero Lado-P`, summary: null },
    ]);
  });

  it('o texto de apoio "0" vira NULL nos dois lados', async () => {
    await clientes.rh.postar(`${PHP_RH}surveys&action=store`, {
      title: `${P}Pesquisa zero Lado-P`,
      type: 'clima',
      status: 'rascunho',
      'questions[0][question]': 'Comente',
      'questions[0][type]': 'text',
      'questions[0][help_text]': '0',
    });
    const ra = await app('rh', 'POST', '/pesquisas', {
      titulo: `${P}Pesquisa zero Lado-A`,
      tipo: 'clima',
      situacao: 'rascunho',
      perguntas: [{ question: 'Comente', type: 'text', help_text: '0' }],
    });
    expect(ra.statusCode, ra.body).toBe(201);
    const apoios = await q(sql`
      SELECT s.title, q.help_text FROM rh_survey_questions q JOIN rh_surveys s ON s.id = q.survey_id
       WHERE s.title LIKE ${`${P}Pesquisa zero%`} ORDER BY s.title`);
    expect(apoios).toEqual([
      { title: `${P}Pesquisa zero Lado-A`, help_text: null },
      { title: `${P}Pesquisa zero Lado-P`, help_text: null },
    ]);
  });
});

// ---------------------------------------------------------------------------
describe('fid2-04: banco de talentos no CSV', () => {
  it('área vazia sai vazia, área NULL e sem vaga saem "-" (sem apóstrofo), como o TalentPoolController::export', async () => {
    await db().execute(
      sql`INSERT INTO rh_recruitment_jobs (title, status) VALUES (${`${P}Vaga CSV`}, 'aberta')`,
    );
    const vaga = Number(
      (await q(sql`SELECT id FROM rh_recruitment_jobs WHERE title = ${`${P}Vaga CSV`}`))[0]!.id,
    );
    const candidatos: [string, string | null, number | null][] = [
      ['vazia', '', null],
      ['nula', null, vaga],
      ['saude', 'Saúde', null],
      ['traco', '-x', vaga],
    ];
    for (const [nome, area, job] of candidatos) {
      await db().execute(sql`
        INSERT INTO rh_candidates (job_id, full_name, email, area, status, in_talent_pool, access_token)
        VALUES (${job}, ${`${P}Candidato ${nome}`}, ${`${P}${nome}@example.com`}, ${area}, 'banco_talentos', 1,
                ${nome.padEnd(64, '0')})`);
    }
    const csvPhp = (await clientes.rh.baixar(`${PHP_RH}talent_pool&action=export`)).bytes.toString('utf8');
    const rApp = await app('rh', 'GET', '/banco-de-talentos/exportar.csv');
    expect(rApp.statusCode).toBe(200);
    const linhaDe = (csv: string, email: string) => csv.split(/\r?\n/).find((l) => l.includes(email)) ?? '';
    const csvApp = rApp.rawPayload.toString('utf8');
    for (const [nome] of candidatos) {
      const email = `${P}${nome}@example.com`;
      const doPhp = linhaDe(csvPhp, email);
      expect(doPhp, nome).not.toBe('');
      // A única diferença que fica é a de propósito: a célula que começa com
      // "-" seguido de texto leva o apóstrofo no app (RHC69); o marcador "-" não.
      const esperada = nome === 'traco' ? doPhp.replace(';-x;', ";'-x;") : doPhp;
      expect(linhaDe(csvApp, email), nome).toBe(esperada);
    }
    // o que o PHP escreve: área vazia → célula vazia; NULL → '-'; sem vaga → '-'
    expect(linhaDe(csvApp, `${P}vazia@example.com`)).toContain(`@example.com;;;-;`);
    expect(linhaDe(csvApp, `${P}nula@example.com`)).toContain(`;-;"${P}Vaga CSV";`);
  });
});

// ---------------------------------------------------------------------------
describe('fid2-05: idade na lista de aniversariantes', () => {
  it('num ano anterior ao nascimento a idade sai negativa nos dois lados', async () => {
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, contract_type, status)
      VALUES (${`${P}Aniversariante Futuro`}, ${cpfFicticio(91)}, '1990-03-10', 'O', '2020-01-01', 'CLT', 'ativo')`);
    const id = Number(
      (await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(91)} ORDER BY id DESC LIMIT 1`))[0]!
        .id,
    );
    for (const [ano, idade] of [
      [1985, -5],
      [2026, 36],
    ] as const) {
      const htmlPhp = (await clientes.rh.get(`${PHP_RH}birthdays&month=3&year=${ano}`)).corpo;
      expect(htmlPhp, String(ano)).toContain(`10/03 — ${idade} anos`);
      const r = await app('rh', 'GET', `/aniversariantes?mes=3&ano=${ano}`);
      expect(r.statusCode, r.body).toBe(200);
      const item = r.json<{ itens: RH.Aniversariante[] }>().itens.find((i) => i.id === id);
      expect(item?.idade, String(ano)).toBe(idade);
    }
  });
});
