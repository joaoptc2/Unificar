/**
 * Diferenciais dos CÁLCULOS e da ROTINA da Administração contra o PHP de
 * verdade (docs/porte-administracao.md §7.1):
 *
 *  - o split das migrações (Migrations::split × dividirSql) em todo arquivo
 *    .sql do repositório, num corpus de bordas e num gerador aleatório;
 *  - os painéis dos módulos (a chave 'admin' de cada module.php ×
 *    PAINEIS_DOS_MODULOS — AD119: o TypeScript é a fonte, este teste confere
 *    enquanto o PHP existir);
 *  - a URI do 2FA (Totp::provisioningUri × uriOtpauth) e o código TOTP;
 *  - o relatório de contraste do layout do e-mail (Tokens::contrastReport);
 *  - a ROTINA das atualizações de banco: scripts/migrate.php × o comando
 *    migracoes, cada um numa cópia do MESMO banco, com as mesmas migrações
 *    pendentes — a saída, as linhas de schema_migrations, as colunas e o
 *    conteúdo de cada tabela depois (linha a linha, por CRC32);
 *  - a HIGIENE da restauração (deploy/vps/restaurar-higiene.sql ×
 *    BackupRestore::higieneProducao), cada uma numa cópia do mesmo banco,
 *    nos três modos da fila.
 */
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Administracao } from '@unificar/shared';
import { dividirSql } from '../../src/admin/migracoes';
import { relatorioDeContraste } from '../../src/admin/email/configuracao';
import { codigoTotp, gerarSegredoTotp } from '../../src/nucleo/totp';
import {
  apagarBanco,
  bancoDaCopia,
  BANCO_TESTE,
  copiarBanco,
  escolher,
  nomeDaCopia,
  sorteador,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const HARNESS = resolve(__dirname, 'php/administracao.php');
const API_DIR = resolve(__dirname, '../..');

function consultar<T = unknown>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
  banco = BANCO_TESTE,
): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: banco },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

function arquivosSql(): string[] {
  const r: string[] = ['sql/schema.sql'];
  for (const pasta of ['sql/migrations', 'sql/modules', 'sql/consultas', 'sql/legacy-migration']) {
    try {
      for (const f of readdirSync(join(RAIZ, pasta))) if (f.endsWith('.sql')) r.push(`${pasta}/${f}`);
    } catch {
      // pasta ausente neste checkout
    }
  }
  return r.sort();
}

describe('split das migrações (Migrations::split)', () => {
  it('cada .sql do repositório se divide igual', () => {
    const arquivos = arquivosSql();
    expect(arquivos.length).toBeGreaterThan(30);
    const [php] = consultar<Record<string, string[]>>([{ tipo: 'dividirArquivos', arquivos }]);
    for (const a of arquivos) {
      const texto = readFileSync(join(RAIZ, a), 'latin1');
      // O PHP trabalha em bytes: o TS recebe o mesmo texto como UTF-8.
      const ts = dividirSql(Buffer.from(texto, 'latin1').toString('utf8'));
      expect(ts, a).toEqual(php![a]);
    }
  });

  it('bordas: aspas, escapes, crases, comentários, CRLF, sem ponto e vírgula final, multibyte', () => {
    const corpus = [
      '',
      ';',
      ';;;',
      'SELECT 1',
      'SELECT 1;',
      'SELECT \'a;b\'; SELECT "c;d"; SELECT `e;f`;',
      "SELECT 'it\\'s; ok'; SELECT 2",
      'SELECT `a\\`; SELECT 3;',
      "SELECT '-- não é comentário'; -- é\nSELECT 4;",
      'SELECT 1; # comentário ; com ponto\nSELECT 5',
      'SELECT /* bloco ; */ 6; /* aberto ; SELECT 7',
      "INSERT INTO t VALUES ('São José; Ação');\r\nSELECT 8;\r\n",
      "SELECT 'aberta; sem fim",
      'SELECT 9 -- fim sem quebra',
      '  \n\t SELECT 10 ;  \n ; \n',
      "SELECT 'x''y;z'; SELECT 11;",
      'SELECT "a\\\\"; SELECT 12;',
      'DELIMITER $$\nCREATE PROCEDURE p() BEGIN SELECT 1; END$$\nDELIMITER ;',
      '-',
      '#',
      '/',
      "SELECT '\\",
      'SELECT 1;-',
      'SELECT 1;--x\n',
    ];
    const [php] = consultar<string[][]>([{ tipo: 'dividir', textos: corpus }]);
    corpus.forEach((t, i) => expect(dividirSql(t), JSON.stringify(t)).toEqual(php![i]));
  });

  it('gerador aleatório (400 scripts)', () => {
    const r = sorteador(20261222);
    const pedacos = [
      'SELECT 1', ';', ' ', '\n', '\r\n', "'", '"', '`', '\\', '--', '-- c\n', '#', '# c\n', '/*', '*/', 'x', 'ç',
      'ão', '-', '/', '*', "''", 'CREATE TABLE t (a INT)', "'a;b'", '`c;d`', '/* ; */',
    ]; // prettier-ignore
    const textos = Array.from({ length: 400 }, () =>
      Array.from({ length: 1 + Math.floor(r() * 30) }, () => escolher(r, pedacos)).join(''),
    );
    const [php] = consultar<string[][]>([{ tipo: 'dividir', textos }]);
    textos.forEach((t, i) => expect(dividirSql(t), JSON.stringify(t)).toEqual(php![i]));
  });
});

