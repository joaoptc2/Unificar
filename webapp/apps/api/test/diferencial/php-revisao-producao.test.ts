/**
 * Regressões dos achados de produção da revisão de 10/12/2026 (lente
 * "produção e regressão"), nos scripts e arquivos que a TI roda na produção:
 *
 *  - planejamento-recalcular.php: a prévia não grava nada (nem dentro de uma
 *    transação desfeita: roda com um usuário só de leitura e não trava
 *    linhas) e lista também os itens (metas, objetivos) cujo progresso muda;
 *    o --aplicar audita os planos E os itens (producao-regressao-02);
 *  - vacinacao-corrigir-validade-d2.sql: a UPDATE só grava dentro de uma
 *    transação (@@in_transaction), como os datas-corrigir-*.sql, e não muda o
 *    "Atualizado em" (producao-regressao-03);
 *  - vacinacao-producao.sql: rodado como o cabeçalho manda ANTES da migração
 *    022, termina sem erro (o bloco 9 só avisa) (producao-regressao-04);
 *  - .htaccess: as pastas que não vão para a hospedagem (tests, webapp,
 *    deploy) dão 403 como core, docs e scripts (producao-regressao-06).
 *
 * Dados fictícios, com prefixo próprio, apagados no fim.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { limparFixtures } from '../apoio/fixtures';
import { RAIZ } from '../apoio/servidorPhp';

const P = 'drprod_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
let amb: AmbienteTeste;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

const conexao = [
  ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
  '-u',
  process.env.DB_USER ?? 'root',
  ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
];
/** O texto na entrada do cliente mariadb, num banco; com `forcar`, segue depois de erro. */
function mariadb(banco: string, entrada: string, forcar = false) {
  const r = spawnSync(
    'mariadb',
    ['--default-character-set=utf8mb4', ...(forcar ? ['--force'] : []), ...conexao, banco],
    {
      input: entrada,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return { rc: r.status, saida: r.stdout, erros: r.stderr };
}
const arquivoSql = (nome: string) => readFileSync(join(RAIZ, 'sql/consultas', nome), 'utf8');

/** Roda um script PHP da linha de comando no banco de teste (como a TI rodaria em produção). */
function phpCli(args: string[], env: Record<string, string> = {}): { rc: number; saida: string } {
  const r = spawnSync(process.env.PHP_BIN ?? 'php', args, {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_DB_NAME: BANCO, ...env },
  });
  return { rc: r.status ?? -1, saida: `${r.stdout}${r.stderr}` };
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparPlanos();
});

