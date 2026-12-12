/**
 * Pesquisa "anônima" do RH sem horário que ligue a resposta a quem respondeu
 * (correção urgente U4 da migração total, 12/12/2026), contra o PHP de
 * verdade (php -S).
 *
 * Antes, a resposta (rh_survey_responses, sem user_id) e a participação
 * (rh_survey_participations, com user_id) eram gravadas na mesma transação,
 * no mesmo segundo: um JOIN por horário dizia quem respondeu o quê. E os ids
 * das respostas seguiam a ordem de chegada: com a hora da participação, a
 * ordem também denunciava. Agora, nas pesquisas anônimas:
 *   - a resposta leva como data o dia em que a PESQUISA foi criada (o mesmo
 *     para todas, sem hora) e um id aleatório (não segue a ordem de chegada);
 *   - a participação guarda só o dia (o portal mostra "Respondida em" sem
 *     hora).
 * As pesquisas identificadas não mudam.
 *
 * E o contador de ids da tabela (AUTO_INCREMENT) fica acima da faixa dos
 * ids aleatórios (migração 023): um id aleatório acima do contador o
 * empurrava, e a resposta identificada seguinte ganhava esse id + 1 — o
 * salto na sequência das identificadas apontava a linha anônima e o momento
 * em que ela entrou.
 *
 * Também o script de produção scripts/rh-pesquisas-anonimas.php (sem
 * --aplicar só conta e lista ids de pesquisa; com --aplicar trunca os
 * horários e embaralha os ids já gravados) e a consulta somente leitura
 * sql/consultas/rh-pesquisas-anonimas-producao.sql — pelas respostas SEM
 * usuário, seja qual for a marca de hoje da pesquisa (ela pode ter sido
 * trocada para identificada depois das respostas).
 *
 * Dados fictícios (prefixo durgb4_, CPFs 000.000.046-93 e 000.000.047-74),
 * apagados no fim.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp, type RespostaPhp } from '../apoio/servidorPhp';

const P = 'durgb4_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const CRIADA_EM = '2026-12-01 09:13:27';
/** Faixa dos ids aleatórios (Survey::ID_ANONIMO_MAX) e o mínimo do contador (migração 023). */
const ID_ANONIMO_MAX = 1099511627776n;
const CONTADOR_MINIMO = 2199023255552n;
const DIA_DA_PESQUISA = '2026-12-01 00:00:00';
const PESSOAS = [
  {
    chave: 'a',
    cpf: '00000004693',
    nome: 'Pessoa Fictícia Durgbquatro A',
    nota: '5',
    texto: 'Texto fictício da pessoa A',
  },
  {
    chave: 'b',
    cpf: '00000004774',
    nome: 'Pessoa Fictícia Durgbquatro B',
    nota: '2',
    texto: 'Texto fictício da pessoa B',
  },
];

let amb: AmbienteTeste;
let php: ServidorPhp;
let pastaDados = '';
let hash = '';
let admin: ClientePhp;
const clientes: Record<string, ClientePhp> = {};
const usuarios: Record<string, number> = {};

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hojeBr = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
/** DATETIME do MariaDB como texto 'AAAA-MM-DD HH:MM:SS' (o driver devolve Date ou string). */
function texto(v: unknown): string {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  return String(v);
}