describe('painéis dos módulos (AD54–AD56, AD119)', () => {
  it('PAINEIS_DOS_MODULOS é o que os module.php declaram', () => {
    const [php] = consultar<Record<string, unknown>>([{ tipo: 'paineis' }]);
    const ts = Object.fromEntries(
      Object.entries(Administracao.PAINEIS_DOS_MODULOS).map(([slug, p]) => [
        slug,
        { ...p, abas: p.abas.map((a) => ({ ...a, perm: a.perm ?? null, escondida: Boolean(a.escondida) })) },
      ]),
    );
    expect(ts).toEqual(php);
  });
});

describe('2FA (AD15–AD19)', () => {
  it('a URI otpauth é a do Totp::provisioningUri', () => {
    const casos: [string, string, string][] = [
      ['JBSWY3DPEHPK3PXP', 'pessoa@example.com', 'Portal Corporativo'],
      ['JBSWY3DPEHPK3PXP', 'a+b@example.com', 'Hospital São José'],
      [gerarSegredoTotp(), "o'malley@example.com", "Hospital ~!*'() & Cia: 100%"],
      [gerarSegredoTotp(), '', ''],
      [gerarSegredoTotp(), 'conta com espaço@example.com', 'Ação/Saúde?#'],
    ];
    const [php] = consultar<string[]>([{ tipo: 'uriTotp', casos }]);
    casos.forEach((c, i) => expect(Administracao.uriOtpauth(...c)).toBe(php![i]));
  });

  it('o código de cada passo é o do Totp::code', () => {
    const r = sorteador(7);
    const casos: [string, number][] = Array.from({ length: 60 }, () => [
      gerarSegredoTotp(),
      Math.floor(r() * 80_000_000),
    ]);
    const [php] = consultar<string[]>([{ tipo: 'codigoTotp', casos }]);
    casos.forEach((c, i) => expect(codigoTotp(c[0], c[1])).toBe(php![i]));
  });
});

describe('contraste do layout do e-mail (AD84)', () => {
  it('relatorioDeContraste é o Tokens::contrastReport (aa e texto)', () => {
    const cores = [
      '#000',
      '#fff',
      '#777',
      '#767676',
      '#0d6efd',
      '#FFC107',
      '#198754',
      'red',
      '',
      'xyz',
      '#12',
      '#abcdef',
      '#ABCDEF80',
      '#595959',
    ];
    const casos: [string, string][] = [];
    for (const f of cores) for (const b of cores) casos.push([f, b]);
    const [php] = consultar<{ ok: boolean; texto: string }[]>([{ tipo: 'contraste', casos }]);
    casos.forEach((c, i) => expect(relatorioDeContraste(...c), JSON.stringify(c)).toEqual(php![i]));
  });
});

