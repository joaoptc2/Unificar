/**
 * Comando das atualizações de banco (docs/porte-administracao.md AD94–AD102,
 * §3.4; XA24) — o scripts/migrate.php do PHP, com os MESMOS arquivos de
 * sql/migrations, a MESMA tabela schema_migrations, o mesmo split, os mesmos
 * códigos tolerados, as mesmas notas e a mesma saída:
 *
 *   node dist/migracoes.js --status          # o que está aplicado e pendente (só leitura)
 *   node dist/migracoes.js --aplicar         # aplica as pendentes (para no primeiro erro)
 *   node dist/migracoes.js --marcar-todas    # instalação nova (provisionar.sh)
 *
 * Duas pastas (etapa 11, V1; migracao-total.md §2, item 1): a MIGRACOES_DIR
 * (sql/migrations, as que o PHP também aplica) e a subpasta node/ dela (as
 * migrações do D, que o PHP não enxerga), nessa ordem; as da subpasta entram
 * em schema_migrations como `node/<arquivo>`. O --marcar-todas (instalação
 * nova, banco criado do sql/schema.sql, que não tem as do D) marca só as de
 * cima e deixa as do D pendentes, para o --aplicar seguinte rodá-las.
 *
 * Conecta com a conta de DDL do servidor (MIGRACOES_DB_USER e
 * MIGRACOES_DB_PASSWORD, de /etc/unificar/migracoes.env, root 0600), nunca
 * com a do Node; o banco e o socket vêm do webapp.env. Segura
 * GET_LOCK('unificar:migracoes:<md5 do banco, 7>', 0): ocupada, sai com 0 e
 * o aviso (PDA18). O nome leva o banco, como as travas das tarefas
 * (Nucleo.SQL_NOME_DA_TRAVA): o GET_LOCK vale para o servidor inteiro, e as
 * migrações de um banco não podem barrar as de outro no mesmo MariaDB.
 * Audita migrations.apply como o PHP, com usuário nulo e IP vazio.
 *
 * Depois de --aplicar e --marcar-todas, com REDIS_URL e REDIS_PREFIX (o
 * webapp_comando_operador os passa, do webapp.env), apaga o número de
 * pendentes guardado para o aviso do topo (admin/migracoes.ts,
 * esquecerPendencia; carga1-04): sem isso, o aviso continuava por até 5
 * minutos com a tela de Atualizações já dizendo "nada pendente". Sem Redis ou
 * com ele fora do ar, só um aviso — o aviso do topo some sozinho em 5 min.
 *
 * Códigos de saída: 0 ok (ou nada a fazer), 1 alguma falhou, 2 uso inválido,
 * 3 recusada (sem a conta de DDL ou sem a pasta).
 */
import { Redis } from 'ioredis';
import { createConnection, type Connection } from 'mysql2/promise';
import { z } from 'zod';
import { Administracao, Nucleo } from '@unificar/shared';
import { jsonComoPhp } from './nucleo/auditoria';
import {
  arquivosDeMigracao,
  dividirSql,
  ehMigracaoDoD,
  esquecerPendencia,
  lerArquivoDeMigracao,
} from './admin/migracoes';

const A = Administracao;
const USO = 'uso: node dist/migracoes.js --status | --aplicar | --marcar-todas';
export const SAIDA_MIGRACOES = { ok: 0, falha: 1, uso: 2, recusada: 3 } as const;
/** Base do nome da trava; o nome completo leva o banco (Nucleo.SQL_NOME_DA_TRAVA). */
export const TRAVA_MIGRACOES = 'unificar:migracoes';

const Ambiente = z.object({
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_SOCKET: z.string().optional(),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  MIGRACOES_DIR: z.string().default(''),
  MIGRACOES_DB_USER: z.string().default(''),
  MIGRACOES_DB_PASSWORD: z.string().default(''),
  REDIS_URL: z.string().default(''),
  REDIS_PREFIX: z.string().default(''),
});