/** Cria uma pesquisa ativa com duas perguntas (nota obrigatória e texto livre). */
async function pesquisa(
  titulo: string,
  anonima: boolean,
): Promise<{ id: number; nota: number; livre: number }> {
  await consulta(sql`INSERT INTO rh_surveys (title, type, anonymous, show_in_portal, status, created_at)
                     VALUES (${`${P}${titulo}`}, 'clima', ${anonima ? 1 : 0}, 1, 'ativa', ${CRIADA_EM})`);
  const [s] = await consulta(sql`SELECT id FROM rh_surveys WHERE title = ${`${P}${titulo}`}`);
  const id = Number(s?.id);
  await consulta(sql`INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
                     VALUES (${id}, 'Nota fictícia', 'rating', 1, 1), (${id}, 'Comentário fictício', 'text', 0, 2)`);
  const qs = await consulta(
    sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${id} ORDER BY sort_order`,
  );
  return { id, nota: Number(qs[0]?.id), livre: Number(qs[1]?.id) };
}

/**
 * Avisos da página de destino: os do layout do portal (avisos) e os do
 * portal do funcionário do RH (views/my/_top.php, sem role="alert").
 */
function mensagens(r: RespostaPhp): string[] {
  const doPortal = [
    ...r.corpo.matchAll(/<div class="alert alert-\w+ alert-dismissible fade show">([\s\S]*?)<button/g),
  ].map((m) => m[1]!.trim());
  return [...r.avisos.map((a) => a.texto), ...doPortal];
}

async function responder(
  chave: string,
  s: { id: number; nota: number; livre: number },
  nota: string,
  txt: string,
) {
  const r = await clientes[chave]!.postar('index.php?m=rh&page=surveys&action=respond', {
    survey_id: String(s.id),
    [`answers[${s.nota}]`]: nota,
    [`answers[${s.livre}]`]: txt,
  });
  return mensagens(r);
}

/** O AUTO_INCREMENT de rh_survey_responses (o próximo id automático). */
async function contador(): Promise<bigint> {
  const [l] = await consulta(sql`SELECT AUTO_INCREMENT AS a FROM information_schema.TABLES
                                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'`);
  return BigInt(String(l?.a));
}

/**
 * Contador baixo, como numa tabela de antes da migração 023 (ou depois de um TRUNCATE): tira as
 * respostas DESTE teste com id na faixa nova e devolve o contador ao maior id + 1.
 */
async function contadorBaixo(): Promise<void> {
  await consulta(sql`DELETE r FROM rh_survey_responses r JOIN rh_surveys s ON s.id = r.survey_id
                      WHERE s.title LIKE ${`${P}%`} AND r.id > ${String(ID_ANONIMO_MAX)}`);
  await consulta(sql`ALTER TABLE rh_survey_responses AUTO_INCREMENT = 1`);
  expect(await contador(), 'há outra resposta no banco com id acima da faixa anônima').toBeLessThan(
    CONTADOR_MINIMO,
  );
}

/** O "ataque": quem respondeu o quê, só com o banco (horário e ordem dos ids). */
async function ataque(surveyId: number) {
  const respostas = await consulta(
    sql`SELECT id, user_id, created_at FROM rh_survey_responses WHERE survey_id = ${surveyId} ORDER BY id`,
  );
  const participacoes = await consulta(
    sql`SELECT user_id, completed_at FROM rh_survey_participations WHERE survey_id = ${surveyId} ORDER BY completed_at, user_id`,
  );
  // JOIN pelo segundo: para cada pessoa, quais respostas têm o mesmo horário da participação
  const porHorario = participacoes.map((p) =>
    respostas.filter((r) => texto(r.created_at) === texto(p.completed_at)).map((r) => Number(r.id)),
  );
  // a pessoa fica identificada se o JOIN separa as respostas dela das dos outros
  const separa = porHorario.some((ids) => ids.length > 0 && ids.length < respostas.length);
  const ids = respostas.map((r) => BigInt(String(r.id))).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const consecutivos = ids.some((v, i) => i > 0 && v - ids[i - 1]! === 1n);
  return { respostas, participacoes, separa, consecutivos };
}

async function limpar(): Promise<void> {
  await consulta(sql`DELETE FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM rh_employees WHERE cpf IN (${PESSOAS[0]!.cpf}, ${PESSOAS[1]!.cpf})`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limpar();
  [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-rh-pesquisa-'));
  mkdirSync(join(pastaDados, 'logs'));
  mkdirSync(join(pastaDados, 'cache'));
  writeFileSync(
    join(pastaDados, 'config.php'),
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(pastaDados)};
return $c;
`,
  );
  php = await ServidorPhp.iniciar(
    BANCO,
    { UNIFICAR_CONFIG: join(pastaDados, 'config.php') },
    { sessoesProprias: true },
  );

  await criarUsuario(amb.deps.banco.db, { username: `${P}adm`, hash, admin: true });
  admin = new ClientePhp(php.url);
  await admin.entrar(`${P}adm`, SENHA);
  for (const p of PESSOAS) {
    const uid = await criarUsuario(amb.deps.banco.db, { username: `${P}${p.chave}`, hash, nome: p.nome });
    usuarios[p.chave] = uid;
    await conceder(amb.deps.banco.db, 'user', uid, 'rh', ['surveys.view', 'my.view']);
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date)
                       VALUES (${p.nome}, ${p.cpf}, '1990-01-01', 'O', '2020-01-01')`);
    const [e] = await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${p.cpf}`);
    await consulta(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${uid}, ${Number(e?.id)})`);
    const c = new ClientePhp(php.url);
    await c.entrar(`${P}${p.chave}`, SENHA);
    clientes[p.chave] = c;
  }
});