describe('rotina das atualizações de banco (AD94–AD101): migrate.php × migracoes, numa cópia cada', () => {
  const A = nomeDaCopia('migphp');
  const B = nomeDaCopia('mignode');
  // O que o PHP enxerga: só os .sql de cima de sql/migrations. As do D
  // (sql/migrations/node/, etapa 11, V1) são só do Node e ficam de fora da
  // comparação; o teste delas é o integracao/migracoes-do-d.test.ts.
  let pastaDoPhp = '';

  beforeAll(() => {
    copiarBanco(A);
    copiarBanco(B);
    pastaDoPhp = mkdtempSync(join(tmpdir(), 'mig-php-'));
    for (const f of readdirSync(join(RAIZ, 'sql/migrations')))
      if (f.endsWith('.sql')) copyFileSync(join(RAIZ, 'sql/migrations', f), join(pastaDoPhp, f));
  }, 120_000);

  afterAll(() => {
    apagarBanco(A);
    apagarBanco(B);
    if (pastaDoPhp) rmSync(pastaDoPhp, { recursive: true, force: true });
  });

  async function estado(nome: string) {
    const banco = bancoDaCopia(nome);
    try {
      const marcadas = (
        (await banco.db.execute(
          sql`SELECT filename, notes FROM schema_migrations ORDER BY filename`,
        )) as unknown as [{ filename: string; notes: string | null }[]]
      )[0];
      const tabelas = (
        (await banco.db.execute(
          sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${nome} AND table_type = 'BASE TABLE' ORDER BY table_name`,
        )) as unknown as [{ t: string }[]]
      )[0]
        .map((l) => l.t)
        .filter((t) => t !== 'audit_log' && t !== 'schema_migrations');
      const colunas = (
        (await banco.db.execute(sql`
          SELECT table_name AS t, column_name AS c, column_type AS tipo, is_nullable AS n, column_default AS d
            FROM information_schema.columns WHERE table_schema = ${nome} ORDER BY table_name, ordinal_position`)) as unknown as [
          unknown[],
        ]
      )[0];
      // Conteúdo de cada tabela, menos as colunas ON UPDATE CURRENT_TIMESTAMP
      // (o segundo em que cada lado rodou): contagem e XOR dos CRC32 das linhas.
      const porTabela = new Map<string, string[]>();
      for (const l of (
        (await banco.db.execute(sql`
          SELECT table_name AS t, column_name AS c FROM information_schema.columns
           WHERE table_schema = ${nome} AND extra NOT LIKE '%on update%' ORDER BY table_name, ordinal_position`)) as unknown as [
          { t: string; c: string }[],
        ]
      )[0]) {
        porTabela.set(l.t, [...(porTabela.get(l.t) ?? []), l.c]);
      }
      const somas: Record<string, string> = {};
      for (const t of tabelas) {
        const cols = (porTabela.get(t) ?? []).map((c) => `QUOTE(\`${c}\`)`).join(', ');
        const [l] = (
          (await banco.db.execute(
            sql.raw(
              `SELECT COUNT(*) AS n, BIT_XOR(CRC32(CONCAT_WS('|', ${cols}))) AS s FROM \`${nome}\`.\`${t}\``,
            ),
          )) as unknown as [{ n: number; s: string }[]]
        )[0];
        somas[t] = `${l?.n}:${l?.s}`;
      }
      return { marcadas, colunas, somas };
    } finally {
      await banco.encerrar();
    }
  }

  it('as últimas migrações desmarcadas: mesma saída, mesmas marcas, mesmas tabelas', async () => {
    // As seis últimas voltam a "pendentes" nas duas cópias (re-aplicadas sobre
    // o esquema que já as tem: o que o PHP pula, o Node pula; onde ele para, o Node para).
    for (const nome of [A, B]) {
      const banco = bancoDaCopia(nome);
      try {
        await banco.db.execute(
          sql`DELETE FROM schema_migrations WHERE filename IN (SELECT filename FROM (SELECT filename FROM schema_migrations WHERE filename NOT LIKE 'node/%' ORDER BY filename DESC LIMIT 6) x)`,
        );
      } finally {
        await banco.encerrar();
      }
    }
    const php = spawnSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/migrate.php')], {
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: A },
    });
    const node = spawnSync(process.execPath, ['--import', 'tsx', 'src/migracoes.ts', '--aplicar'], {
      cwd: API_DIR,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '',
        DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
        DB_NAME: B,
        MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
        MIGRACOES_DB_PASSWORD: process.env.DB_PASSWORD ?? '',
        MIGRACOES_DIR: pastaDoPhp,
      },
    });
    // A pasta lida (o cabeçalho) é a cópia só com as de cima (etapa 11): fica de fora.
    const semData = (s: string) =>
      s
        .replace(/ {2}\(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\)/g, '  (data)')
        .replace(/^Migrações em .*$/m, 'Migrações em (pasta)');
    expect(node.status, node.stdout + node.stderr).toBe(php.status);
    expect(semData(node.stdout)).toBe(semData(php.stdout));
    expect(php.stdout).toContain('== ');
    const [ea, eb] = [await estado(A), await estado(B)];
    expect(eb.marcadas).toEqual(ea.marcadas);
    expect(eb.colunas).toEqual(ea.colunas);
    expect(eb.somas).toEqual(ea.somas);
    // --status depois: as duas listam igual
    const st = (args: string[], banco: string, ehPhp: boolean) =>
      ehPhp
        ? spawnSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/migrate.php'), ...args], {
            encoding: 'utf8',
            env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: banco },
          }).stdout
        : spawnSync(process.execPath, ['--import', 'tsx', 'src/migracoes.ts', ...args], {
            cwd: API_DIR,
            encoding: 'utf8',
            env: {
              PATH: process.env.PATH ?? '',
              DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
              DB_NAME: banco,
              MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
              MIGRACOES_DIR: pastaDoPhp,
            },
          }).stdout;
    expect(semData(st(['--status'], B, false))).toBe(semData(st(['--status'], A, true)));
    // --mark-all × --marcar-todas
    expect(st(['--marcar-todas'], B, false)).toBe(st(['--mark-all'], A, true));
    expect((await estado(B)).marcadas).toEqual((await estado(A)).marcadas);
  }, 180_000);
});

