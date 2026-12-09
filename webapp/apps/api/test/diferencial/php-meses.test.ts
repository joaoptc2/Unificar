/**
 * Estouros de mês achados de passagem (a família do D1/D2 de
 * docs/analise-comportamentos-legado.md), corrigidos no PHP com a regra
 * aprovada do D1: somar meses de CALENDÁRIO e, se o dia não existe no mês de
 * destino, ficar no último dia do mês; séries de meses partem do dia 1
 * (Core\Datas). O PHP de verdade (php -S, as telas que a pessoa usa):
 *
 *  - Painel da manutenção: o gráfico "OS por mês (últimos 6 meses)" e a
 *    tabela dos Indicadores, com o relógio do PHP parado em 29, 30 e 31/03
 *    (antes: em 31/03 saía Oct, Dec, Dec, Jan, Mar, Mar — novembro e
 *    fevereiro sumiam; a tabela trazia uma 7ª linha com parte de setembro);
 *  - Painel do RH: o gráfico de vencimentos dos próximos 6 meses, com o
 *    relógio em 29, 30 e 31/01 (antes: em 31/01 saíam 4 meses, Jan, Mar,
 *    Mai, Jul);
 *  - Documentos controlados: próxima revisão = validade + N meses (antes:
 *    31/08/2027 + 6 meses gravava 02/03/2028); a validade do ano 0
 *    (0000-00-00) é recusada (antes: aceita, com a próxima revisão no ano 0);
 *  - Férias pedidas no Meu espaço sem período aquisitivo: início = 1 ano
 *    antes do gozo (antes: gozo em 29/02/2028 gravava 01/03/2027), e o texto
 *    que o portal grava na solicitação (o bloco 6 e o arquivo de correção
 *    leem a 3ª linha para saber se o portal calculou o início);
 *  - sql/consultas: os blocos 5 e 6 de datas-producao.sql (só leitura) e os
 *    arquivos próprios de correção opcional (datas-corrigir-*.sql), com o
 *    mariadb de verdade — só gravam com COMMIT, mesmo colados com o título ou
 *    sem os "-- " (antes: os modelos 5b/6b eram comentários a "descomentar";
 *    tirando o "-- " também do título, o START TRANSACTION sumia e o ROLLBACK
 *    não desfazia nada), e o documento revisado no banco 1 a 3 dias depois da
 *    validade fica fora (antes: aparecia e era "corrigido"); o COMMIT não
 *    muda o "Atualizado em" (antes: virava a hora da correção); nas férias,
 *    entram as que o portal calculou com só o fim do período informado e
 *    saem as de início digitado pela pessoa (antes: o contrário); o bloco 7
 *    lista os documentos com validade antes de 1900;
 *  - EmployeeAccess::nascimentoValido (senha em massa da frente de senhas):
 *    os limites de 14 e 100 anos em meses de calendário (antes: em 29/02/2028
 *    o "-14 years" aceitava quem nasceu em 01/03/2014).
 *
 * O relógio é o da libfaketime, como no harness de caracterização
 * (tests/caracterizacao/gerar.php): parado ao meio-dia UTC do dia (o mesmo
 * dia do calendário em qualquer fuso de -11h a +11h). O banco continua no
 * relógio real — as telas corrigidas mandam para a consulta as datas
 * calculadas no PHP, então o teste não depende dele. Dados fictícios, com
 * prefixo próprio, apagados no fim — inclusive o cache do painel do RH
 * (storage/cache/rh), que guarda o nome do funcionário fictício.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp, type RespostaPhp } from '../apoio/servidorPhp';

const P = 'dmeses_';
const SENHA = 'Senha@Forte1';
const CPF = '000.000.013-61';
/** Funcionário fictício só das férias semeadas para as consultas SQL. */
const CPF_SQL = '000.000.014-42';
const NOME = `${P}FUNCIONARIO FICTICIO`;
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
/** Unidade do painel (Auth: default_hospital_id, 1 no banco de testes). */
const HOSPITAL = 1;
/** Dias do painel do RH e o arquivo de cache (FileCache) que cada um deixa. */
const DIAS_RH = ['2027-01-29', '2027-01-30', '2027-01-31'];
const CACHE_RH = join(RAIZ, 'storage/cache/rh');
const cacheDoPainel = (dia: string) =>
  join(CACHE_RH, `${createHash('sha256').update(`dashboard.global.${dia}`).digest('hex')}.cache`);

let amb: AmbienteTeste;
let usuario: number;
let empregado: number;
/** storage/cache/rh já existia antes do teste? (se não, o teste a apaga no fim) */
let cacheRhExistia = true;

type Linha = Record<string, unknown>;

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'; vazio → '-' (Sanitize::formatDate do RH). */
const dataBr = (d: string) => (d ? d.split('-').reverse().join('/') : '-');
/**
 * O texto que o Meu espaço grava na solicitação de férias (rh_requests.body,
 * VacationController::request). O bloco 6 e o arquivo de correção das férias
 * leem a 3ª linha dele; o teste do portal confere que o PHP grava exatamente
 * isto.
 */
