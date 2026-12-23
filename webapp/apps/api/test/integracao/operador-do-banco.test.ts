/**
 * As duas contas do MariaDB dos comandos do operador (porte-administracao.md
 * §3.7, decisão DA2; deploy/vps/lib/webapp.sh, webapp_contas_do_operador),
 * fora do alcance do Node:
 *
 *  - a do unificar-contas (deploy/vps/mariadb/contas-privilegios.txt): com
 *    SÓ esses GRANT, cada subcomando do dist/contas.js funciona (listar,
 *    senha, 2FA, promover, rebaixar, ativar, desativar, dados), e o que fica
 *    de fora é recusado pelo banco — ler o hash da senha ou o segredo do 2FA,
 *    criar ou apagar conta, ler a auditoria, mexer em settings, DDL;
 *  - a do unificar-migrar (o GRANT de DDL do webapp_contas_do_operador, lido
 *    do próprio lib/webapp.sh): o dist/migracoes.js cria tabela, índice e
 *    chave estrangeira e altera coluna num banco próprio do teste, e uma
 *    migração com DROP TABLE falha (a conta não tem DROP).
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, schema, type Banco } from '@unificar/db';
import { executarSubcomando, type Entrada } from '../../src/contas';
import { principal as migracoes } from '../../src/migracoes';
import { conferirSenha } from '../../src/nucleo/senhas';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { nomeDaCopia } from '../apoio/nucleo';
import { lerListaDePrivilegios, privilegiosEmSql, privilegiosPorOperacao } from '../apoio/privilegios';

const LISTA = new URL('../../../../../deploy/vps/mariadb/contas-privilegios.txt', import.meta.url);
const LIB = new URL('../../../../../deploy/vps/lib/webapp.sh', import.meta.url);
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const SOQUETE = process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock';
const P = 'topbd_';

const colunasDoSchema = new Map(
  Object.values(schema as Record<string, unknown>)
    .filter(
      (v): v is MySqlTable =>
        typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
    )
    .map((t) => {
      const c = getTableConfig(t);
      return [c.name, new Set(c.columns.map((col) => col.name))] as const;
    }),
);

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

describe('a lista da conta do unificar-contas', () => {
  const lista = lerListaDePrivilegios(LISTA);
  const porTabela = new Map(lista.map((l) => [l.tabela, privilegiosPorOperacao(l.privilegios)]));

  it('só SELECT/INSERT/UPDATE/DELETE, por coluna, e toda coluna existe no schema Drizzle', () => {
    expect(new Set(lista.map((l) => l.tabela)).size).toBe(lista.length);
    for (const l of lista) {
      expect(() => privilegiosEmSql(l.privilegios), l.tabela).not.toThrow();
      for (const [op, cols] of Object.entries(privilegiosPorOperacao(l.privilegios))) {
        expect(cols, `${l.tabela} ${op}: por coluna`).not.toBe('tabela');
        for (const c of cols as string[])
          expect(colunasDoSchema.get(l.tabela)?.has(c), `${l.tabela} ${op}(${c})`).toBe(true);
      }
    }
  });

  it('nunca lê hash de senha nem segredo do 2FA, não cria nem apaga conta, só acrescenta auditoria', () => {
    const users = porTabela.get('users')!;
    for (const c of ['password_hash', 'two_factor_secret']) expect(users.SELECT).not.toContain(c);
    expect(users.INSERT).toBeUndefined();
    expect(users.DELETE).toBeUndefined();
    expect(users.UPDATE).toContain('is_admin');
    expect(porTabela.get('audit_log')).toEqual({
      INSERT: ['user_id', 'module', 'action', 'entity', 'entity_id', 'details', 'ip_address'],
    });
    // seg1-01 (revisão da etapa 3): a troca da senha, do e-mail ou da
    // ativação derruba os links de redefinição pendentes — só used_at, e o
    // token_hash nunca é lido.
    expect(porTabela.get('password_resets')).toEqual({ SELECT: ['user_id', 'used_at'], UPDATE: ['used_at'] });
    for (const [t, ops] of porTabela)
      if (t !== 'users' && t !== 'audit_log' && t !== 'password_resets')
        expect(Object.keys(ops), t).toEqual(['SELECT']);
  });
});

describe.skipIf(Boolean(process.env.DB_HOST))('as contas do operador com SÓ os seus GRANT', () => {
  const sufixo = randomBytes(3).toString('hex');
  const contasUsuario = `tc_${sufixo}`;
  const contasSenha = randomBytes(16).toString('hex');
  const migUsuario = `tm_${sufixo}`;
  const migSenha = randomBytes(16).toString('hex');
  const BANCO_DDL = nomeDaCopia(`ddl_${sufixo}`);
  let raiz: AmbienteTeste;
  let contas: Banco;
  let conexao: mysql.Connection;
  let pasta = '';
  const saidas: string[] = [];

  const rodar = (args: string[], respostas: string[] = []) => {
    const entrada: Entrada = { linha: async () => respostas.shift() ?? '', fechar: () => undefined };
    return executarSubcomando(
      {
        db: contas.db,
        redis: raiz.deps.redis,
        appName: 'Portal Corporativo',
        entrada,
        saida: (l) => saidas.push(l),
      },
      args,
    );
  };

  beforeAll(async () => {
    raiz = await montarAmbiente();
    const db = raiz.deps.banco.db;
    await limparFixtures(db, P);
    await db.execute(sql.raw(`CREATE USER '${contasUsuario}'@'localhost' IDENTIFIED BY '${contasSenha}'`));
    for (const l of lerListaDePrivilegios(LISTA))
      await db.execute(
        sql.raw(
          `GRANT ${privilegiosEmSql(l.privilegios)} ON \`${BANCO}\`.\`${l.tabela}\` TO '${contasUsuario}'@'localhost'`,
        ),
      );
    contas = criarBanco({
      socketPath: SOQUETE,
      user: contasUsuario,
      password: contasSenha,
      database: BANCO,
      connectionLimit: 2,
    });
    conexao = await mysql.createConnection({
      socketPath: SOQUETE,
      user: contasUsuario,
      password: contasSenha,
      database: BANCO,
    });

    // A conta de DDL: o GRANT do lib/webapp.sh, num banco só do teste.
    const grant =
      /^GRANT (SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES) ON \\`\$banco\\`\.\* TO '\$u_mig'@'localhost';$/m.exec(
        readFileSync(LIB, 'utf8'),
      );
    expect(grant, 'o GRANT da conta de DDL no lib/webapp.sh').not.toBeNull();
    await db.execute(sql.raw(`DROP DATABASE IF EXISTS \`${BANCO_DDL}\``));
    await db.execute(
      sql.raw(`CREATE DATABASE \`${BANCO_DDL}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`),
    );
    // o comando audita a aplicação (migrations.apply), como o PHP
    await db.execute(sql.raw(`CREATE TABLE \`${BANCO_DDL}\`.audit_log LIKE \`${BANCO}\`.audit_log`));
    await db.execute(sql.raw(`CREATE USER '${migUsuario}'@'localhost' IDENTIFIED BY '${migSenha}'`));
    await db.execute(sql.raw(`GRANT ${grant![1]} ON \`${BANCO_DDL}\`.* TO '${migUsuario}'@'localhost'`));
    pasta = mkdtempSync(join(tmpdir(), 'adm3-ddl-'));
  });

  afterAll(async () => {
    await conexao?.end();
    await contas?.encerrar();
    if (pasta) rmSync(pasta, { recursive: true, force: true });
    if (raiz) {
      const db = raiz.deps.banco.db;
      await db.execute(
        sql`DELETE FROM audit_log WHERE entity = 'users' AND details LIKE '%linha_de_comando%' AND entity_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
      );
      await limparFixtures(db, P);
      await db.execute(sql.raw(`DROP USER IF EXISTS '${contasUsuario}'@'localhost'`));
      await db.execute(sql.raw(`DROP USER IF EXISTS '${migUsuario}'@'localhost'`));
      await db.execute(sql.raw(`DROP DATABASE IF EXISTS \`${BANCO_DDL}\``));
      await raiz.encerrar();
    }
  });

  it('unificar-contas: cada subcomando funciona com a conta própria, e a saída não traz nome nem e-mail', async () => {
    const db = raiz.deps.banco.db;
    const id = await criarUsuario(db, {
      username: `${P}alvo`,
      senha: 'Senha@Ficticia1',
      email: `${P}alvo@example.com`,
      nome: 'Pessoa Fictícia Operador',
    });
    // Um segundo administrador ativo garante que rebaixar/desativar não é o "último".
    await criarUsuario(db, {
      username: `${P}reserva`,
      senha: 'Senha@Ficticia1',
      admin: true,
      email: `${P}reserva@example.com`,
    });
    expect(await rodar(['listar-admins'])).toBe(0);
    expect(await rodar(['promover', `${P}alvo`])).toBe(0);
    expect(await rodar(['senha', `${P}alvo`], ['Nova@Operador12', 'Nova@Operador12'])).toBe(0);
    let segredo = '';
    expect(
      await executarSubcomando(
        {
          db: contas.db,
          redis: raiz.deps.redis,
          appName: 'Portal Corporativo',
          entrada: {
            linha: async () => codigoTotp(segredo, passoAtual(Date.now())),
            fechar: () => undefined,
          },
          // a chave e a URI (com o e-mail da conta) são para o aplicativo do operador, na tela dele
          saida: (l) => {
            if (l.startsWith('chave: ')) segredo = l.slice(7);
          },
        },
        ['2fa-ligar', `${P}alvo`],
      ),
    ).toBe(0);
    expect(await rodar(['2fa-desligar', `${P}alvo`])).toBe(0);
    expect(await rodar(['desativar', `${P}alvo`])).toBe(0);
    expect(await rodar(['ativar', `${P}alvo`])).toBe(0);
    expect(
      await rodar(['dados', `${P}alvo`, '--nome=Outra Pessoa Fictícia', '--telefone=(00) 0000-0000']),
    ).toBe(0);
    expect(await rodar(['dados', `${P}alvo`, `--email=${P}reserva@example.com`])).toBe(3);
    expect(await rodar(['rebaixar', `${P}alvo`])).toBe(0);

    const [u] = linhas<{
      password_hash: string;
      is_admin: number;
      active: number;
      phone: string;
      two_factor_enabled: number;
    }>(
      await db.execute(
        sql`SELECT password_hash, is_admin, active, phone, two_factor_enabled FROM users WHERE id = ${id}`,
      ),
    );
    expect(await conferirSenha('Nova@Operador12', u!.password_hash)).toBe(true);
    expect(u).toMatchObject({ is_admin: 0, active: 1, phone: '(00) 0000-0000', two_factor_enabled: 0 });
    const acoes = linhas<{ action: string; user_id: number | null; ip_address: string }>(
      await db.execute(
        sql`SELECT action, user_id, ip_address FROM audit_log WHERE entity = 'users' AND entity_id = ${String(id)} ORDER BY id`,
      ),
    );
    expect(acoes.length).toBeGreaterThanOrEqual(8);
    expect(acoes.every((a) => a.user_id === null && a.ip_address === '')).toBe(true);
    const tudo = saidas.join('\n');
    for (const sensivel of ['@example.com', 'Fictícia', 'Nova@Operador12', 'Senha@Ficticia1', segredo])
      expect(tudo).not.toContain(sensivel);
  });

  it('unificar-contas: o que fica fora da lista, o banco recusa', async () => {
    for (const [comando, codigo] of [
      ['SELECT password_hash FROM users LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT two_factor_secret FROM users LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT phone FROM users LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      [
        "INSERT INTO users (name, username, email) VALUES ('x', 'x', 'x@example.com')",
        'ER_TABLEACCESS_DENIED_ERROR',
      ],
      ['DELETE FROM users WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['UPDATE users SET moodle_user_id = 1 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT details FROM audit_log LIMIT 1', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['DELETE FROM audit_log WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
      [
        "UPDATE settings SET setting_value = 'x' WHERE setting_key = 'cron.executor'",
        'ER_TABLEACCESS_DENIED_ERROR',
      ],
      ['SELECT 1 FROM user_group_members LIMIT 1', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['SELECT 1 FROM permission_grants LIMIT 1', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['DROP TABLE login_attempts', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['ALTER TABLE users ADD COLUMN x INT', 'ER_TABLEACCESS_DENIED_ERROR'],
    ] as const) {
      await expect(conexao.query(comando), comando).rejects.toMatchObject({ code: codigo });
    }
  });

  it('unificar-migrar: a conta de DDL cria, indexa, referencia e altera; DROP TABLE falha e a tabela fica', async () => {
    const env = {
      DB_SOCKET: SOQUETE,
      DB_NAME: BANCO_DDL,
      MIGRACOES_DIR: pasta,
      MIGRACOES_DB_USER: migUsuario,
      MIGRACOES_DB_PASSWORD: migSenha,
    };
    writeFileSync(
      join(pasta, '001_tabelas.sql'),
      'CREATE TABLE pai (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB;\n' +
        "CREATE TABLE filho (id INT NOT NULL PRIMARY KEY, pai_id INT NOT NULL, nota VARCHAR(20) NOT NULL DEFAULT 'x',\n" +
        '  CONSTRAINT fk_filho_pai FOREIGN KEY (pai_id) REFERENCES pai (id) ON DELETE CASCADE) ENGINE=InnoDB;\n' +
        'CREATE INDEX ix_filho_nota ON filho (nota);\n',
    );
    writeFileSync(
      join(pasta, '002_altera.sql'),
      'ALTER TABLE filho ADD COLUMN extra INT NULL;\nALTER TABLE filho DROP INDEX ix_filho_nota;\n',
    );
    const saida: string[] = [];
    expect(await migracoes(['--aplicar'], (l) => saida.push(l), env)).toBe(0);
    expect(saida.join('\n')).toContain('== 002_altera.sql: OK');
    writeFileSync(join(pasta, '003_apaga.sql'), 'DROP TABLE filho;\n');
    const saida2: string[] = [];
    expect(await migracoes(['--aplicar'], (l) => saida2.push(l), env)).toBe(1);
    expect(saida2.join('\n')).toMatch(/003_apaga\.sql: FALHOU[\s\S]*DROP command denied/);
    const db = raiz.deps.banco.db;
    const tabelas = linhas<{ t: string }>(
      await db.execute(
        sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO_DDL} ORDER BY t`,
      ),
    ).map((l) => l.t);
    expect(tabelas).toEqual(['audit_log', 'filho', 'pai', 'schema_migrations']);
    const auditadas = linhas<{ d: string }>(
      await db.execute(
        sql.raw(
          `SELECT details AS d FROM \`${BANCO_DDL}\`.audit_log WHERE action = 'migrations.apply' ORDER BY id`,
        ),
      ),
    ).map((l) => JSON.parse(l.d) as { failed: number });
    expect(auditadas.map((a) => a.failed)).toEqual([0, 1]);
    const feitas = linhas<{ f: string }>(
      await db.execute(
        sql.raw(`SELECT filename AS f FROM \`${BANCO_DDL}\`.schema_migrations ORDER BY filename`),
      ),
    ).map((l) => l.f);
    expect(feitas).toEqual(['001_tabelas.sql', '002_altera.sql']);
    // a conta de DDL não alcança outro banco (nem o do teste)
    const outra = await mysql.createConnection({ socketPath: SOQUETE, user: migUsuario, password: migSenha });
    try {
      await expect(outra.query(`SELECT 1 FROM \`${BANCO}\`.users LIMIT 1`)).rejects.toMatchObject({
        code: 'ER_TABLEACCESS_DENIED_ERROR',
      });
    } finally {
      await outra.end();
    }
  });
});