describe('higiene da restauração (AD107): restaurar-higiene.sql × BackupRestore::higieneProducao', () => {
  const A = nomeDaCopia('higphp');
  const B = nomeDaCopia('hignode');
  const SQL = join(RAIZ, 'deploy/vps/restaurar-higiene.sql');

  afterAll(() => {
    apagarBanco(A);
    apagarBanco(B);
  });

  async function semear(nome: string, epoca: string | null) {
    const banco = bancoDaCopia(nome);
    try {
      await banco.db.execute(sql`DELETE FROM mail_queue`);
      await banco.db.execute(sql`
        INSERT INTO mail_queue (to_email, subject, body_html, status, attempts, reserved_by, reserved_at, created_at)
        VALUES ('a@example.com', 'x', '<p>x</p>', 'pending', 0, 'w1', '2026-01-01 10:05:00', '2026-01-01 10:00:00'),
               ('b@example.com', 'y', '<p>y</p>', 'pending', 2, NULL, NULL, '2026-01-01 10:00:00'),
               ('c@example.com', 'z', '<p>z</p>', 'sent', 1, NULL, NULL, '2026-01-01 10:00:00'),
               ('d@example.com', 'w', '<p>w</p>', 'failed', 3, NULL, NULL, '2026-01-01 10:00:00')`);
      await banco.db.execute(sql`DELETE FROM password_resets`);
      const [u] = (await banco.db.execute(sql`SELECT MIN(id) AS id FROM users`)) as unknown as [
        { id: number }[],
      ];
      await banco.db.execute(
        sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (${u[0]!.id}, ${'f'.repeat(64)}, NOW())`,
      );
      await banco.db.execute(sql`DELETE FROM login_attempts`);
      await banco.db.execute(
        sql`INSERT INTO login_attempts (identifier, attempted_at, success) VALUES ('ip:127.0.0.1', NOW(), 0), ('ip:127.0.0.1', NOW(), 0)`,
      );
      await banco.db.execute(sql`DELETE FROM settings WHERE setting_key = 'security.session_epoch'`);
      if (epoca !== null) {
        await banco.db.execute(
          sql`INSERT INTO settings (setting_key, setting_value) VALUES ('security.session_epoch', ${epoca})`,
        );
      }
    } finally {
      await banco.encerrar();
    }
  }

  async function depois(nome: string) {
    const banco = bancoDaCopia(nome);
    try {
      const fila = (
        (await banco.db.execute(
          sql`SELECT to_email, status, error_code, last_error, reserved_by, reserved_at, attempts FROM mail_queue ORDER BY to_email`,
        )) as unknown as [Record<string, unknown>[]]
      )[0];
      const [[n]] = (await banco.db.execute(
        sql`SELECT (SELECT COUNT(*) FROM password_resets) AS resets, (SELECT COUNT(*) FROM login_attempts) AS tentativas,
                   (SELECT setting_value FROM settings WHERE setting_key = 'security.session_epoch') AS epoca`,
      )) as unknown as [Record<string, unknown>[]];
      return { fila, n };
    } finally {
      await banco.encerrar();
    }
  }

  for (const [modo, epoca] of [
    ['cancelar', '4102444800'],
    ['apagar', null],
    ['manter', 'não-numérico'],
  ] as const) {
    it(`modo ${modo} (época ${epoca ?? 'ausente'})`, async () => {
      copiarBanco(A);
      copiarBanco(B);
      await semear(A, epoca);
      await semear(B, epoca);
      const [php] = consultar<{ resultado: Record<string, unknown>; quando: string }>(
        [{ tipo: 'higieneRestauracao', pacote: 'abc12345', modo }],
        A,
      );
      const cliente = `mariadb --socket=${process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock'} -u${process.env.DB_USER ?? 'root'} --batch --raw`;
      const contagens = execSync(`${cliente} ${B}`, {
        input: `SET @pacote = 'abc12345'; SET @quando = '${php!.quando}'; SET @modo_fila = '${modo}';\nSOURCE ${SQL};\n`,
        encoding: 'utf8',
      });
      const [cab, val] = contagens
        .trim()
        .split('\n')
        .slice(-2)
        .map((l) => l.split('\t'));
      const r = Object.fromEntries(cab!.map((k, i) => [k, val![i]]));
      const [da, db] = [await depois(A), await depois(B)];
      // A data do texto da fila é a do minuto de cada lado: o PHP a devolve, o SQL a recebeu.
      // A época nova sem uma válida antes é o relógio de cada lado (time() no
      // PHP, UNIX_TIMESTAMP() no SQL), que rodam um depois do outro: o segundo
      // pode virar entre os dois (a rodada da correção das correções viu
      // 1798068131 × 1798068132). Ela é comparada com folga, o resto inteiro.
      const semEpoca = (x: Awaited<ReturnType<typeof depois>>) => ({ ...x, n: { ...x.n, epoca: undefined } });
      expect(semEpoca(db)).toEqual(semEpoca(da));
      if (epoca === '4102444800') expect(db.n?.epoca).toBe(da.n?.epoca);
      else expect(Math.abs(Number(db.n?.epoca) - Number(da.n?.epoca))).toBeLessThanOrEqual(5);
      const res = php!.resultado as {
        mail_queue: { afetadas: number };
        password_resets: number;
        login_attempts: number;
        epoca_de_sessao: number;
      };
      expect(Number(r.password_resets)).toBe(res.password_resets);
      expect(Number(r.login_attempts)).toBe(res.login_attempts);
      const afetadas = modo === 'cancelar' ? r.fila_canceladas : modo === 'apagar' ? r.fila_apagadas : '0';
      expect(Number(afetadas)).toBe(res.mail_queue.afetadas);
      if (epoca === '4102444800') expect(da.n?.epoca).toBe('4102444801');
      else expect(Math.abs(Number(r.epoca_de_sessao) - res.epoca_de_sessao)).toBeLessThanOrEqual(5);
    }, 120_000);
  }
});