function corpoDoPortal(o: {
  inicio: string;
  fim: string;
  dias: number;
  pIni: string;
  pFim: string;
  notas: string;
}): string {
  return [
    'Solicitação de férias enviada pelo portal.',
    `Período de gozo: ${dataBr(o.inicio)} a ${dataBr(o.fim)} (${o.dias} dias)`,
    ...(o.pIni || o.pFim ? [`Período aquisitivo: ${dataBr(o.pIni)} a ${dataBr(o.pFim)}`] : []),
    'Abono pecuniário (dias vendidos): 0',
    o.notas ? `Observação: ${o.notas}` : '',
  ]
    .join('\n')
    .trim();
}
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
const textos = (r: RespostaPhp) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto.replace(/<[^>]+>/g, '').trim()}`);
/** Avisos do Meu espaço do RH (modules/rh/app/views/my/_top.php: sem role="alert", fora do layout do portal). */
const avisosDoMeuEspaco = (r: RespostaPhp) =>
  [...r.corpo.matchAll(/<div class="alert alert-(\w+) alert-dismissible[^"]*">([\s\S]*?)<button/g)].map(
    (m) => `${m[1]}: ${m[2]!.replace(/<[^>]+>/g, '').trim()}`,
  );

/** A libfaketime nos lugares de sempre (os mesmos de tests/caracterizacao/lib/comum.php). */
function libfaketime(): string {
  const candidatos = process.env.CARAC_LIBFAKETIME
    ? [process.env.CARAC_LIBFAKETIME]
    : [
        '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1',
        '/usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1',
        '/usr/lib/faketime/libfaketime.so.1',
        '/usr/lib64/faketime/libfaketime.so.1',
        '/usr/local/lib/faketime/libfaketime.so.1',
      ];
  const lib = candidatos.find((c) => existsSync(c));
  if (!lib) {
    throw new Error(
      'libfaketime não encontrada: apt install faketime (ou CARAC_LIBFAKETIME=<caminho do .so>)',
    );
  }
  return lib;
}

/** Sobe o PHP com o relógio parado no dia (ao meio-dia UTC) e entra como o administrador de teste. */
async function phpNoDia<T>(dia: string, fn: (c: ClientePhp) => Promise<T>): Promise<T> {
  const [a, m, d] = dia.split('-').map(Number) as [number, number, number];
  const php = await ServidorPhp.iniciar(BANCO, {
    LD_PRELOAD: libfaketime(),
    FAKETIME_FMT: '%s',
    FAKETIME: String(Date.UTC(a, m - 1, d, 12) / 1000),
    FAKETIME_DONT_FAKE_MONOTONIC: '1',
  });
  try {
    const c = new ClientePhp(php.url);
    await c.entrar(`${P}admin`, SENHA);
    return await fn(c);
  } catch (e) {
    // Mantém o erro original (e o diff do expect), com o log do PHP no fim.
    if (e instanceof Error) e.message += `\n--- log do php -S ---\n${php.log()}`;
    throw e;
  } finally {
    await php.parar();
  }
}

/** Contagem por mês ('AAAA-MM') no banco, para conferir o que a tela mostra. */
async function porMes(q: ReturnType<typeof sql>): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const l of await consulta(q)) r[String(l.ym)] = Number(l.total);
  return r;
}

beforeAll(async () => {
  cacheRhExistia = existsSync(CACHE_RH);
  amb = await montarAmbiente();
  await limpar();
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  usuario = await criarUsuario(amb.deps.banco.db, { username: `${P}admin`, hash: hash!, admin: true });
  await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
    VALUES (${NOME}, ${CPF}, '1990-01-01', 'O', '2020-01-01', 'ativo')`);
  const [e] = await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`);
  empregado = Number(e!.id);
});

async function limpar(): Promise<void> {
  await consulta(sql`DELETE FROM man_service_orders WHERE os_number LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM doc_documents WHERE title LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM notifications WHERE message LIKE ${`${P}%`}`);
  // rh_vacations, rh_expirations e rh_requests vão junto (ON DELETE CASCADE).
  await consulta(sql`DELETE FROM rh_employees WHERE cpf IN (${CPF}, ${CPF_SQL})`);
}

afterAll(async () => {
  if (amb) {
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
  // Nenhum arquivo do cache do RH pode ficar com os dados fictícios (o painel
  // guarda o nome do funcionário): o describe do painel apaga os seus; um
  // dia novo no teste que esqueça de apagar o próprio cai aqui.
  const sobras = existsSync(CACHE_RH)
    ? readdirSync(CACHE_RH).filter(
        (f) => f.endsWith('.cache') && readFileSync(join(CACHE_RH, f), 'utf8').includes(P),
      )
    : [];
  if (sobras.length > 0) {
    throw new Error(`storage/cache/rh ficou com ${sobras.length} arquivo(s) com dados do teste (${P}*)`);
  }
});

describe('Painel da manutenção: OS por mês dos últimos 6 meses (PHP)', () => {
  const MESES = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
  const ROTULOS = ['Oct/26', 'Nov/26', 'Dec/26', 'Jan/27', 'Feb/27', 'Mar/27'];

  beforeAll(async () => {
    // Fins de mês (o dia que o strtotime embaralhava) e um 30/09 às 12h, que
    // o "NOW() - 6 meses" de antes ainda pegava em 31/03 às 10h.
    const criadas = [
      '2026-09-30 12:00:00',
      '2026-10-31 18:00:00',
      '2026-11-30 08:00:00',
      '2026-11-01 00:00:00',
      '2026-12-31 23:59:59',
      '2027-01-29 09:00:00',
      '2027-02-28 10:00:00',
      '2027-02-01 10:00:00',
      '2027-02-15 10:00:00',
      '2027-03-01 07:00:00',
    ];
    for (const [i, c] of criadas.entries()) {
      await consulta(sql`INSERT INTO man_service_orders (hospital_id, os_number, title, type, status, created_at)
        VALUES (${HOSPITAL}, ${`${P}${i}`}, ${`${P}os ${i}`}, 'corrective', 'completed', ${c})`);
    }
  });

  for (const dia of ['2027-03-29', '2027-03-30', '2027-03-31']) {
    it(`em ${dia.split('-').reverse().join('/')}: os 6 meses, sem repetir nem pular, com as OS de cada mês`, async () => {
      const esperado = await porMes(sql`SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS total
        FROM man_service_orders WHERE hospital_id = ${HOSPITAL}
          AND created_at >= '2026-10-01' AND created_at < '2027-04-01' GROUP BY ym`);
      await phpNoDia(dia, async (c) => {
        const painel = (await c.get('index.php?m=manutencao&page=dashboard')).corpo;
        const rotulos = JSON.parse(/var labels\s*=\s*(\[.*?\]);/.exec(painel)![1]!) as string[];
        const valores = JSON.parse(/var vals\s*=\s*(\[.*?\]);/.exec(painel)![1]!) as number[];
        expect(rotulos).toEqual(ROTULOS);
        expect(valores).toEqual(MESES.map((m) => esperado[m] ?? 0));

        // Indicadores: a tabela "OS por Mês (Últimos 6 Meses)" tem só os meses
        // do gráfico — sem a 7ª linha com parte de setembro.
        const ind = (await c.get('index.php?m=manutencao&page=indicators')).corpo;
        const tabela = ind.slice(ind.indexOf('OS por Mês (Últimos 6 Meses)'));
        const linhas = [
          ...tabela.matchAll(/<td>(\d{4}-\d{2})<\/td>\s*<td><strong>(\d+)<\/strong><\/td>/g),
        ].map((x) => [x[1], Number(x[2])]);
        expect(linhas).toEqual(MESES.filter((m) => esperado[m]).map((m) => [m, esperado[m]]));
      });
    });
  }
});

describe('Painel do RH: vencimentos dos próximos 6 meses (PHP)', () => {
  const MESES = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];
  const ROTULOS = ['Jan/27', 'Fev/27', 'Mar/27', 'Abr/27', 'Mai/27', 'Jun/27'];

  beforeAll(async () => {
    for (const [i, v] of [
      '2027-01-28',
      '2027-01-31',
      '2027-02-28',
      '2027-04-30',
      '2027-06-30',
      '2027-07-01',
    ].entries()) {
      await consulta(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date)
        VALUES (${empregado}, 'certificacao', ${`${P}vencimento ${i}`}, ${v})`);
    }
  });

  // O cache do painel guarda o nome do funcionário fictício: não pode ficar no
  // checkout depois do teste (nem a pasta, se foi o teste que a criou).
  afterAll(() => {
    for (const dia of DIAS_RH) rmSync(cacheDoPainel(dia), { force: true });
    if (!cacheRhExistia && existsSync(CACHE_RH) && readdirSync(CACHE_RH).length === 0) {
      rmdirSync(CACHE_RH);
    }
  });

  for (const dia of DIAS_RH) {
    it(`em ${dia.split('-').reverse().join('/')}: os 6 meses a partir do atual, com os vencimentos de hoje ao fim de junho`, async () => {
      const esperado = await porMes(sql`SELECT DATE_FORMAT(ex.expiry_date, '%Y-%m') AS ym, COUNT(*) AS total
        FROM rh_expirations ex JOIN rh_employees e ON e.id = ex.employee_id
        WHERE e.status = 'ativo' AND ex.expiry_date >= ${dia} AND ex.expiry_date < '2027-07-01' GROUP BY ym`);
      // O painel guarda as métricas 5 minutos por dia (FileCache) e o relógio
      // aqui está parado: sem apagar, uma segunda rodada leria o cache da primeira.
      rmSync(cacheDoPainel(dia), { force: true });
      await phpNoDia(dia, async (c) => {
        const painel = (await c.get('index.php?m=rh&page=dashboard')).corpo;
        const dados = JSON.parse(/const data = (\{.*\});\s*$/m.exec(painel)![1]!) as {
          expiry: { labels: string[]; data: number[] };
        };
        expect(dados.expiry.labels).toEqual(ROTULOS);
        expect(dados.expiry.data).toEqual(MESES.map((m) => esperado[m] ?? 0));
      });
    });
  }
});

