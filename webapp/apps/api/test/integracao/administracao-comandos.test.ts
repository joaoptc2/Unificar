/**
 * Os comandos da etapa 3 (docs/porte-administracao.md §3.4; AD94–AD101,
 * AD114):
 *
 *  - `migracoes`: num processo à parte e numa CÓPIA do banco de testes —
 *    --status, --aplicar (tolerados, para no primeiro erro e não marca),
 *    a trava ocupada, --marcar-todas, a recusa sem a conta de DDL, a
 *    auditoria migrations.apply como a do PHP;
 *  - `contas`: cada subcomando, a recusa do último administrador, a senha
 *    lida do terminal (nunca de argumento), a auditoria com a origem, as
 *    sessões derrubadas e a saída sem nome nem e-mail.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createConnection } from 'mysql2/promise';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Administracao, Nucleo } from '@unificar/shared';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar } from '../apoio/http';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { executarSubcomando, type Entrada } from '../../src/contas';
import { TRAVA_MIGRACOES } from '../../src/migracoes';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { conferirSenha } from '../../src/nucleo/senhas';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3cmd_';
const SENHA = 'Senha@Ficticia1';
const API_DIR = resolve(__dirname, '../..');
let amb: AmbienteTeste;
let pasta = '';
const COPIA = nomeDaCopia('migr');

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

function rodar(
  args: string[],
  env: Record<string, string>,
): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.execPath, ['--import', 'tsx', 'src/migracoes.ts', ...args], {
      cwd: API_DIR,
      env: {
        PATH: process.env.PATH ?? '',
        DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString()));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString()));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida }));
  });
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  pasta = mkdtempSync(join(tmpdir(), 'adm3-migr-'));
  writeFileSync(
    join(pasta, '001_cria.sql'),
    "-- comentário\nCREATE TABLE adm3_migr_t (id INT PRIMARY KEY, txt VARCHAR(20) DEFAULT 'a;b');\n" +
      'CREATE TABLE adm3_migr_t (id INT PRIMARY KEY);\n# outro\nALTER TABLE adm3_migr_t ADD COLUMN n INT;\n',
  );
  writeFileSync(
    join(pasta, '002_erro.sql'),
    'ALTER TABLE adm3_migr_t ADD COLUMN m INT;\nSELECT * FROM tabela_que_nao_existe;\n',
  );
  writeFileSync(join(pasta, '010_depois.sql'), 'ALTER TABLE adm3_migr_t ADD COLUMN z INT;\n');
  copiarBanco(COPIA);
});

afterAll(async () => {
  apagarBanco(COPIA);
  rmSync(pasta, { recursive: true, force: true });
  const { db } = amb.deps.banco;
  await db.execute(
    sql`DELETE FROM audit_log WHERE entity = 'users' AND entity_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

describe('migracoes (AD94–AD101; XA24)', () => {
  const env = () => ({
    DB_NAME: COPIA,
    MIGRACOES_DIR: pasta,
    MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
  });

  it('sem a conta de DDL: recusada (3); uso inválido (2)', async () => {
    expect((await rodar(['--status'], { DB_NAME: COPIA, MIGRACOES_DIR: pasta })).codigo).toBe(3);
    expect((await rodar(['--tudo'], env())).codigo).toBe(2);
  });

  it('--status só lista; --aplicar tolera o já existente, para no erro e não marca', async () => {
    const st = await rodar(['--status'], env());
    expect(st.codigo).toBe(0);
    expect(st.saida).toContain('  [ ] 001_cria.sql');
    const ap = await rodar(['--aplicar'], env());
    expect(ap.codigo).toBe(1);
    expect(ap.saida).toContain('== 001_cria.sql: OK (2 statements, 1 pulados por já existirem)');
    expect(ap.saida).toContain('   ~ CREATE TABLE adm3_migr_t (id INT PRIMARY KEY) … (1050)');
    expect(ap.saida).toContain('== 002_erro.sql: FALHOU (1 statements)');
    expect(ap.saida).toMatch(/ {3}! SELECT \* FROM tabela_que_nao_existe … → /);
    expect(ap.saida).not.toContain('010_depois.sql: ');
    const banco = bancoDaCopia(COPIA);
    try {
      const marcadas = linhas<{ filename: string; notes: string }>(
        await banco.db.execute(
          sql`SELECT filename, notes FROM schema_migrations WHERE filename LIKE '0%_%.sql' AND filename IN ('001_cria.sql','002_erro.sql','010_depois.sql')`,
        ),
      );
      expect(marcadas).toEqual([{ filename: '001_cria.sql', notes: '2 statements; 1 pulados' }]);
      const [aud] = linhas<{ user_id: number | null; module: string; details: string; ip_address: string }>(
        await banco.db.execute(
          sql`SELECT user_id, module, details, ip_address FROM audit_log WHERE action = 'migrations.apply' ORDER BY id DESC LIMIT 1`,
        ),
      );
      expect(aud).toEqual({
        user_id: null,
        module: 'admin',
        details: '{"files":["001_cria.sql","002_erro.sql"],"failed":1}',
        ip_address: '',
      });
    } finally {
      await banco.encerrar();
    }
  }, 60000);

  it('trava ocupada: sai com 0 e o aviso', async () => {
    const c = await createConnection({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: 'root',
      database: COPIA,
    });
    try {
      await c.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0)`, [TRAVA_MIGRACOES]);
      const r = await rodar(['--aplicar'], env());
      expect(r.codigo).toBe(0);
      expect(r.saida).toContain('já há uma aplicação de migrações em andamento');
    } finally {
      await c.end();
    }
  }, 30000);

  it('a trava de migrações de OUTRO banco no mesmo MariaDB não barra as deste (o nome leva o banco)', async () => {
    // information_schema existe sempre: o DATABASE() da conexão é outro, e a
    // trava que ela pega tem outro nome. Antes (o nome sem o banco), as
    // migrações de um banco saíam com "já há uma aplicação" por causa das de
    // outro banco no mesmo servidor.
    const c = await createConnection({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: 'root',
      database: 'information_schema',
    });
    try {
      const [pegou] = await c.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0) AS ok`, [
        TRAVA_MIGRACOES,
      ]);
      expect(Number((pegou as { ok: number | null }[])[0]?.ok)).toBe(1);
      const r = await rodar(['--status'], env());
      expect(r.codigo).toBe(0);
      const a = await rodar(['--aplicar'], env());
      expect(a.saida).not.toContain('já há uma aplicação de migrações em andamento');
      expect(a.saida).toContain('Migrações em');
    } finally {
      await c.end();
    }
  }, 30000);

  it('carga1-04: --aplicar e --marcar-todas apagam o número de pendentes do aviso do topo (Redis)', async () => {
    const prefixo = `adm3:migrcmd:${process.pid}:`;
    const chave = `${prefixo}migracoes:pendentes`;
    const redis = amb.deps.redis;
    // a chave crua (sem o prefixo do ambiente): o comando usa o REDIS_PREFIX do webapp.env
    const cru = redis.duplicate({ keyPrefix: '' });
    try {
      await cru.set(chave, '1', 'EX', 300);
      const r = await rodar(['--aplicar'], {
        ...env(),
        REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
        REDIS_PREFIX: prefixo,
      });
      expect([0, 1]).toContain(r.codigo);
      expect(await cru.exists(chave)).toBe(0);
      await cru.set(chave, '2', 'EX', 300);
      const m = await rodar(['--marcar-todas'], {
        ...env(),
        REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
        REDIS_PREFIX: prefixo,
      });
      expect(m.codigo).toBe(0);
      expect(await cru.exists(chave)).toBe(0);
      // Redis fora do ar: o comando termina igual, só com o aviso
      const fora = await rodar(['--marcar-todas'], {
        ...env(),
        REDIS_URL: 'redis://127.0.0.1:1',
        REDIS_PREFIX: prefixo,
      });
      expect(fora.codigo).toBe(0);
      expect(fora.saida).toContain('aviso: não consegui limpar o aviso de pendências no Redis');
    } finally {
      await cru.del(chave);
      cru.disconnect();
    }
  }, 60000);

  it('--marcar-todas marca com a nota "instalação" sem mexer nas já marcadas', async () => {
    const r = await rodar(['--marcar-todas'], env());
    expect(r.codigo).toBe(0);
    const banco = bancoDaCopia(COPIA);
    try {
      const l = linhas<{ filename: string; notes: string }>(
        await banco.db.execute(
          sql`SELECT filename, notes FROM schema_migrations WHERE filename IN ('001_cria.sql','002_erro.sql','010_depois.sql') ORDER BY filename`,
        ),
      );
      expect(l).toEqual([
        { filename: '001_cria.sql', notes: '2 statements; 1 pulados' },
        { filename: '002_erro.sql', notes: 'instalação' },
        { filename: '010_depois.sql', notes: 'instalação' },
      ]);
    } finally {
      await banco.encerrar();
    }
  }, 30000);
});

describe('restauração: as migrações do banco × as da versão publicada (carga1-03)', () => {
  const VPS = resolve(API_DIR, '../../../deploy/vps');
  const comparar = (pasta: string) =>
    spawnSync(
      'bash',
      ['-c', 'source "$1"; comparar_migracoes "$2" "$3"', 'bash', join(VPS, 'lib/comum.sh'), COPIA, pasta],
      {
        encoding: 'utf8',
      },
    );

  it('avisa as que faltam e as que sobram, só com contagens; pasta ausente avisa; nunca falha', async () => {
    const banco = bancoDaCopia(COPIA);
    let aplicadas: string[];
    try {
      aplicadas = linhas<{ filename: string }>(
        await banco.db.execute(sql`SELECT filename FROM schema_migrations ORDER BY filename`),
      ).map((l) => l.filename);
    } finally {
      await banco.encerrar();
    }
    expect(aplicadas.length).toBeGreaterThan(2);
    const dir = mkdtempSync(join(tmpdir(), 'adm3-restmigr-'));
    try {
      // a versão publicada tem tudo o que o banco tem: ok, com o total
      // as do D (node/<arquivo>, etapa 11) ficam na subpasta, como na versão publicada
      for (const f of aplicadas) {
        mkdirSync(dirname(join(dir, f)), { recursive: true });
        writeFileSync(join(dir, f), '-- x\n');
      }
      writeFileSync(join(dir, '.oculta.sql'), '-- x\n');
      const igual = comparar(dir);
      expect(igual.status).toBe(0);
      expect(igual.stdout).toContain(`o banco restaurado tem as ${aplicadas.length} da versão publicada`);
      // uma migração nova publicada (falta no snapshot) e uma do snapshot que esta versão não tem
      writeFileSync(join(dir, '999_nova_da_versao.sql'), '-- x\n');
      rmSync(join(dir, aplicadas[0]!));
      const dif = comparar(dir);
      expect(dif.status).toBe(0);
      expect(dif.stderr).toContain(
        "faltam 1 migração(ões) da versão publicada neste banco: rode 'sudo unificar-migrar --aplicar'",
      );
      expect(dif.stderr).toContain('o banco restaurado traz 1 migração(ões) que não existem nesta versão');
      // só contagens: nenhum nome de arquivo na saída
      expect(dif.stdout + dif.stderr).not.toContain('999_nova_da_versao');
      const sem = comparar(join(dir, 'nao-existe'));
      expect(sem.status).toBe(0);
      expect(sem.stderr).toContain('a pasta das migrações da versão publicada não foi achada');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('o unificar-restaurar compara depois da higiene e apaga o aviso de pendências do Redis (carga1-04)', () => {
    const script = readFileSync(join(VPS, 'restaurar.sh'), 'utf8');
    const higiene = script.indexOf('SOURCE $HIGIENE;');
    const chamada = script.indexOf('comparar_migracoes "$DB_NOME"');
    const religar = script.indexOf('# ---- 9. fim');
    expect(higiene).toBeGreaterThan(0);
    expect(chamada).toBeGreaterThan(higiene);
    expect(chamada).toBeLessThan(religar);
    expect(script).toMatch(/^REDIS_RESTAURACAO=\(.*'migracoes:pendentes'\)$/m);
  });
});

describe('contas (AD114; DA2)', () => {
  const saidas: string[] = [];
  const entrada = (respostas: string[]): Entrada => ({
    linha: async () => respostas.shift() ?? '',
    fechar: () => undefined,
  });
  const rodarSub = (args: string[], respostas: string[] = []) =>
    executarSubcomando(
      {
        db: amb.deps.banco.db,
        redis: amb.deps.redis,
        appName: 'Portal Corporativo',
        entrada: entrada(respostas),
        saida: (l) => saidas.push(l),
      },
      args,
    );

  it('listar, senha (do terminal, duas vezes), 2FA, promover, rebaixar, ativar, desativar, dados', async () => {
    const { db } = amb.deps.banco;
    // Só este teste deixa um administrador ativo: os outros são desligados e religados no fim.
    const outros = linhas<{ id: number }>(
      await db.execute(
        sql`SELECT id FROM users WHERE is_admin = 1 AND active = 1 AND username NOT LIKE ${`${P}%`}`,
      ),
    ).map((l) => Number(l.id));
    const religar = async () => {
      for (const o of outros) await db.execute(sql`UPDATE users SET active = 1 WHERE id = ${o}`);
    };
    for (const o of outros) await db.execute(sql`UPDATE users SET active = 0 WHERE id = ${o}`);
    try {
      const id = await criarUsuario(db, {
        username: `${P}chefe`,
        senha: SENHA,
        admin: true,
        email: `${P}chefe@example.com`,
        nome: 'Chefe Ficticio',
      });
      const s = (await entrar(amb.app, `${P}chefe`, SENHA)).sessao!;
      expect(await rodarSub(['listar-admins'])).toBe(0);
      expect(saidas.join('\n')).toContain(`id=${id} ativo=1 2fa=0`);
      // último administrador ativo
      expect(await rodarSub(['rebaixar', `${P}chefe`])).toBe(3);
      expect(saidas.at(-1)).toContain(M.ultimoAdministrador);
      expect(await rodarSub(['desativar', `${P}chefe`])).toBe(3);
      // senha: curta recusada; certa grava e derruba as sessões
      expect(await rodarSub(['senha', `${P}chefe`], ['curta', 'curta'])).toBe(3);
      expect(await rodarSub(['senha', `${P}chefe`], ['Nova@Admin123', 'Nova@Admin123'])).toBe(0);
      expect(saidas.at(-1)).toBe(`ok: senha da conta id=${id} trocada; sessões derrubadas=1`);
      expect(
        (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) })).statusCode,
      ).toBe(401);
      const [u] = linhas<{ password_hash: string }>(
        await db.execute(sql`SELECT password_hash FROM users WHERE id = ${id}`),
      );
      expect(await conferirSenha('Nova@Admin123', u!.password_hash)).toBe(true);
      // 2FA: código errado recusa e não grava; o certo liga
      expect(await rodarSub(['2fa-ligar', `${P}chefe`], ['000000'])).toBe(3);
      let segredo = '';
      const ent: Entrada = {
        linha: async () => codigoTotp(segredo, passoAtual(Date.now())),
        fechar: () => undefined,
      };
      const captura = (l: string) => {
        saidas.push(l);
        if (l.startsWith('chave: ')) segredo = l.slice(7);
      };
      expect(
        await executarSubcomando(
          { db, redis: amb.deps.redis, appName: 'Portal Corporativo', entrada: ent, saida: captura },
          ['2fa-ligar', `${P}chefe`],
        ),
      ).toBe(0);
      expect(segredo).toMatch(/^[A-Z2-7]{32}$/);
      const [t] = linhas<{ two_factor_secret: string; two_factor_enabled: number }>(
        await db.execute(sql`SELECT two_factor_secret, two_factor_enabled FROM users WHERE id = ${id}`),
      );
      expect(t).toEqual({ two_factor_secret: segredo, two_factor_enabled: 1 });
      expect(await rodarSub(['2fa-desligar', `${P}chefe`])).toBe(0);
      // outro admin: agora dá para rebaixar e desativar
      const id2 = await criarUsuario(db, {
        username: `${P}vice`,
        senha: SENHA,
        email: `${P}vice@example.com`,
      });
      expect(await rodarSub(['promover', `${P}vice`])).toBe(0);
      expect(await rodarSub(['rebaixar', `${P}vice`])).toBe(0);
      expect(await rodarSub(['promover', `${P}vice`])).toBe(0);
      expect(await rodarSub(['desativar', `${P}vice`])).toBe(0);
      expect(await rodarSub(['ativar', `${P}vice`])).toBe(0);
      expect(await rodarSub(['dados', `${P}vice`, '--nome=Vice Ficticio', '--telefone=(00) 0000-0000'])).toBe(
        0,
      );
      expect(await rodarSub(['dados', `${P}vice`, `--email=${P}chefe@example.com`])).toBe(3);
      expect(await rodarSub(['dados', `${P}vice`, '--email=nao-e-email'])).toBe(3);
      expect(await rodarSub(['dados', `${P}vice`])).toBe(2);
      expect(await rodarSub(['senha'])).toBe(2);
      expect(await rodarSub(['senha', `${P}vice`, 'SenhaNoArgumento1'])).toBe(2);
      expect(await rodarSub(['senha', `${P}ninguem`])).toBe(3);
      const [v] = linhas<{ name: string; phone: string; is_admin: number; active: number }>(
        await db.execute(sql`SELECT name, phone, is_admin, active FROM users WHERE id = ${id2}`),
      );
      expect(v).toEqual({ name: 'Vice Ficticio', phone: '(00) 0000-0000', is_admin: 1, active: 1 });
      const aud = linhas<{
        action: string;
        user_id: number | null;
        ip_address: string;
        module: string;
        details: string;
      }>(
        await db.execute(
          sql`SELECT action, user_id, ip_address, module, details FROM audit_log WHERE entity = 'users' AND entity_id = ${String(id2)} ORDER BY id`,
        ),
      );
      expect(aud.map((a) => a.action)).toEqual([
        'user.update',
        'user.update',
        'user.update',
        'user.deactivate',
        'user.update',
        'user.update',
      ]);
      for (const a of aud) {
        expect(a).toMatchObject({ user_id: null, ip_address: '', module: 'admin' });
        expect(JSON.parse(a.details).origem).toBe('linha_de_comando');
        expect(a.details).not.toContain('Vice Ficticio');
      }
      const tudo = saidas.join('\n');
      for (const proibido of [
        'Chefe Ficticio',
        `${P}chefe@example.com`,
        'Vice Ficticio',
        'Nova@Admin123',
        '(00) 0000-0000',
        // seg1-05: nem codificado na URI otpauth (rawurlencode/encodeURIComponent)
        encodeURIComponent(`${P}chefe@example.com`),
        `${P}chefe`,
      ]) {
        expect(tudo).not.toContain(proibido);
      }
      expect(tudo).toMatch(/uri: otpauth:\/\/totp\/Portal%20Corporativo%3Aconta-\d+\?secret=/);
    } finally {
      await religar();
    }
  }, 60000);

  it('seg1-01: senha, dados --email, ativar e desativar derrubam os links de redefinição pendentes', async () => {
    const { db } = amb.deps.banco;
    const id = await criarUsuario(db, {
      username: `${P}linkcmd`,
      senha: SENHA,
      email: `${P}linkcmd@example.com`,
    });
    // um segundo administrador ativo, para o desativar não esbarrar no "último"
    await criarUsuario(db, {
      username: `${P}linkcmd2`,
      senha: SENHA,
      admin: true,
      email: `${P}linkcmd2@example.com`,
    });
    const pendentes = async () => {
      const [{ n } = { n: -1 }] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ${id} AND used_at IS NULL`,
        ),
      );
      return Number(n);
    };
    const novoLink = () =>
      db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at)
        VALUES (${id}, REPEAT('a', 64), DATE_ADD(NOW(), INTERVAL 30 MINUTE))`);
    await novoLink();
    expect(await rodarSub(['dados', `${P}linkcmd`, '--nome=Link Ficticio'])).toBe(0);
    expect(await pendentes()).toBe(1); // só o nome: o link continua
    expect(await rodarSub(['dados', `${P}linkcmd`, `--email=${P}linkcmd.novo@example.com`])).toBe(0);
    expect(await pendentes()).toBe(0);
    await novoLink();
    expect(await rodarSub(['senha', `${P}linkcmd`], ['Outra@Senha123', 'Outra@Senha123'])).toBe(0);
    expect(await pendentes()).toBe(0);
    await novoLink();
    expect(await rodarSub(['desativar', `${P}linkcmd`])).toBe(0);
    expect(await pendentes()).toBe(0);
    await novoLink();
    expect(await rodarSub(['ativar', `${P}linkcmd`])).toBe(0);
    expect(await pendentes()).toBe(0);
    await db.execute(sql`DELETE FROM password_resets WHERE user_id = ${id}`);
  }, 60000);
});