afterAll(async () => {
  await php?.parar();
  if (pastaDados) rmSync(pastaDados, { recursive: true, force: true });
  if (amb) {
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('RH, pesquisa anônima: horário e ordem não ligam a resposta à pessoa (U4)', () => {
  it('duas pessoas respondem em segundos diferentes; pelo banco não dá para saber quem respondeu o quê', async () => {
    const s = await pesquisa('anonima', true);
    const r1 = await responder('a', s, PESSOAS[0]!.nota, PESSOAS[0]!.texto);
    expect(r1).toContain('Resposta registrada. Obrigado por participar!');
    await dormir(1300);
    const r2 = await responder('b', s, PESSOAS[1]!.nota, PESSOAS[1]!.texto);
    expect(r2).toContain('Resposta registrada. Obrigado por participar!');

    const { respostas, participacoes, separa, consecutivos } = await ataque(s.id);
    expect(respostas).toHaveLength(4);
    expect(participacoes.map((p) => Number(p.user_id)).sort()).toEqual([usuarios.a, usuarios.b].sort());
    expect(respostas.every((r) => r.user_id === null)).toBe(true);
    // o JOIN por horário não separa ninguém (antes: cada pessoa ficava com as 2 respostas dela)
    expect(separa, 'o horário liga a resposta à participação').toBe(false);
    // nenhuma hora correlacionável: a resposta leva o dia da pesquisa; a participação, só o dia
    expect(new Set(respostas.map((r) => texto(r.created_at)))).toEqual(new Set([DIA_DA_PESQUISA]));
    for (const p of participacoes) expect(texto(p.completed_at)).toMatch(/ 00:00:00$/);
    expect(new Set(participacoes.map((p) => texto(p.completed_at))).size).toBe(1);
    // os ids não seguem a ordem de chegada (antes: 4 ids seguidos, os 2 primeiros da pessoa A)
    expect(consecutivos, 'ids das respostas em sequência').toBe(false);

    // o caminho legítimo: resultados e portal
    const resultados = await admin.get(`index.php?m=rh&page=surveys&action=show&id=${s.id}`);
    expect(resultados.status).toBe(200);
    expect(resultados.corpo).toMatch(
      /<div class="stat-value text-primary">2<\/div><div class="stat-label">Participantes/,
    );
    expect(resultados.corpo).toContain('3.5'); // média de 5 e 2
    expect(resultados.corpo).toContain(PESSOAS[0]!.texto);
    expect(resultados.corpo).toContain(PESSOAS[1]!.texto);
    const portal = await clientes.a!.get('index.php?m=rh&page=my');
    expect(portal.corpo).toContain(`Respondida em ${hojeBr()}</span>`);
    expect(portal.corpo).not.toContain(`${hojeBr()} 00:00`);
    const denovo = await responder('a', s, '1', 'de novo');
    expect(denovo).toContain('Você já respondeu esta pesquisa.');
  });

  it('pesquisa identificada continua como era (pessoa e horário na resposta)', async () => {
    const s = await pesquisa('identificada', false);
    const r = await responder('a', s, '4', 'Comentário identificado fictício');
    expect(r).toContain('Resposta registrada. Obrigado por participar!');
    const respostas = await consulta(
      sql`SELECT user_id, created_at FROM rh_survey_responses WHERE survey_id = ${s.id}`,
    );
    expect(respostas).toHaveLength(2);
    expect(respostas.every((x) => Number(x.user_id) === usuarios.a)).toBe(true);
    const [p] = await consulta(
      sql`SELECT completed_at FROM rh_survey_participations WHERE survey_id = ${s.id}`,
    );
    expect(texto(respostas[0]?.created_at)).toBe(texto(p?.completed_at));
  });

  it('o contador de ids não denuncia quando a resposta anônima entrou: as identificadas vizinhas ficam com ids seguidos', async () => {
    await contadorBaixo();
    const anon = await pesquisa('contador_anonima', true);
    const ident = [
      await pesquisa('contador_ident1', false),
      await pesquisa('contador_ident2', false),
      await pesquisa('contador_ident3', false),
    ];
    // identificada, anônima (A), identificada, anônima (B), identificada
    const ok = 'Resposta registrada. Obrigado por participar!';
    expect(await responder('a', ident[0]!, '4', 'Identificada 1')).toContain(ok);
    expect(await responder('a', anon, '5', 'Anônima da pessoa A (contador)')).toContain(ok);
    expect(await responder('a', ident[1]!, '3', 'Identificada 2')).toContain(ok);
    expect(await responder('b', anon, '2', 'Anônima da pessoa B (contador)')).toContain(ok);
    expect(await responder('a', ident[2]!, '1', 'Identificada 3')).toContain(ok);

    const ids = (
      await consulta(sql`SELECT id FROM rh_survey_responses
                          WHERE survey_id IN (${ident[0]!.id}, ${ident[1]!.id}, ${ident[2]!.id}) ORDER BY id`)
    ).map((l) => BigInt(String(l.id)));
    expect(ids).toHaveLength(6);
    // Antes: a resposta anônima (id aleatório acima do contador) empurrava o contador, e a
    // identificada seguinte saltava para id + 1 — o salto apontava a linha anônima.
    const saltos = ids.filter((v, i) => i > 0 && v - ids[i - 1]! !== 1n);
    expect(saltos, 'salto nos ids das respostas identificadas').toEqual([]);
    expect(ids[0]!).toBeGreaterThanOrEqual(CONTADOR_MINIMO);
    const anonimos = (
      await consulta(sql`SELECT id FROM rh_survey_responses WHERE survey_id = ${anon.id}`)
    ).map((l) => BigInt(String(l.id)));
    expect(anonimos).toHaveLength(4);
    for (const a of anonimos) expect(a).toBeLessThanOrEqual(ID_ANONIMO_MAX);
    expect(await contador()).toBe(ids[5]! + 1n);
  });

  it('a migração 023 e o esquema de instalação põem o contador acima da faixa dos ids anônimos', async () => {
    await contadorBaixo();
    const migracao = readFileSync(join(RAIZ, 'sql/migrations/023_rh_pesquisas_anonimas_contador.sql'), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c !== '');
    expect(migracao.length).toBeGreaterThan(0);
    for (const c of migracao) await consulta(sql.raw(c));
    expect(await contador()).toBeGreaterThanOrEqual(CONTADOR_MINIMO);
    // de novo (o runner pode reaplicar): continua igual
    const depois = await contador();
    for (const c of migracao) await consulta(sql.raw(c));
    expect(await contador()).toBe(depois);
    expect(readFileSync(join(RAIZ, 'sql/modules/rh.sql'), 'utf8')).toMatch(
      /CREATE TABLE IF NOT EXISTS `rh_survey_responses` \([\s\S]*?\) ENGINE=InnoDB AUTO_INCREMENT=2199023255552 /,
    );
  });
});

describe('Produção: consulta e script que desacoplam os horários já gravados (U4)', () => {
  function script(...args: string[]): { codigo: number; saida: string } {
    return scriptNoBanco(BANCO, ...args);
  }
  function scriptNoBanco(banco: string, ...args: string[]): { codigo: number; saida: string } {
    try {
      const saida = execFileSync(
        process.env.PHP_BIN ?? 'php',
        [join(RAIZ, 'scripts/rh-pesquisas-anonimas.php'), ...args],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_DB_NAME: banco },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      return { codigo: 0, saida };
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
    }
  }
  function comandosSql(): string[] {
    const t = readFileSync(join(RAIZ, 'sql/consultas/rh-pesquisas-anonimas-producao.sql'), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n');
    return t
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c !== '' && !/^SET NAMES/i.test(c));
  }
  async function bloco1(): Promise<Linha> {
    const [l] = await consulta(sql.raw(comandosSql()[0]!));
    return l!;
  }
  /** Estatísticas da tela de resultados (Survey::stats), com os textos em ordem para comparar. */
  function estatisticas(id: number): unknown {
    const saida = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
         Autoloader::register();
         $st = Survey::stats((int) $argv[1]);
         foreach ($st as &$x) { sort($x['texts']); unset($x['question']); }
         echo json_encode([$st, Survey::participantCount((int) $argv[1])]);`,
        String(id),
      ],
      { cwd: RAIZ, encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: BANCO } },
    );
    return JSON.parse(saida);
  }

  it('sem --aplicar só conta; com --aplicar trunca os horários e embaralha os ids; a consulta zera e as estatísticas não mudam', async () => {
    // como o código antigo gravava: resposta e participação no mesmo segundo, ids em sequência
    const s = await pesquisa('antiga', true);
    const ident = await pesquisa('antiga_identificada', false);
    const momentos = ['2026-12-02 10:15:07', '2026-12-03 16:42:51'];
    for (const [i, p] of PESSOAS.entries()) {
      const quando = momentos[i]!;
      await consulta(sql`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer, created_at)
                         VALUES (${s.id}, ${s.nota}, NULL, ${Number(p.nota)}, NULL, ${quando}),
                                (${s.id}, ${s.livre}, NULL, NULL, ${p.texto}, ${quando})`);
      await consulta(sql`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
                         VALUES (${s.id}, ${usuarios[p.chave]!}, ${quando})`);
    }
    await consulta(sql`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, created_at)
                       VALUES (${ident.id}, ${ident.nota}, ${usuarios.a!}, 3, '2026-12-04 08:01:02')`);
    await consulta(sql`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
                       VALUES (${ident.id}, ${usuarios.a!}, '2026-12-04 08:01:02')`);

    const antes = await ataque(s.id);
    expect(antes.separa, 'o problema existe nos dados antigos').toBe(true);
    expect(antes.consecutivos).toBe(true);
    const statsAntes = estatisticas(s.id);
    const b1 = await bloco1();
    expect(Number(b1.respostas_com_horario)).toBeGreaterThanOrEqual(4);
    expect(Number(b1.participacoes_com_horario)).toBeGreaterThanOrEqual(2);
    expect(Number(b1.respostas_ligaveis_pelo_segundo)).toBeGreaterThanOrEqual(4);

    // 1) sem --aplicar: nada muda; saída com contagens e o id da pesquisa, sem nomes nem respostas
    const previa = script();
    expect(previa.codigo, previa.saida).toBe(0);
    expect(previa.saida).toContain(String(s.id));
    expect(previa.saida).toContain('--aplicar');
    for (const p of PESSOAS) {
      expect(previa.saida).not.toContain(p.nome);
      expect(previa.saida).not.toContain(p.texto);
    }
    expect((await ataque(s.id)).respostas).toEqual(antes.respostas);

    // 2) com --aplicar
    const aplicado = script('--aplicar');
    expect(aplicado.codigo, aplicado.saida).toBe(0);
    const depois = await ataque(s.id);
    expect(depois.respostas).toHaveLength(4);
    expect(depois.separa).toBe(false);
    expect(depois.consecutivos).toBe(false);
    expect(new Set(depois.respostas.map((r) => texto(r.created_at)))).toEqual(new Set([DIA_DA_PESQUISA]));
    expect(depois.participacoes.map((p) => texto(p.completed_at)).sort()).toEqual([
      '2026-12-02 00:00:00',
      '2026-12-03 00:00:00',
    ]);
    // a tela de resultados mostra o mesmo
    expect(estatisticas(s.id)).toEqual(statsAntes);
    // a pesquisa identificada fica como estava
    const [ri] = await consulta(
      sql`SELECT user_id, created_at FROM rh_survey_responses WHERE survey_id = ${ident.id}`,
    );
    expect(Number(ri?.user_id)).toBe(usuarios.a);
    expect(texto(ri?.created_at)).toBe('2026-12-04 08:01:02');

    // 3) a consulta zera e rodar de novo não muda nada
    const b2 = await bloco1();
    expect(Number(b2.respostas_com_horario)).toBe(Number(b1.respostas_com_horario) - 4);
    expect(Number(b2.respostas_ligaveis_pelo_segundo)).toBe(Number(b1.respostas_ligaveis_pelo_segundo) - 4);
    const denovo = script('--aplicar');
    expect(denovo.codigo).toBe(0);
    expect((await ataque(s.id)).respostas).toEqual(depois.respostas);
    // o AUTO_INCREMENT segue acima de todos os ids: a próxima resposta identificada grava sem colidir
    const r = await responder('b', ident, '1', 'Depois do script');
    expect(r).toContain('Resposta registrada. Obrigado por participar!');
  });

  it('a consulta de produção é só leitura (todos os comandos são SELECT)', () => {
    for (const c of comandosSql()) expect(c).toMatch(/^SELECT\b/i);
  });

  it('pesquisa respondida anônima e depois trocada para identificada: script e consulta a pegam; resposta com usuário fica como estava', async () => {
    // Respondida quando era anônima (formato antigo: mesmo segundo, ids seguidos) e trocada depois.
    const trocada = await pesquisa('trocada', true);
    const momentos = ['2026-12-02 10:15:07', '2026-12-03 16:42:51'];
    for (const [i, p] of PESSOAS.entries()) {
      await consulta(sql`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer, created_at)
                         VALUES (${trocada.id}, ${trocada.nota}, NULL, ${Number(p.nota)}, NULL, ${momentos[i]!}),
                                (${trocada.id}, ${trocada.livre}, NULL, NULL, ${p.texto}, ${momentos[i]!})`);
      await consulta(sql`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
                         VALUES (${trocada.id}, ${usuarios[p.chave]!}, ${momentos[i]!})`);
    }
    await consulta(sql`UPDATE rh_surveys SET anonymous = 0 WHERE id = ${trocada.id}`);
    // Criada identificada, respondida com usuário e marcada anônima depois (bloco 3): não é do script.
    const marcada = await pesquisa('marcada_anonima', false);
    await consulta(sql`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, created_at)
                       VALUES (${marcada.id}, ${marcada.nota}, ${usuarios.a!}, 3, '2026-12-05 11:11:11')`);
    await consulta(sql`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
                       VALUES (${marcada.id}, ${usuarios.a!}, '2026-12-05 11:11:11')`);
    await consulta(sql`UPDATE rh_surveys SET anonymous = 1 WHERE id = ${marcada.id}`);
    const [identAntes] = await consulta(
      sql`SELECT id, user_id, created_at FROM rh_survey_responses WHERE survey_id = ${marcada.id}`,
    );

    expect((await ataque(trocada.id)).separa, 'o problema existe').toBe(true);
    const porPesquisa = async () =>
      (await consulta(sql.raw(comandosSql()[1]!))).map((l) => Number(l.pesquisa_id));
    expect(await porPesquisa()).toContain(trocada.id);
    expect(await porPesquisa()).not.toContain(marcada.id);

    const previa = script();
    expect(previa.codigo, previa.saida).toBe(0);
    expect(previa.saida).toContain(`pesquisa ${trocada.id}:`);
    expect(previa.saida).not.toContain(`pesquisa ${marcada.id}:`);
    const aplicado = script('--aplicar');
    expect(aplicado.codigo, aplicado.saida).toBe(0);

    const depois = await ataque(trocada.id);
    expect(depois.separa).toBe(false);
    expect(depois.consecutivos).toBe(false);
    expect(new Set(depois.respostas.map((r) => texto(r.created_at)))).toEqual(new Set([DIA_DA_PESQUISA]));
    expect(depois.participacoes.map((p) => texto(p.completed_at)).sort()).toEqual([
      '2026-12-02 00:00:00',
      '2026-12-03 00:00:00',
    ]);
    expect(await porPesquisa()).not.toContain(trocada.id);
    // a resposta COM usuário não é tocada (antes: perdia a hora e ganhava outro id)
    const [identDepois] = await consulta(
      sql`SELECT id, user_id, created_at FROM rh_survey_responses WHERE survey_id = ${marcada.id}`,
    );
    expect(identDepois).toEqual(identAntes);
    expect(texto(identDepois?.created_at)).toBe('2026-12-05 11:11:11');

    // O portal mostra só o dia na pesquisa trocada (a participação guarda só o dia), não "00:00".
    const portal = await clientes.a!.get('index.php?m=rh&page=my');
    expect(portal.corpo).toContain('Respondida em 02/12/2026</span>');
    expect(portal.corpo).not.toContain('02/12/2026 00:00');
  });

  it('banco errado: o script diz o motivo e sai com erro, sem gravar nada', () => {
    const r = scriptNoBanco('information_schema');
    expect(r.codigo).toBe(1);
    expect(r.saida).toMatch(/não foi possível ler o banco/i);
  });
});