describe('Documentos controlados: próxima revisão = validade + N meses de calendário (PHP)', () => {
  const doc = (rota: string) => `index.php?m=documentos&url=${rota}`;
  const casos: [string, number, string][] = [
    ['2027-08-31', 6, '2028-02-29'], // antes 2028-03-02
    ['2026-08-31', 6, '2027-02-28'], // antes 2027-03-03
    ['2027-08-30', 6, '2028-02-29'], // antes 2028-03-01
    ['2027-05-31', 1, '2027-06-30'], // antes 2027-07-01
    ['2028-02-29', 12, '2029-02-28'], // antes 2029-03-01
    ['2027-01-15', 12, '2028-01-15'], // sem estouro: igual a antes
  ];

  it('ao cadastrar, a próxima revisão fica no último dia do mês quando o dia não existe', async () => {
    await phpNoDia('2027-01-31', async (c) => {
      await c.get(doc('documents/create'));
      for (const [validade, meses, esperado] of casos) {
        const titulo = `${P}doc ${validade} +${meses}`;
        const r = await c.postar(doc('documents/store'), {
          title: titulo,
          category: 'Teste',
          is_controlled: '1',
          source: 'upload',
          status: 'approved',
          confidentiality: 'internal',
          expiration_date: validade,
          review_interval_months: String(meses),
          notify_days: '30',
        });
        expect(textos(r)).toEqual(['success: Documento cadastrado com sucesso!']);
        const [d] = await consulta(
          sql`SELECT DATE_FORMAT(next_review_date, '%Y-%m-%d') AS p FROM doc_documents WHERE title = ${titulo}`,
        );
        expect([validade, meses, d!.p]).toEqual([validade, meses, esperado]);
      }
    });
  });

  it('ao editar a validade, a próxima revisão é recalculada com a mesma regra', async () => {
    const titulo = `${P}doc editado`;
    const campos = {
      title: titulo,
      category: 'Teste',
      source: 'upload',
      confidentiality: 'internal',
      notify_days: '30',
    };
    const proxima = async () =>
      (
        await consulta(
          sql`SELECT DATE_FORMAT(next_review_date, '%Y-%m-%d') AS p FROM doc_documents WHERE title = ${titulo}`,
        )
      )[0]!.p;
    await phpNoDia('2027-01-31', async (c) => {
      await c.get(doc('documents/create'));
      let r = await c.postar(doc('documents/store'), {
        ...campos,
        is_controlled: '1',
        status: 'approved',
        expiration_date: '2027-01-15',
        review_interval_months: '12',
      });
      expect(textos(r)).toEqual(['success: Documento cadastrado com sucesso!']);
      expect(await proxima()).toBe('2028-01-15');
      const [{ id }] = (await consulta(sql`SELECT id FROM doc_documents WHERE title = ${titulo}`)) as [
        { id: number },
      ];
      await c.get(doc(`documents/edit?id=${id}`));
      r = await c.postar(doc('documents/update'), {
        ...campos,
        id: String(id),
        expiration_date: '2027-10-31',
        review_interval_months: '4',
      });
      expect(textos(r)[0]).toMatch(/^success: Documento atualizado com sucesso!/);
    });
    expect(await proxima()).toBe('2028-02-29'); // antes 2028-03-02
  });

  it('validade do ano 0 (0000-00-00) é recusada como inválida, ao cadastrar e ao editar; o ano 1 ainda tem próxima revisão', async () => {
    // Antes: o strtotime("0000-00-00") é negativo e passava no "!strtotime"; o
    // documento era gravado com a próxima revisão no ano 0 (0000-05-30) — e,
    // com a regra de meses de calendário, ela ficaria vazia.
    const base = {
      category: 'Teste',
      source: 'upload',
      confidentiality: 'internal',
      notify_days: '30',
      review_interval_months: '6',
    };
    const gravado = async (titulo: string) =>
      consulta(sql`SELECT DATE_FORMAT(expiration_date, '%Y-%m-%d') AS v,
          DATE_FORMAT(next_review_date, '%Y-%m-%d') AS p FROM doc_documents WHERE title = ${titulo}`);
    await phpNoDia('2027-01-31', async (c) => {
      await c.get(doc('documents/create'));
      for (const validade of ['0000-00-00', '0000-05-10']) {
        const titulo = `${P}doc ano0 ${validade}`;
        const r = await c.postar(doc('documents/store'), {
          ...base,
          title: titulo,
          is_controlled: '1',
          status: 'approved',
          expiration_date: validade,
        });
        expect([validade, textos(r)]).toEqual([validade, ['danger: Data de validade inválida.']]);
        expect(await gravado(titulo)).toEqual([]);
      }
      // O limite é o ano 1 (a mesma regra de Core\Datas): ainda tem próxima revisão.
      const ano1 = `${P}doc ano1`;
      let r = await c.postar(doc('documents/store'), {
        ...base,
        title: ano1,
        is_controlled: '1',
        status: 'approved',
        expiration_date: '0001-08-31',
      });
      expect(textos(r)).toEqual(['success: Documento cadastrado com sucesso!']);
      expect(await gravado(ano1)).toEqual([{ v: '0001-08-31', p: '0002-02-28' }]);

      // Na edição, o mesmo: recusa e o documento fica como estava.
      const [{ id }] = (await consulta(sql`SELECT id FROM doc_documents WHERE title = ${ano1}`)) as [
        { id: number },
      ];
      await c.get(doc(`documents/edit?id=${id}`));
      r = await c.postar(doc('documents/update'), {
        ...base,
        id: String(id),
        title: ano1,
        expiration_date: '0000-00-00',
      });
      expect(textos(r)).toEqual(['danger: Data de validade inválida.']);
    });
    expect(await gravado(`${P}doc ano1`)).toEqual([{ v: '0001-08-31', p: '0002-02-28' }]);
  });

  it('"Registrar revisão" e "Aprovar" somam no banco (DATE_ADD), que já fica no último dia do mês', async () => {
    const [r] =
      await consulta(sql`SELECT DATE_FORMAT(DATE_ADD('2027-08-31', INTERVAL 6 MONTH), '%Y-%m-%d') AS a,
      DATE_FORMAT(DATE_ADD('2027-01-31', INTERVAL 1 MONTH), '%Y-%m-%d') AS b`);
    expect(r).toEqual({ a: '2028-02-29', b: '2027-02-28' });
  });
});