afterAll(async () => {
  if (amb) {
    await limparPlanos();
    await consulta(sql`DELETE FROM rh_employee_vaccines WHERE batch = ${`${P}lote`}`);
    await consulta(sql`DELETE FROM rh_employees WHERE full_name = ${`${P}Funcionário Fictício`}`);
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

async function limparPlanos(): Promise<void> {
  const planos = (await consulta(sql`SELECT id FROM plan_plans WHERE title LIKE ${`${P}%`}`)) as {
    id: number;
  }[];
  for (const { id } of planos) {
    await consulta(
      sql`DELETE FROM audit_log WHERE action = 'plan_progress_recalculated' AND entity_id = ${String(id)}`,
    );
    await consulta(sql`DELETE FROM plan_plan_items WHERE plan_id = ${id}`);
    await consulta(sql`DELETE FROM plan_plans WHERE id = ${id}`);
  }
}

describe('planejamento-recalcular.php (producao-regressao-02)', () => {
  let plano = 0;
  let meta = 0;
  const progressoDaMeta = async () =>
    Number(
      (
        (await consulta(sql`SELECT progress FROM plan_plan_items WHERE id = ${meta}`)) as [
          { progress: number },
        ]
      )[0].progress,
    );

  beforeAll(async () => {
    // Plano já com o progresso certo (75), mas a meta gravada com 10: as duas
    // tarefas filhas dão 75. Só a meta muda — o plano não.
    await consulta(
      sql`INSERT INTO plan_plans (title, kind, status, progress) VALUES (${`${P}plano`}, 'work_plan', 'active', 75)`,
    );
    [{ id: plano }] = (await consulta(sql`SELECT id FROM plan_plans WHERE title = ${`${P}plano`}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO plan_plan_items (plan_id, parent_id, kind, title, status, priority, progress, sort_order)
      VALUES (${plano}, NULL, 'goal', ${`${P}meta`}, 'in_progress', 'medium', 10, 1)`);
    [{ id: meta }] = (await consulta(sql`SELECT id FROM plan_plan_items WHERE title = ${`${P}meta`}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO plan_plan_items (plan_id, parent_id, kind, title, status, priority, progress, sort_order)
      VALUES (${plano}, ${meta}, 'action', ${`${P}t1`}, 'in_progress', 'medium', 100, 2),
             (${plano}, ${meta}, 'action', ${`${P}t2`}, 'in_progress', 'medium', 50, 3)`);
  });

  it('a prévia não grava nada e lista a meta cujo progresso muda (antes: só os planos, e gravava numa transação desfeita)', async () => {
    const r = phpCli(['scripts/planejamento-recalcular.php']);
    expect(r.rc).toBe(0);
    expect(r.saida).toContain('somente leitura');
    expect(r.saida).toContain(`item ${meta} (meta) do plano ${plano}: 10% → 75%`);
    expect(await progressoDaMeta()).toBe(10);
  });

  it('a prévia roda com um usuário que só tem SELECT (antes: "UPDATE command denied")', () => {
    const usuario = `${P}leitura`;
    const senha = 'Leitura@Teste1';
    mariadb(
      BANCO,
      `DROP USER IF EXISTS '${usuario}'@'localhost'; CREATE USER '${usuario}'@'localhost' IDENTIFIED BY '${senha}';
      GRANT SELECT ON \`${BANCO}\`.* TO '${usuario}'@'localhost';`,
    );
    try {
      const pasta = mkdtempSync(join(tmpdir(), P));
      const cfg = join(pasta, 'config.php');
      writeFileSync(
        cfg,
        `<?php $c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
        $c['db']['name'] = ${JSON.stringify(BANCO)}; $c['db']['host'] = 'localhost';
        $c['db']['user'] = ${JSON.stringify(usuario)}; $c['db']['pass'] = ${JSON.stringify(senha)}; return $c;`,
      );
      try {
        const r = phpCli(['scripts/planejamento-recalcular.php'], { UNIFICAR_CONFIG: cfg });
        expect([r.rc, r.saida.includes('denied')]).toEqual([0, false]);
        expect(r.saida).toContain(`item ${meta} (meta)`);
      } finally {
        rmSync(pasta, { recursive: true, force: true });
      }
    } finally {
      mariadb(BANCO, `DROP USER IF EXISTS '${usuario}'@'localhost';`);
    }
  });

  it('--aplicar grava a meta e audita o plano com os itens que mudaram, mesmo sem o plano mudar', async () => {
    const r = phpCli(['scripts/planejamento-recalcular.php', '--aplicar']);
    expect(r.rc).toBe(0);
    expect(r.saida).toContain('GRAVADO');
    expect(await progressoDaMeta()).toBe(75);
    const [aud] =
      (await consulta(sql`SELECT details FROM audit_log WHERE action = 'plan_progress_recalculated'
      AND entity = 'plan_plans' AND entity_id = ${String(plano)}`)) as [{ details: string }];
    const det = JSON.parse(String(aud?.details ?? '{}')) as {
      antes: number;
      depois: number;
      itens: unknown[];
    };
    expect([det.antes, det.depois]).toEqual([75, 75]);
    expect(det.itens).toEqual([{ id: meta, antes: 10, depois: 75 }]);
  });
});

describe('vacinacao-corrigir-validade-d2.sql (producao-regressao-03)', () => {
  const NOME = 'vacinacao-corrigir-validade-d2.sql';
  const ATUALIZADO = '2025-04-02 08:00:00';
  let reg = 0;
  const estado = async () =>
    (
      (await consulta(sql`SELECT DATE_FORMAT(valid_until, '%Y-%m-%d') AS v, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS u
      FROM rh_employee_vaccines WHERE id = ${reg}`)) as [{ v: string; u: string }]
    )[0];

  beforeAll(async () => {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date)
      VALUES (${`${P}Funcionário Fictício`}, '00000003107', '1990-01-01', 'F', '2020-01-02')`);
    const [{ id: emp }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = '00000003107'`)) as [
      { id: number },
    ];
    const [{ id: flu }] = (await consulta(sql`SELECT id FROM rh_vaccines WHERE \`key\` = 'influenza'`)) as [
      { id: number },
    ];
    // Influenza (reforço de 12 meses) aplicada em 29/02/2024: o código antigo gravava 01/03/2025.
    await consulta(sql`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, batch, verified, created_at, updated_at)
      VALUES (${emp}, ${flu}, 'dose', 1, '2024-02-29', '2025-03-01', ${`${P}lote`}, 1, ${ATUALIZADO}, ${ATUALIZADO})`);
    [{ id: reg }] = (await consulta(
      sql`SELECT id FROM rh_employee_vaccines WHERE batch = ${`${P}lote`}`,
    )) as [{ id: number }];
  });

  it('colada só a UPDATE (sem o START TRANSACTION), a trava não deixa gravar: 0 registros e a validade continua a mesma', async () => {
    const t = arquivoSql(NOME);
    const update = /UPDATE rh_employee_vaccines[\s\S]*?;\n/.exec(t)?.[0] ?? '';
    expect(update).toContain('@@in_transaction = 1');
    const r = mariadb(BANCO, `${update}SELECT ROW_COUNT() AS registros_corrigidos;\nROLLBACK;\n`);
    expect([r.rc, r.erros]).toEqual([0, '']);
    expect(r.saida).toContain('registros_corrigidos\n0\n');
    expect(await estado()).toEqual({ v: '2025-03-01', u: ATUALIZADO });
  });

  it('rodado com "mariadb banco < arquivo", lista e não grava; colado inteiro com COMMIT, corrige sem mudar o "Atualizado em"', async () => {
    let r = mariadb(BANCO, arquivoSql(NOME));
    expect([r.rc, r.erros]).toEqual([0, '']);
    expect(r.saida).toMatch(new RegExp(`\\n${reg}\\t`));
    expect(await estado()).toEqual({ v: '2025-03-01', u: ATUALIZADO });
    r = mariadb(BANCO, `${arquivoSql(NOME)}\nCOMMIT;\n`);
    expect([r.rc, r.erros]).toEqual([0, '']);
    expect(r.saida).toMatch(/registros_corrigidos\ttransacao_aberta\n\d+\t1\n/);
    expect(await estado()).toEqual({ v: '2025-02-28', u: ATUALIZADO });
  });

  it('o cabeçalho avisa "um arquivo de correção por vez"', () => {
    expect(arquivoSql(NOME)).toContain('UM ARQUIVO DE CORREÇÃO POR VEZ');
  });
});

describe('vacinacao-producao.sql antes da migração 022 (producao-regressao-04)', () => {
  it('rodado como o cabeçalho manda num banco sem a 022, termina sem erro e o bloco 9 só avisa', () => {
    const pre = `${BANCO}_pre022`.slice(0, 64);
    const prep = mariadb(
      BANCO,
      `DROP DATABASE IF EXISTS \`${pre}\`; CREATE DATABASE \`${pre}\`;
      CREATE TABLE \`${pre}\`.rh_vaccines LIKE \`${BANCO}\`.rh_vaccines;
      CREATE TABLE \`${pre}\`.rh_employee_vaccines LIKE \`${BANCO}\`.rh_employee_vaccines;
      CREATE TABLE \`${pre}\`.rh_employees LIKE \`${BANCO}\`.rh_employees;
      ALTER TABLE \`${pre}\`.rh_vaccines DROP COLUMN dose_schedule_days, DROP COLUMN dose_min_gap_days,
        DROP COLUMN dose_min_from_first_days, DROP COLUMN serology_required;
      ALTER TABLE \`${pre}\`.rh_employee_vaccines MODIFY COLUMN kind ENUM('dose','dispensa','sorologia') NOT NULL DEFAULT 'dose';`,
    );
    expect([prep.rc, prep.erros]).toEqual([0, '']);
    try {
      const r = mariadb(pre, arquivoSql('vacinacao-producao.sql'));
      expect([r.rc, r.erros]).toEqual([0, '']);
      expect(r.saida).toContain('rode o bloco 9 depois da migração 022');
      // Depois da 022 (o banco de teste), o bloco 9 lista o catálogo novo.
      const depois = mariadb(BANCO, arquivoSql('vacinacao-producao.sql'));
      expect([depois.rc, depois.erros]).toEqual([0, '']);
      expect(depois.saida).toContain('dose_schedule_days');
      expect(depois.saida).not.toContain('rode o bloco 9 depois da migração 022');
    } finally {
      mariadb(BANCO, `DROP DATABASE IF EXISTS \`${pre}\`;`);
    }
  });
});

describe('.htaccess da hospedagem (producao-regressao-06)', () => {
  it('tests/, webapp/ e deploy/ dão 403 como core/, docs/ e scripts/; assets/ e modules/ (estáticos) continuam servidos', () => {
    const regras = readFileSync(join(RAIZ, '.htaccess'), 'utf8')
      .split('\n')
      .map((l) => /^\s*RewriteRule\s+(\S+)\s+-\s+\[F/.exec(l)?.[1])
      .filter((r): r is string => r !== undefined)
      .map((r) => new RegExp(r));
    const negado = (caminho: string) => regras.some((re) => re.test(caminho));
    for (const c of [
      'tests/caracterizacao/golden/vacina.json',
      'tests/caracterizacao/README.md',
      'webapp/README.md',
      'webapp/pnpm-lock.yaml',
      'webapp/apps/api/src/config.ts',
      'deploy/vps/webapp/webapp.env.modelo',
      'deploy/vps/provisionar.sh',
      'deploy',
      'core/bootstrap.php',
      'docs/notas-da-versao.md',
      'scripts/migrate.php',
    ]) {
      expect([c, negado(c)]).toEqual([c, true]);
    }
    for (const c of [
      'assets/core/app.css',
      'modules/rh/assets/rh.js',
      'index.php',
      'testes.php',
      'webapps/x.css',
    ]) {
      expect([c, negado(c)]).toEqual([c, false]);
    }
  });
});

describe('verificar.php da caracterização com golden de outra versão do PHP (producao-regressao-05)', () => {
  // Banco de trabalho próprio do gerar.php (recriado por ele a cada rodada).
  const bancoCarac = `${BANCO}_carac`.slice(0, 64);
  let pasta: string;
  const golden = () => readFileSync(join(RAIZ, 'tests/caracterizacao/golden/planejamento.json'), 'utf8');
  const verificar = (dir: string) =>
    phpCli([
      'tests/caracterizacao/verificar.php',
      '--alvo=planejamento',
      `--banco=${bancoCarac}`,
      `--golden=${dir}`,
      '--max-linhas=50',
    ]);

  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'carac-golden-'));
  });
  afterAll(() => {
    rmSync(pasta, { recursive: true, force: true });
    mariadb('mysql', `DROP DATABASE IF EXISTS \`${bancoCarac}\``);
  });

  it('só o cabeçalho "php" difere: diz que nenhum caso mudou e não manda "desfazer a mudança", mas sai com código 1', () => {
    const texto = golden();
    expect(texto).toMatch(/\n {2}"php": "\d+\.\d+",\n/);
    writeFileSync(
      join(pasta, 'planejamento.json'),
      texto.replace(/\n {2}"php": "\d+\.\d+",\n/, '\n  "php": "7.4",\n'),
    );
    const r = verificar(pasta);
    expect(r.saida).toContain('~ cabeçalho php: golden="7.4"');
    expect(r.saida).not.toContain('~ mudou:');
    expect(r.saida).toContain('DIVERGIU SÓ NA VERSÃO DO PHP: nenhum caso mudou');
    expect(r.saida).not.toContain('é regressão: desfaça');
    expect(r.rc).toBe(1);
  });

  it('cabeçalho "php" E um caso diferentes: continua sendo divergência de caso ("é regressão"), código 1', () => {
    const doc = JSON.parse(golden()) as { php: string; casos: Array<{ id: string; saida: unknown }> };
    doc.php = '7.4';
    const caso = doc.casos[0];
    if (caso === undefined) throw new Error('golden de planejamento sem casos');
    caso.saida = { adulterado: true };
    writeFileSync(join(pasta, 'planejamento.json'), `${JSON.stringify(doc, null, 2)}\n`);
    const r = verificar(pasta);
    expect(r.saida).toContain(`~ mudou: ${caso.id}`);
    expect(r.saida).not.toContain('DIVERGIU SÓ NA VERSÃO DO PHP');
    expect(r.saida).toContain('é regressão: desfaça');
    expect(r.rc).toBe(1);
  });
});
