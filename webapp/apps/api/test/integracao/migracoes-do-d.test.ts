/**
 * As migrações do D (etapa 11, webapp/docs/virada.md V1, V3, V4 e V5):
 *
 *  - V1: o executor do Node lê sql/migrations e depois sql/migrations/node/
 *    (as do D), grava `node/<arquivo>` em schema_migrations, roda a de cima
 *    primeiro e não acha pendência na segunda vez; o --marcar-todas (banco
 *    novo, criado do sql/) marca só as de cima; a tela de Atualizações lê as
 *    duas; o migrate.php do PHP, no mesmo banco, continua sem pendência e sem
 *    enxergar a subpasta;
 *  - V3/V4/V5: as quatro do repositório aplicadas duas vezes seguidas numa
 *    cópia do banco do app, sem erro (idempotentes);
 *  - V4: aprovar, editar e excluir férias cria, move e apaga o bloco da
 *    agenda pela coluna vacation_id; um bloco antigo só com o título
 *    "[vac:N]" continua reconhecido; um bloco cujo título foi editado na
 *    agenda continua ligado (antes, pelo título, ficava órfão);
 *  - V5: o EXPLAIN das duas conferências de "aviso já dado" (conselho do RH e
 *    avisos da Manutenção) usa o idx_notif_dedup.
 *
 * Roda no banco do app (com as migrações do D; scripts/bancos-de-teste.mjs).
 * Dados fictícios: prefixo migd_, CPF 000.000.0XX-XX, e-mails @example.com.
 */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import {
  arquivosDeMigracao,
  dividirSql,
  estadoDasMigracoes,
  lerArquivoDeMigracao,
} from '../../src/admin/migracoes';
import { principal as migracoes } from '../../src/migracoes';
import { consultaDoAvisoDeHoje } from '../../src/modulos/manutencao/rotina';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, bancoDaCopia, BANCO_TESTE, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'migd_';
const SENHA = 'Senha@Forte1';
const SOQUETE = process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock';
const MIGRACOES_DO_REPOSITORIO = join(RAIZ, 'sql/migrations');

type Linha = Record<string, unknown>;
const linhas = (r: unknown) => (r as [Linha[]])[0];

let amb: AmbienteTeste;
const db = () => amb.deps.banco.db;
const q = async (c: ReturnType<typeof sql>) => linhas(await db().execute(c));

beforeAll(async () => {
  amb = await montarAmbiente();
});

afterAll(async () => {
  await amb?.encerrar();
});

// ---------------------------------------------------------------------------
// V1: o executor lê as duas pastas
// ---------------------------------------------------------------------------