describe('Férias pedidas no Meu espaço sem período aquisitivo (PHP)', () => {
  it('o início do período aquisitivo é 1 ano antes do gozo, em meses de calendário; o texto da solicitação diz o que a pessoa preencheu', async () => {
    await consulta(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${usuario}, ${empregado})`);
    // [gozo início, gozo fim, dias, fim do período informado, início esperado]
    const casos: [string, string, number, string, string][] = [
      ['2028-02-29', '2028-03-09', 10, '', '2027-02-28'], // antes 2027-03-01
      ['2027-12-31', '2028-01-09', 10, '', '2026-12-31'], // sem estouro: igual a antes
      ['2032-02-29', '2032-03-05', 6, '2032-01-10', '2031-02-28'], // só o fim informado: antes 2031-03-01
    ];
    await phpNoDia('2027-01-31', async (c) => {
      await c.get('index.php?m=rh&page=my');
      for (const [inicio, fim, , pFim] of casos) {
        const r = await c.postar('index.php?m=rh&page=vacations&action=request', {
          start_date: inicio,
          end_date: fim,
          period_start: '',
          period_end: pFim,
          sold_days: '0',
          notes: '',
        });
        expect(avisosDoMeuEspaco(r)).toEqual([
          'success: Solicitação de férias enviada para aprovação do RH.',
        ]);
      }
    });
    const linhas = await consulta(sql`SELECT DATE_FORMAT(v.start_date, '%Y-%m-%d') AS gozo,
        DATE_FORMAT(v.period_start, '%Y-%m-%d') AS ini, DATE_FORMAT(v.period_end, '%Y-%m-%d') AS fim, r.body AS corpo
      FROM rh_vacations v JOIN rh_requests r ON r.vacation_id = v.id AND r.type = 'ferias'
      WHERE v.employee_id = ${empregado} ORDER BY v.start_date`);
    expect(linhas).toEqual(
      [...casos]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([inicio, fim, dias, pFim, ini]) => ({
          gozo: inicio,
          ini,
          fim: pFim || inicio,
          // O formato que o bloco 6 e datas-corrigir-periodo-ferias.sql leem.
          corpo: corpoDoPortal({ inicio, fim, dias, pIni: '', pFim, notas: '' }),
        })),
    );
  });
});

describe('sql/consultas: blocos 5 a 7 (leitura) e os arquivos próprios de correção (mariadb de verdade)', () => {
  const pasta = join(RAIZ, 'sql/consultas');
  const LEITURA = 'datas-producao.sql';
  const DOCS = 'datas-corrigir-revisao-documentos.sql';
  const FERIAS = 'datas-corrigir-periodo-ferias.sql';
  const CAB_DOCS = 'id\thospital_id\tstatus\texpiration_date\treview_interval_months';
  const CAB_FERIAS = 'id\temployee_id\tstatus\tstart_date\tinicio_gravado';
  const CAB_VALIDADE = 'id\thospital_id\tstatus\tvalidade\trevisao_gravada\trecusada_pela_tela';
  /** "Atualizado em" de todos os registros semeados (o COMMIT não pode mudar). */
  const ATUALIZADO = '2027-01-05 09:00:00';
  const conexao = [
    ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
    '-u',
    process.env.DB_USER ?? 'root',
    ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
  ];
  /** O texto na entrada do cliente, como colado nele; com `forcar`, segue depois de erro (como o interativo). */
  const rodar = (entrada: string, forcar = false) => {
    const r = spawnSync(
      'mariadb',
      ['--default-character-set=utf8mb4', ...(forcar ? ['--force'] : []), ...conexao, BANCO],
      { input: entrada, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    return { rc: r.status, saida: r.stdout, erros: r.stderr };
  };
  const arquivo = (nome: string) => readFileSync(join(pasta, nome), 'utf8');
  /** Linhas (colunas) do resultado cujo cabeçalho começa com `cab`, na saída do mariadb em lote. */
  const bloco = (saida: string, cab: string): string[][] => {
    const linhas = saida.split('\n');
    const i = linhas.findIndex((l) => l.startsWith(cab));
    if (i < 0) return [];
    const out: string[][] = [];
    for (const l of linhas.slice(i + 1)) {
      if (!/^\d/.test(l)) break;
      out.push(l.split('\t'));
    }
    return out;
  };
  const ids: Record<string, string> = {};
  /** Letras (A..M, X, Y) dos nossos registros listados no bloco. */
  const listados = (linhas: string[][]) =>
    linhas
      .map((c) => Object.keys(ids).find((k) => ids[k] === c[0]))
      .filter((k): k is string => k !== undefined)
      .sort();
  const estado = async () => ({
    docs: Object.fromEntries(
      (
        await consulta(sql`SELECT title, DATE_FORMAT(next_review_date, '%Y-%m-%d') AS p
          FROM doc_documents WHERE title LIKE ${`${P}sql %`}`)
      ).map((l) => [String(l.title).slice(-1), l.p]),
    ),
    ferias: Object.fromEntries(
      (
        await consulta(sql`SELECT notes, DATE_FORMAT(period_start, '%Y-%m-%d') AS p
          FROM rh_vacations WHERE notes LIKE ${`${P}sql %`}`)
      ).map((l) => [String(l.notes).slice(-1), l.p]),
    ),
  });
  /** "Atualizado em" distintos dos registros semeados (tem de ser só ATUALIZADO). */
  const atualizados = async () =>
    (
      await consulta(sql`SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS u FROM doc_documents
          WHERE title LIKE ${`${P}sql %`}
        UNION SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') FROM rh_vacations WHERE notes LIKE ${`${P}sql %`}`)
    ).map((l) => l.u);
  const INICIAL = {
    docs: {
      A: '2028-03-02',
      B: '2028-03-02',
      C: '2028-02-29',
      D: '2028-03-10',
      E: '2028-03-02',
      X: '0028-02-29',
      Y: '0000-05-30',
    },
    ferias: {
      F: '2027-03-01',
      G: '2027-01-10',
      H: '2027-03-01',
      I: '2027-03-01',
      J: '2027-03-01',
      K: '2027-03-01',
      L: '2027-03-01',
      M: '2027-03-01',
    },
  };

  beforeAll(async () => {
    // Gravados como o código antigo grava (validade 31/08/2027, revisar a cada 6 meses):
    //  A: formulário antigo, estouro (02/03/2028);
    //  B: estouro, depois "Registrar revisão" em 02/09/2027 — a conta do banco
    //     (DATE_ADD(CURDATE(), 6 MONTH)) dá 02/03/2028 de novo, mas está CERTA;
    //  C: certo (29/02/2028);  D: revisado no banco em 10/09/2027 (10/03/2028);
    //  E: revisado em 05/01/2027 e DEPOIS editado no formulário antigo (estouro).
    //  X: validade com o ano de 2 dígitos (0027-08-31, D11; a tela ainda aceita);
    //  Y: validade 0000-00-00 gravada pela tela antiga (próxima revisão 0000-05-30).
    const docs: [string, string, string, string | null][] = [
      ['A', '2027-08-31', '2028-03-02', null],
      ['B', '2027-08-31', '2028-03-02', '2027-09-02 10:00:00'],
      ['C', '2027-08-31', '2028-02-29', null],
      ['D', '2027-08-31', '2028-03-10', '2027-09-10 10:00:00'],
      ['E', '2027-08-31', '2028-03-02', '2027-01-05 09:00:00'],
      ['X', '0027-08-31', '0028-02-29', null],
      ['Y', '0000-00-00', '0000-05-30', null],
    ];
    for (const [k, validade, proxima, revisado] of docs) {
      await consulta(sql`INSERT INTO doc_documents (hospital_id, title, category, is_controlled, status,
          expiration_date, review_interval_months, next_review_date, last_reviewed_at, updated_at)
        VALUES (${HOSPITAL}, ${`${P}sql ${k}`}, 'Teste', 1, 'approved', ${validade}, 6, ${proxima}, ${revisado}, ${ATUALIZADO})`);
    }
    const [b] = await consulta(
      sql`SELECT DATE_FORMAT(DATE_ADD(DATE('2027-09-02 10:00:00'), INTERVAL 6 MONTH), '%Y-%m-%d') AS p`,
    );
    expect(b!.p).toBe('2028-03-02'); // a conta de document_mark_reviewed para B
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}FERIAS SQL`}, ${CPF_SQL}, '1990-01-01', 'O', '2020-01-01', 'ativo')`);
    // Férias com gozo de 29/02 a 09/03/2028, gravadas como o Meu espaço antigo
    // grava, com a solicitação (rh_requests) e o texto que o portal escreve
    // nela (null = sem solicitação: cadastro do RH). [letra, início e fim
    // gravados, início e fim que a pessoa informou no portal]
    //  F: os dois em branco — início calculado com estouro (01/03/2027);
    //  H: só o FIM informado — início calculado com estouro (antes ficava fora);
    //  I: só o INÍCIO informado, 01/03/2027 (antes era "corrigido");
    //  J: os dois informados, 01/03/2027 a 28/02/2028;
    //  K: os dois informados, fim = início do gozo (antes era "corrigido");
    //  L: sem solicitação do portal, digitado no RH (antes era "corrigido");
    //  M: só o fim informado, mas o RH mudou o fim depois (na dúvida, não mexe);
    //  G: período informado, sem relação com o estouro.
    const ferias: [string, string, string, [string, string] | null][] = [
      ['F', '2027-03-01', '2028-02-29', ['', '']],
      ['H', '2027-03-01', '2028-01-10', ['', '2028-01-10']],
      ['I', '2027-03-01', '2028-02-29', ['2027-03-01', '']],
      ['J', '2027-03-01', '2028-02-28', ['2027-03-01', '2028-02-28']],
      ['K', '2027-03-01', '2028-02-29', ['2027-03-01', '2028-02-29']],
      ['L', '2027-03-01', '2028-02-29', null],
      ['M', '2027-03-01', '2028-01-20', ['', '2028-01-10']],
      ['G', '2027-01-10', '2028-01-09', null],
    ];
    for (const [k, inicio, fim, portal] of ferias) {
      const notas = `${P}sql ${k}`;
      await consulta(sql`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status, notes, updated_at)
        SELECT id, ${inicio}, ${fim}, '2028-02-29', '2028-03-09', 10, 'solicitada', ${notas}, ${ATUALIZADO}
          FROM rh_employees WHERE cpf = ${CPF_SQL}`);
      if (portal) {
        const corpo = corpoDoPortal({
          inicio: '2028-02-29',
          fim: '2028-03-09',
          dias: 10,
          pIni: portal[0],
          pFim: portal[1],
          notas,
        });
        await consulta(sql`INSERT INTO rh_requests (employee_id, type, vacation_id, subject, body, status)
          SELECT employee_id, 'ferias', id, ${`Férias: 29/02/2028 a 09/03/2028 (10 dias)`}, ${corpo}, 'pendente'
            FROM rh_vacations WHERE notes = ${notas}`);
      }
    }
    for (const l of await consulta(sql`SELECT id, title AS t FROM doc_documents WHERE title LIKE ${`${P}sql %`}
        UNION ALL SELECT id, notes FROM rh_vacations WHERE notes LIKE ${`${P}sql %`}`)) {
      ids[String(l.t).slice(-1)] = String(l.id);
    }
    expect(await estado()).toEqual(INICIAL);
    expect(await atualizados()).toEqual([ATUALIZADO]);
  });

  it('datas-producao.sql roda inteiro, só lê, e os blocos 5 e 6 listam só os estourados (o revisado no banco e o início digitado ficam fora)', async () => {
    const texto = arquivo(LEITURA);
    const comandos = texto
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n');
    expect(comandos).not.toMatch(/\b(UPDATE|INSERT|DELETE|REPLACE|START\s+TRANSACTION|COMMIT)\b/i);
    const r = rodar(texto);
    expect([r.rc, r.erros]).toEqual([0, '']);
    expect(listados(bloco(r.saida, CAB_DOCS))).toEqual(['A', 'E']);
    expect(r.saida).toContain(`${CAB_DOCS}\trevisado_em\t`); // a última revisão aparece na lista
    // Só os que o portal calculou: os dois em branco (F) e só o fim (H).
    expect(listados(bloco(r.saida, CAB_FERIAS))).toEqual(['F', 'H']);
    // Bloco 7: validade antes de 1900; a do ano 0 é a que a tela recusa.
    const validades = bloco(r.saida, CAB_VALIDADE).filter((c) => ids.X === c[0] || ids.Y === c[0]);
    expect(validades.map((c) => [listados([c])[0], c[3], c[5]]).sort()).toEqual([
      ['X', '0027-08-31', '0'],
      ['Y', '0000-00-00', '1'],
    ]);
    expect(await estado()).toEqual(INICIAL);
  });

  it('cada arquivo de correção, rodado com "mariadb banco < arquivo", lista os mesmos do bloco e não grava nada', async () => {
    for (const [nome, cab, esperado] of [
      [DOCS, CAB_DOCS, ['A', 'E']],
      [FERIAS, CAB_FERIAS, ['F', 'H']],
    ] as const) {
      const r = rodar(arquivo(nome));
      expect([nome, r.rc, r.erros]).toEqual([nome, 0, '']);
      expect(listados(bloco(r.saida, cab))).toEqual(esperado);
      expect(await estado()).toEqual(INICIAL);
    }
  });

  it('colado INTEIRO (com o título) e ROLLBACK: nada muda; tirando o "-- " de todas as linhas, a trava não deixa a UPDATE gravar sem transação', async () => {
    for (const [nome, coluna, n] of [
      [DOCS, 'documentos_corrigidos', 2],
      [FERIAS, 'ferias_corrigidas', 2],
    ] as const) {
      let r = rodar(`${arquivo(nome)}\nROLLBACK;\n`, true);
      expect([nome, r.erros]).toEqual([nome, '']);
      // Pelo menos os nossos (o banco de testes pode ter outros estourados), na transação.
      const [, mudou] = new RegExp(`${coluna}\ttransacao_aberta\n(\\d+)\t1\n`).exec(r.saida) ?? [];
      expect(Number(mudou)).toBeGreaterThanOrEqual(n);
      expect(r.saida).toContain('ainda_com_estouro\n0\n');
      expect(await estado()).toEqual(INICIAL);

      // O erro do modelo antigo: o "-- " tirado também do título/cabeçalho
      // engole o START TRANSACTION. Agora a UPDATE muda 0 linhas.
      r = rodar(`${arquivo(nome).replace(/^-- ?/gm, '')}\nROLLBACK;\n`, true);
      expect(r.erros).toMatch(/ERROR 1064/);
      expect(r.saida).toContain(`${coluna}\ttransacao_aberta\n0\t0\n`);
      expect(await estado()).toEqual(INICIAL);
    }
  });

  it('colado inteiro e COMMIT: corrige só os estourados, sem mudar o "Atualizado em", e os blocos 5 e 6 voltam vazios', async () => {
    for (const nome of [DOCS, FERIAS]) {
      const r = rodar(`${arquivo(nome)}\nCOMMIT;\n`);
      expect([nome, r.rc, r.erros]).toEqual([nome, 0, '']);
    }
    expect(await estado()).toEqual({
      docs: { ...INICIAL.docs, A: '2028-02-29', E: '2028-02-29' },
      ferias: { ...INICIAL.ferias, F: '2027-02-28', H: '2027-02-28' },
    });
    // Antes: os corrigidos ganhavam a hora da correção (ON UPDATE current_timestamp()).
    expect(await atualizados()).toEqual([ATUALIZADO]);
    const r = rodar(arquivo(LEITURA));
    expect(listados(bloco(r.saida, CAB_DOCS))).toEqual([]);
    expect(listados(bloco(r.saida, CAB_FERIAS))).toEqual([]);
  });
});