/** Apaga o número de pendentes do aviso do topo (carga1-04); nunca derruba o comando. */
async function esquecerAvisoDoTopo(a: z.infer<typeof Ambiente>, saida: (l: string) => void): Promise<void> {
  if (a.REDIS_URL === '' || a.REDIS_PREFIX === '') return;
  const redis = new Redis(a.REDIS_URL, {
    keyPrefix: a.REDIS_PREFIX,
    lazyConnect: true,
    connectTimeout: 2000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  redis.on('error', () => undefined);
  try {
    await redis.connect();
    await esquecerPendencia(redis);
  } catch {
    saida('aviso: não consegui limpar o aviso de pendências no Redis (ele some sozinho em até 5 minutos).');
  } finally {
    redis.disconnect();
  }
}

interface Resultado {
  arquivo: string;
  ok: boolean;
  comandos: number;
  pulados: string[];
  erros: string[];
}

/** Migrations::apply (N/Migrations.php:134-175). */
async function aplicar(c: Connection, pasta: string, arquivo: string): Promise<Resultado> {
  const r: Resultado = { arquivo, ok: false, comandos: 0, pulados: [], erros: [] };
  const texto = lerArquivoDeMigracao(pasta, arquivo);
  if (texto === null) {
    r.erros.push('Arquivo não encontrado.');
    return r;
  }
  for (const comando of dividirSql(texto)) {
    try {
      await c.query(comando);
      r.comandos++;
    } catch (e) {
      const erro = e as { errno?: number; message?: string };
      const codigo = Number(erro.errno ?? 0);
      const mensagem = String(erro.message ?? '');
      const trecho = A.trechoDoComando(comando);
      if (A.erroToleradoNaMigracao(codigo, mensagem)) {
        r.pulados.push(`${trecho} … (${codigo})`);
        continue;
      }
      r.erros.push(`${trecho} … → ${mensagem}`);
      return r;
    }
  }
  await garantirTabela(c);
  await c.query(
    `INSERT INTO schema_migrations (filename, notes) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE applied_at = NOW(), notes = VALUES(notes)`,
    [arquivo, A.notaDaMigracao(r.comandos, r.pulados.length)],
  );
  r.ok = true;
  return r;
}

/** Migrations::ensureTable (N/Migrations.php:56-65). */
async function garantirTabela(c: Connection): Promise<void> {
  await c.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename   VARCHAR(150) PRIMARY KEY,
       applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
       notes      TEXT NULL
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  );
}

async function aplicadas(c: Connection): Promise<Map<string, string>> {
  await garantirTabela(c);
  const [linhas] = await c.query(
    "SELECT filename, DATE_FORMAT(applied_at, '%Y-%m-%d %H:%i:%s') AS em FROM schema_migrations",
  );
  return new Map((linhas as { filename: string; em: string }[]).map((l) => [l.filename, l.em]));
}

export async function principal(
  argumentos: string[],
  saida: (l: string) => void,
  env = process.env,
): Promise<number> {
  const opcoes = new Set(argumentos);
  const validas = ['--status', '--aplicar', '--marcar-todas'];
  if (argumentos.length !== 1 || !validas.some((v) => opcoes.has(v))) {
    saida(USO);
    return SAIDA_MIGRACOES.uso;
  }
  const amb = Ambiente.safeParse(env);
  if (!amb.success) {
    saida('configuração inválida: confira DB_NAME e DB_SOCKET/DB_HOST no webapp.env');
    return SAIDA_MIGRACOES.uso;
  }
  const a = amb.data;
  if (a.MIGRACOES_DB_USER === '') {
    saida('recusada: sem a conta de DDL (MIGRACOES_DB_USER em /etc/unificar/migracoes.env)');
    return SAIDA_MIGRACOES.recusada;
  }
  const { pastaEncontrada, arquivos } = arquivosDeMigracao(a.MIGRACOES_DIR);
  if (!pastaEncontrada) {
    saida('recusada: a pasta sql/migrations não foi encontrada (MIGRACOES_DIR)');
    return SAIDA_MIGRACOES.recusada;
  }
  const c = await createConnection({
    ...(a.DB_SOCKET ? { socketPath: a.DB_SOCKET } : { host: a.DB_HOST, port: a.DB_PORT }),
    user: a.MIGRACOES_DB_USER,
    password: a.MIGRACOES_DB_PASSWORD,
    database: a.DB_NAME,
    charset: 'utf8mb4',
    timezone: '-03:00',
  });
  try {
    await c.query("SET time_zone = '-03:00'");
    if (opcoes.has('--status')) {
      const feitas = await aplicadas(c);
      saida(`Migrações em ${a.MIGRACOES_DIR}`);
      for (const f of arquivos)
        saida(`  [${feitas.has(f) ? 'x' : ' '}] ${f}${feitas.has(f) ? `  (${feitas.get(f)})` : ''}`);
      return SAIDA_MIGRACOES.ok;
    }
    const [trava] = await c.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0) AS ok`, [TRAVA_MIGRACOES]);
    if (Number((trava as { ok: number | null }[])[0]?.ok) !== 1) {
      saida('já há uma aplicação de migrações em andamento; esta não faz nada.');
      return SAIDA_MIGRACOES.ok;
    }
    try {
      if (opcoes.has('--marcar-todas')) {
        await garantirTabela(c);
        // As do D (node/) não estão no sql/schema.sql de uma instalação nova:
        // ficam pendentes, para o --aplicar seguinte (V1).
        const doD = arquivos.filter(ehMigracaoDoD);
        for (const f of arquivos.filter((a) => !ehMigracaoDoD(a))) {
          await c.query(
            `INSERT INTO schema_migrations (filename, notes) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE applied_at = applied_at`,
            [f, A.NOTA_INSTALACAO],
          );
        }
        saida('Todas as migrações foram marcadas como aplicadas.');
        if (doD.length > 0)
          saida(`As ${doD.length} migrações do D (node/) ficaram pendentes: aplique com --aplicar.`);
        await esquecerAvisoDoTopo(a, saida);
        return SAIDA_MIGRACOES.ok;
      }
      const feitas = await aplicadas(c);
      saida(`Migrações em ${a.MIGRACOES_DIR}`);
      for (const f of arquivos)
        saida(`  [${feitas.has(f) ? 'x' : ' '}] ${f}${feitas.has(f) ? `  (${feitas.get(f)})` : ''}`);
      const pendentes = arquivos.filter((f) => !feitas.has(f));
      if (pendentes.length === 0) {
        saida('Nada pendente.');
        await esquecerAvisoDoTopo(a, saida);
        return SAIDA_MIGRACOES.ok;
      }
      const resultados: Resultado[] = [];
      for (const f of pendentes) {
        const r = await aplicar(c, a.MIGRACOES_DIR, f);
        resultados.push(r);
        saida('');
        saida(
          `== ${r.arquivo}: ${r.ok ? 'OK' : 'FALHOU'} (${r.comandos} statements${r.pulados.length ? `, ${r.pulados.length} pulados por já existirem` : ''})`,
        );
        for (const p of r.pulados) saida(`   ~ ${p}`);
        for (const e of r.erros) saida(`   ! ${e}`);
        if (!r.ok) break;
      }
      const falhas = resultados.filter((r) => !r.ok).length;
      // A mesma linha de auditoria do PHP (C/admin.php:1670), pela linha de comando.
      await c.query(
        `INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address)
         VALUES (NULL, 'admin', 'migrations.apply', 'schema_migrations', NULL, ?, '')`,
        [jsonComoPhp({ files: resultados.map((r) => r.arquivo), failed: falhas })],
      );
      await esquecerAvisoDoTopo(a, saida);
      return falhas > 0 ? SAIDA_MIGRACOES.falha : SAIDA_MIGRACOES.ok;
    } finally {
      await c.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_MIGRACOES]);
    }
  } finally {
    await c.end();
  }
}

// Ponto de entrada (só quando executado como comando, não quando importado por um teste).
if (process.argv[1] && /migracoes\.(js|ts)$/.test(process.argv[1])) {
  principal(process.argv.slice(2), (l) => process.stdout.write(`${l}\n`)).then(
    (codigo) => process.exit(codigo),
    (e: unknown) => {
      const erro = e as { name?: string; code?: string };
      process.stdout.write(`falha: ${erro.name ?? 'Error'} codigo=${erro.code ?? '-'}\n`);
      process.exit(SAIDA_MIGRACOES.falha);
    },
  );
}