describe('V1: o executor do Node lê sql/migrations e depois sql/migrations/node/', () => {
  const sufixo = randomBytes(3).toString('hex');
  const BANCO = nomeDaCopia(`migd_${sufixo}`);
  const NOVO = nomeDaCopia(`migdn_${sufixo}`);
  let pasta = '';

  const env = (banco: string) => ({
    DB_SOCKET: SOQUETE,
    DB_NAME: banco,
    MIGRACOES_DIR: pasta,
    MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
    MIGRACOES_DB_PASSWORD: process.env.DB_PASSWORD ?? '',
  });

  beforeAll(async () => {
    for (const b of [BANCO, NOVO]) {
      await db().execute(sql.raw(`DROP DATABASE IF EXISTS \`${b}\``));
      await db().execute(
        sql.raw(`CREATE DATABASE \`${b}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`),
      );
      // o comando audita a aplicação (migrations.apply), como o PHP
      await db().execute(sql.raw(`CREATE TABLE \`${b}\`.audit_log LIKE \`${BANCO_TESTE}\`.audit_log`));
    }
    pasta = mkdtempSync(join(tmpdir(), 'migd-'));
    mkdirSync(join(pasta, 'node'));
    // A do D depende da de cima: só passa se a de cima rodar antes.
    writeFileSync(
      join(pasta, '001_cima.sql'),
      'CREATE TABLE cima (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB;\n',
    );
    writeFileSync(
      join(pasta, 'node', '001_do_d.sql'),
      'ALTER TABLE cima ADD COLUMN IF NOT EXISTS do_d INT NULL;\n',
    );
    writeFileSync(join(pasta, 'node', 'leia-me.txt'), 'não é migração');
  });

  afterAll(async () => {
    if (pasta) rmSync(pasta, { recursive: true, force: true });
    for (const b of [BANCO, NOVO]) await db().execute(sql.raw(`DROP DATABASE IF EXISTS \`${b}\``));
  });

  it('lista as de cima e depois as do D, como node/<arquivo>, e só lê arquivo de dentro das duas pastas', () => {
    expect(arquivosDeMigracao(pasta)).toEqual({
      pastaEncontrada: true,
      arquivos: ['001_cima.sql', 'node/001_do_d.sql'],
    });
    expect(lerArquivoDeMigracao(pasta, 'node/001_do_d.sql')).toContain('do_d');
    expect(lerArquivoDeMigracao(pasta, '001_cima.sql')).toContain('CREATE TABLE cima');
    for (const ruim of ['node/../001_cima.sql', 'outra/001_cima.sql', '../001_cima.sql', 'node/sub/x.sql'])
      expect(lerArquivoDeMigracao(pasta, ruim), ruim).toBeNull();
  });

  it('--status, --aplicar (a de cima primeiro, node/ gravado) e a segunda vez sem pendência', async () => {
    const st: string[] = [];
    expect(await migracoes(['--status'], (l) => st.push(l), env(BANCO))).toBe(0);
    expect(st.slice(1)).toEqual(['  [ ] 001_cima.sql', '  [ ] node/001_do_d.sql']);
    const saida: string[] = [];
    expect(await migracoes(['--aplicar'], (l) => saida.push(l), env(BANCO))).toBe(0);
    const texto = saida.join('\n');
    expect(texto.indexOf('== 001_cima.sql: OK')).toBeGreaterThan(-1);
    expect(texto.indexOf('== node/001_do_d.sql: OK')).toBeGreaterThan(texto.indexOf('== 001_cima.sql: OK'));
    const feitas = linhas(
      await db().execute(
        sql.raw(`SELECT filename AS f FROM \`${BANCO}\`.schema_migrations ORDER BY filename`),
      ),
    ).map((l) => l.f);
    expect(feitas).toEqual(['001_cima.sql', 'node/001_do_d.sql']);
    const colunas = linhas(
      await db().execute(
        sql`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = ${BANCO} AND table_name = 'cima' ORDER BY ordinal_position`,
      ),
    ).map((l) => l.c);
    expect(colunas).toEqual(['id', 'do_d']);
    const de_novo: string[] = [];
    expect(await migracoes(['--aplicar'], (l) => de_novo.push(l), env(BANCO))).toBe(0);
    expect(de_novo).toContain('Nada pendente.');
    // a tela de Atualizações (só leitura) lê as duas
    const copia = bancoDaCopia(BANCO);
    try {
      const estado = await estadoDasMigracoes(copia.db, pasta);
      expect(estado.arquivos.map((a) => [a.arquivo, a.aplicada])).toEqual([
        ['001_cima.sql', true],
        ['node/001_do_d.sql', true],
      ]);
      expect(estado.pendentes).toBe(0);
    } finally {
      await copia.encerrar();
    }
  });

  it('--marcar-todas (instalação nova) marca só as de cima e deixa as do D para o --aplicar', async () => {
    await db().execute(sql.raw(`CREATE TABLE \`${NOVO}\`.cima (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB`));
    const saida: string[] = [];
    expect(await migracoes(['--marcar-todas'], (l) => saida.push(l), env(NOVO))).toBe(0);
    expect(saida).toContain('As 1 migrações do D (node/) ficaram pendentes: aplique com --aplicar.');
    const marcadas = () =>
      db()
        .execute(sql.raw(`SELECT filename AS f FROM \`${NOVO}\`.schema_migrations ORDER BY filename`))
        .then((r) => linhas(r).map((l) => l.f));
    expect(await marcadas()).toEqual(['001_cima.sql']);
    const ap: string[] = [];
    expect(await migracoes(['--aplicar'], (l) => ap.push(l), env(NOVO))).toBe(0);
    expect(ap.join('\n')).toContain('== node/001_do_d.sql: OK');
    expect(await marcadas()).toEqual(['001_cima.sql', 'node/001_do_d.sql']);
  });
});

// ---------------------------------------------------------------------------
// V1 e V2: o banco do app e o PHP no mesmo banco
// ---------------------------------------------------------------------------