describe('Senha em massa: limites de idade em meses de calendário (EmployeeAccess::nascimentoValido)', () => {
  it('em 29/02 o limite de 14 anos é 28/02 (não 01/03); o de 100 anos também fica no último dia do mês', () => {
    // [nascimento, hoje, vale como senha?]
    const casos: [string, string, boolean][] = [
      ['2014-02-28', '2028-02-29', true], // 14 anos exatos
      ['2014-03-01', '2028-02-29', false], // 13 anos: o "-14 years" dava limite 01/03/2014 (antes: true)
      ['2014-03-01', '2028-02-28', false],
      ['2014-02-28', '2028-02-28', true],
      ['1928-02-29', '2028-02-29', true], // 100 anos exatos
      ['1928-02-28', '2028-02-29', false],
      ['1900-02-28', '2000-02-29', true], // o "-100 years" dava limite 01/03/1900 (antes: false)
      ['1900-02-27', '2000-02-29', false],
      ['2012-12-09', '2026-12-09', true], // sem estouro: igual a antes
      ['2012-12-10', '2026-12-09', false],
      ['1926-12-09', '2026-12-09', true],
      ['1926-12-08', '2026-12-09', false],
      ['1990-05-17', '2028-02-30', false], // "hoje" inválido: ninguém entra
    ];
    const codigo = `
      require 'scripts/_cli.php'; require 'core/bootstrap.php';
      require_once 'modules/rh/app/helpers/Autoloader.php'; Autoloader::register();
      $casos = json_decode('${JSON.stringify(casos)}', true);
      echo json_encode(array_map(fn ($c) => [$c[0], $c[1], EmployeeAccess::nascimentoValido($c[0], $c[1])], $casos));`;
    const saida = execFileSync(process.env.PHP_BIN ?? 'php', ['-r', codigo], {
      cwd: RAIZ,
      env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
      encoding: 'utf8',
    });
    expect(JSON.parse(saida)).toEqual(casos);
  });
});