describe('V1/V2: o banco do app tem as do D; o PHP, no mesmo banco, não as vê', () => {
  const doD = readdirSync(join(MIGRACOES_DO_REPOSITORIO, 'node'))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  it('as quatro do D do repositório estão aplicadas, e a tela de Atualizações não tem pendência', async () => {
    expect(doD).toEqual([
      '001_rh_cid_fora_do_historico_e_da_agenda.sql',
      '002_rh_agenda_ligada_as_ferias.sql',
      '003_meu_solicitacoes_indice_do_formulario.sql',
      '004_notificacoes_indice_da_deduplicacao.sql',
    ]);
    const estado = await estadoDasMigracoes(db(), MIGRACOES_DO_REPOSITORIO);
    expect(estado.pendentes).toBe(0);
    for (const f of doD) expect(estado.arquivos.map((a) => a.arquivo)).toContain(`node/${f}`);
  });

  it('php scripts/migrate.php --status: sem pendência e sem a subpasta node/', () => {
    const r = spawnSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/migrate.php'), '--status'], {
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: BANCO_TESTE },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[x\] 0\d\d_/);
    expect(r.stdout).not.toContain('[ ]');
    expect(r.stdout).not.toContain('node/');
  });
});

describe('V3/V4/V5: as migrações do D são idempotentes', () => {
  const COPIA = nomeDaCopia('migd_idem');

  beforeAll(() => {
    copiarBanco(COPIA);
  }, 120_000);

  afterAll(() => {
    apagarBanco(COPIA);
  });

  it('cada uma, aplicada duas vezes seguidas sobre o banco que já a tem, não falha', async () => {
    const banco = bancoDaCopia(COPIA);
    try {
      for (const f of readdirSync(join(MIGRACOES_DO_REPOSITORIO, 'node'))
        .filter((x) => x.endsWith('.sql'))
        .sort()) {
        const comandos = dividirSql(readFileSync(join(MIGRACOES_DO_REPOSITORIO, 'node', f), 'utf8'));
        expect(comandos.length, f).toBeGreaterThan(0);
        for (let vez = 0; vez < 2; vez++) for (const c of comandos) await banco.db.execute(sql.raw(c));
      }
      const indices = linhas(
        await banco.db.execute(sql`
          SELECT table_name AS t, index_name AS i, COUNT(*) AS n FROM information_schema.statistics
           WHERE table_schema = ${COPIA} AND index_name IN ('idx_rh_sched_vacation', 'idx_meu_sol_form', 'idx_notif_dedup')
             AND seq_in_index = 1 GROUP BY table_name, index_name ORDER BY index_name`),
      ).map((l) => `${String(l.t)}.${String(l.i)}:${Number(l.n)}`);
      expect(indices).toEqual([
        'meu_solicitacoes.idx_meu_sol_form:1',
        'notifications.idx_notif_dedup:1',
        'rh_schedules.idx_rh_sched_vacation:1',
      ]);
    } finally {
      await banco.encerrar();
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------
// V4: o bloco de férias pela coluna
// ---------------------------------------------------------------------------

describe('V4: férias ↔ agenda pela coluna vacation_id (DR109)', () => {
  const RHAPI = `${API}/rh`;
  let sessao: Sessao;
  let emp = 0;
  let depto = 0;

  const limpar = async () => {
    const ids = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
      Number(l.id),
    );
    if (ids.length) {
      const lista = sql.join(
        ids.map((e) => sql`${e}`),
        sql`, `,
      );
      await db().execute(sql`DELETE FROM rh_schedules WHERE employee_id IN (${lista})`);
      await db().execute(sql`DELETE FROM rh_vacations WHERE employee_id IN (${lista})`);
      await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  };

  beforeAll(async () => {
    await limpar();
    await limparFixtures(db(), P);
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
    depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, department_id, status)
      VALUES (${`${P}Pessoa Ferias`}, ${cpfFicticioRh(91)}, '1990-01-01', 'O', '2020-01-01', ${depto}, 'ativo')`);
    emp = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(91)}`))[0]!.id);
    const login = `${P}rh`;
    const usuario = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      nome: 'Pessoa do RH fictícia',
      email: `${login}@example.com`,
      admin: false,
    });
    await conceder(db(), 'user', usuario, 'rh', [
      'vacations.view',
      'vacations.create',
      'vacations.edit',
      'vacations.delete',
      'schedules.view',
      'schedules.edit',
    ]);
    await limparTentativas(amb.deps);
    sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  }, 120_000);

  afterAll(async () => {
    await limpar();
    await db().execute(
      sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
    );
    await limparFixtures(db(), P);
  });

  const pedir = (method: 'POST' | 'PUT' | 'DELETE', url: string, corpo?: unknown) =>
    amb.app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
  const campos = (inicio: string, fim: string) => ({
    employee_id: String(emp),
    start_date: inicio,
    end_date: fim,
    period_start: '2025-10-01',
    period_end: '2026-09-30',
    sold_days: '0',
    installment: '1',
    status: 'planejada',
    notes: '',
  });
  const blocos = async (id: number) =>
    await q(
      sql`SELECT id, title, event_date, vacation_id FROM rh_schedules WHERE vacation_id = ${id} OR title LIKE ${RH.likeDoBlocoDeFerias(id)} ORDER BY id`,
    );

  it('aprovar, editar e excluir: o bloco nasce, muda de data e some pela coluna', async () => {
    const r = await pedir('POST', '/ferias', campos('2026-10-05', '2026-10-24'));
    expect(r.statusCode, r.body).toBe(200);
    const id = Number((JSON.parse(r.body) as { id: number }).id);
    let b = await blocos(id);
    expect(b).toHaveLength(1);
    expect(Number(b[0]!.vacation_id)).toBe(id);
    expect(b[0]!.title).toBe(RH.tituloDoBlocoDeFerias(`${P}Pessoa Ferias`, id));

    // aprovar refaz o bloco, ligado
    expect(
      (await pedir('POST', `/ferias/${id}/decisao`, { decision: 'aprovar', response: '' })).statusCode,
    ).toBe(200);
    b = await blocos(id);
    expect(b.map((l) => Number(l.vacation_id))).toEqual([id]);

    // o título editado na agenda não solta o bloco (pelo título, ficaria órfão)
    const bloco = Number(b[0]!.id);
    const edicao = await pedir('PUT', `/agenda/${bloco}`, {
      employee_id: String(emp),
      title: `${P}Férias remarcadas pela agenda`,
      description: '',
      event_date: '2026-10-06',
      event_time: '',
      end_time: '',
      event_type: 'compromisso',
      color: '',
    });
    expect(edicao.statusCode, edicao.body).toBe(200);
    expect(
      Number((await q(sql`SELECT vacation_id FROM rh_schedules WHERE id = ${bloco}`))[0]!.vacation_id),
    ).toBe(id);

    // editar as férias move o bloco (apaga o ligado, mesmo com outro título, e cria na data nova)
    const ed = await pedir('PUT', `/ferias/${id}`, {
      ...campos('2026-11-02', '2026-11-21'),
      status: 'aprovada',
    });
    expect(ed.statusCode, ed.body).toBe(200);
    b = await blocos(id);
    expect(b.map((l) => [String(l.event_date).slice(0, 10), Number(l.vacation_id)])).toEqual([
      ['2026-11-02', id],
    ]);
    expect(await q(sql`SELECT id FROM rh_schedules WHERE id = ${bloco}`)).toEqual([]);

    // excluir as férias leva o bloco
    expect((await pedir('DELETE', `/ferias/${id}`)).statusCode).toBe(200);
    expect(await blocos(id)).toEqual([]);
  });

  it('um bloco antigo, só com o título "[vac:N]" (gravado pelo PHP e não ligado), continua reconhecido', async () => {
    // as férias e o bloco como o PHP gravava: título com o fim exato e sem a coluna
    await db().execute(sql`
      INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
      VALUES (${emp}, '2025-10-01', '2026-09-30', '2026-12-01', '2026-12-14', 14, 'planejada')`);
    const id = Number(
      (await q(sql`SELECT MAX(id) AS id FROM rh_vacations WHERE employee_id = ${emp}`))[0]!.id,
    );
    await db().execute(sql`
      INSERT INTO rh_schedules (employee_id, title, event_date, event_type, color)
      VALUES (${emp}, ${RH.tituloDoBlocoDeFerias(`${P}Pessoa Ferias`, id)}, '2026-12-01', 'compromisso', '#198754')`);
    // e o de outras férias cujo id termina igual (PDR105): fica
    const outro = id * 10 + 1;
    await db().execute(sql`
      INSERT INTO rh_schedules (employee_id, title, event_date, event_type, color)
      VALUES (${emp}, ${`Ferias: ${P}Outra [vac:${outro}]`}, '2026-12-01', 'compromisso', '#198754')`);
    expect((await blocos(id)).map((l) => l.vacation_id)).toEqual([null]);
    // aprovar com datas: o antigo sai e o novo entra ligado
    const ed = await pedir('PUT', `/ferias/${id}`, {
      ...campos('2026-12-07', '2026-12-20'),
      status: 'aprovada',
    });
    expect(ed.statusCode, ed.body).toBe(200);
    expect((await blocos(id)).map((l) => Number(l.vacation_id))).toEqual([id]);
    expect(
      await q(sql`SELECT id FROM rh_schedules WHERE title = ${`Ferias: ${P}Outra [vac:${outro}]`}`),
    ).toHaveLength(1);
    expect((await pedir('DELETE', `/ferias/${id}`)).statusCode).toBe(200);
    expect(await blocos(id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// V5: o índice da deduplicação
// ---------------------------------------------------------------------------

describe('V5: as duas conferências de "aviso já dado" usam o idx_notif_dedup', () => {
  const nome = nomeDaCopia('migd_notif');
  let separado: ReturnType<typeof bancoDaCopia> | null = null;

  beforeAll(async () => {
    const raiz = amb.deps.banco.pool;
    await raiz.query(`DROP DATABASE IF EXISTS \`${nome}\``);
    await raiz.query(`CREATE DATABASE \`${nome}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    for (const t of ['users', 'notifications'])
      await raiz.query(`CREATE TABLE \`${nome}\`.\`${t}\` LIKE \`${BANCO_TESTE}\`.\`${t}\``);
    separado = bancoDaCopia(nome);
    const d = separado.db;
    // 20 pessoas, 60 mil avisos (RH e Manutenção, títulos variados, um ano de datas)
    await d.execute(
      sql.raw(`INSERT INTO users (id, username, name, email, active)
               SELECT seq, CONCAT('migd_u', seq), CONCAT('Pessoa ', seq), CONCAT('migd_u', seq, '@example.com'), 1
                 FROM seq_1_to_20`),
    );
    await d.execute(
      sql.raw(`INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
               SELECT 1 + seq % 20, IF(seq % 2 = 0, 'rh', 'manutencao'), IF(seq % 3 = 0, 'warning', 'info'),
                      CONCAT('Aviso fictício ', seq % 500), 'Mensagem', CONCAT('/app/x/', seq % 50),
                      NOW() - INTERVAL (seq % 365) DAY
                 FROM seq_1_to_60000`),
    );
    await d.execute(sql.raw('ANALYZE TABLE notifications'));
  }, 120_000);

  afterAll(async () => {
    await separado?.encerrar();
    await amb.deps.banco.pool.query(`DROP DATABASE IF EXISTS \`${nome}\``);
  });

  /** O plano de uma consulta (EXPLAIN FORMAT=JSON): o índice e as partes dele usadas. */
  async function plano(consulta: ReturnType<typeof sql>) {
    const d = separado!.db;
    const [r] = (await d.execute(sql`EXPLAIN FORMAT=JSON ${consulta}`)) as unknown as [{ EXPLAIN: string }[]];
    const texto = r[0]!.EXPLAIN;
    const tabela = /"table":\s*\{[^]*?"key":\s*"([^"]+)"[^]*?"used_key_parts":\s*\[([^\]]*)\]/.exec(texto);
    return { indice: tabela?.[1] ?? null, partes: (tabela?.[2] ?? '').replace(/["\s]/g, '').split(',') };
  }

  it('o aviso de conselho do RH (user_id IN, module, title, link, created_at)', async () => {
    // a mesma consulta da rotinaParteB.ts (rodarConselhos)
    const p = await plano(sql`
      SELECT DISTINCT user_id FROM notifications
       WHERE module = 'rh' AND title = ${'Aviso fictício 42'} AND link IN (${'/app/x/1'}, ${'/app/x/2'})
         AND created_at >= ${'2026-01-01'}
         AND user_id IN (${1}, ${2}, ${3}, ${4}, ${5})`);
    expect(p.indice).toBe('idx_notif_dedup');
    expect(p.partes).toEqual(['user_id', 'module', 'title', 'created_at']);
  });

  it('a repetição dos avisos da Manutenção (user_id, module, type, link, title, faixa do dia)', async () => {
    // a consulta da própria rotina (consultaDoAvisoDeHoje)
    const p = await plano(
      consultaDoAvisoDeHoje(7, {
        tipo: 'warning',
        titulo: 'Aviso fictício 7',
        mensagem: 'Mensagem',
        link: '/app/x/7',
      }),
    );
    expect(p.indice).toBe('idx_notif_dedup');
    expect(p.partes).toEqual(['user_id', 'module', 'title', 'created_at']);
  });
});
