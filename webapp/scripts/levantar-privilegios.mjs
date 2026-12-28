#!/usr/bin/env node
/**
 * Levantamento dos privilégios do usuário do banco do Node (etapa 11,
 * webapp/docs/virada.md V8 e §5; migracao-total.md §6, item 24).
 *
 *   node scripts/levantar-privilegios.mjs --relatorio <arquivo.md> [--trava-email 0|1] -- <comando...>
 *   # por exemplo, o e2e inteiro com a API no usuário-sonda:
 *   node scripts/levantar-privilegios.mjs --relatorio /caminho/relatorio.md -- pnpm --filter @unificar/web e2e
 *
 * 1. Cria um usuário-sonda no banco de TESTE (DB_NAME, que precisa ter
 *    "test" no nome) com EXATAMENTE os GRANT de
 *    deploy/vps/mariadb/webapp-privilegios.txt e as visões de
 *    webapp-visoes.sql (com a trava do e-mail da API do comando,
 *    --trava-email 0|1, padrão MAIL_LOCK ou 0, a do e2e local; a origem
 *    "migracao-do-d" só se a coluna já existe, como o webapp_sql_privilegios).
 * 2. Liga, SÓ enquanto o comando roda, as estatísticas por usuário do MariaDB
 *    (userstat) e o general_log em tabela, e devolve os dois ao estado de antes
 *    no fim (mesmo se o comando falhar).
 * 3. Roda o comando com E2E_API_DB_USER/E2E_API_DB_PASSWORD (a API do e2e
 *    usa a sonda; o preparar.ts e os testes continuam com o DB_USER).
 * 4. Conta o que o banco recusou à sonda (USER_STATISTICS.ACCESS_DENIED) e,
 *    das instruções da sonda no general_log, o que foi usado: cada operação
 *    (SELECT, INSERT, UPDATE, DELETE) de cada tabela da lista e cada coluna
 *    concedida por coluna (uma coluna conta como usada se aparece, como
 *    palavra, numa instrução da sonda que cita a tabela naquela operação; o
 *    SELECT por coluna conta também as instruções de UPDATE e DELETE, cujo
 *    WHERE pede SELECT). Escreve o relatório: as recusas e cada privilégio da
 *    lista sem uso, para ser cortado ou justificado por comentário na lista.
 * 5. Apaga a sonda e esvazia o general_log (em tabela só durante o comando).
 *
 * O relatório leva só nomes de tabela, coluna e operação e contagens: nunca o
 * texto de uma instrução (que traria os dados fictícios do e2e).
 *
 * Conexão: o cliente `mariadb` (DB_SOCKET ou o padrão, DB_USER, DB_PASSWORD
 * pelo ambiente MYSQL_PWD).
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEBAPP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(WEBAPP, '..');
const LISTA = join(RAIZ, 'deploy/vps/mariadb/webapp-privilegios.txt');
const VISOES = join(RAIZ, 'deploy/vps/mariadb/webapp-visoes.sql');
const OPERACOES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

const args = process.argv.slice(2);
const separador = args.indexOf('--');
const opcoes = separador >= 0 ? args.slice(0, separador) : args;
const comando = separador >= 0 ? args.slice(separador + 1) : [];
const iRel = opcoes.indexOf('--relatorio');
const relatorio = iRel >= 0 ? opcoes[iRel + 1] : '';
const banco = process.env.DB_NAME ?? 'unificar_webapp_test';
// A trava do e-mail da API que o comando sobe (MAIL_LOCK; a do e2e local é 0,
// a do VPS e do ensaio, 1): com 1, a visão de configurações sai sem as chaves
// do SMTP, como o webapp_sql_privilegios faz.
const iTrava = opcoes.indexOf('--trava-email');
const travaEmail = iTrava >= 0 ? opcoes[iTrava + 1] : (process.env.MAIL_LOCK ?? '0');
if (travaEmail !== '0' && travaEmail !== '1') {
  console.error('--trava-email precisa ser 0 ou 1');
  process.exit(2);
}
if (!relatorio || comando.length === 0) {
  console.error('uso: node scripts/levantar-privilegios.mjs --relatorio <arquivo.md> -- <comando...>');
  process.exit(2);
}
if (!/^[A-Za-z0-9_]{1,64}$/.test(banco) || !/test/i.test(banco)) {
  console.error(`recusado: "${banco}" não parece banco de teste (DB_NAME precisa ter "test")`);
  process.exit(2);
}

/** Roda SQL pelo cliente mariadb (stdin) e devolve a saída em lote (tabulada, sem cabeçalho). */
function sql(texto, { bancoUsado = banco } = {}) {
  const r = spawnSync(
    'mariadb',
    [
      '--batch',
      '--skip-column-names',
      '--raw',
      ...(process.env.DB_SOCKET ? [`--socket=${process.env.DB_SOCKET}`] : []),
      `--user=${process.env.DB_USER ?? 'root'}`,
      ...(bancoUsado ? [bancoUsado] : []),
    ],
    {
      input: texto,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 1024,
      env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD ?? '' },
    },
  );
  if (r.status !== 0) throw new Error(`mariadb falhou: ${(r.stderr ?? '').split('\n')[0]}`);
  return r.stdout;
}

/** A lista de privilégios ("tabela privilégios origem"). */
function lerLista() {
  return readFileSync(LISTA, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => {
      const [tabela, privilegios, origem] = l.split(/\s+/);
      return { tabela, privilegios, origem };
    });
}

/** "SELECT(a,b),INSERT,DELETE" → { SELECT: ['a','b'], INSERT: 'tabela', DELETE: 'tabela' }. */
function porOperacao(texto) {
  const r = {};
  for (const m of texto.matchAll(/([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/g))
    r[m[1]] = m[2] ? m[2].split(',') : 'tabela';
  return r;
}

/** O mesmo que privilegios_sql do lib/webapp.sh. */
function emSql(texto) {
  return Object.entries(porOperacao(texto))
    .map(([op, cols]) => (cols === 'tabela' ? op : `${op} (${cols.map((c) => `\`${c}\``).join(', ')})`))
    .join(', ');
}

const lista = lerLista();
const sonda = `sonda_${randomBytes(4).toString('hex')}`;
const senha = randomBytes(16).toString('hex');

// 1. A sonda com os GRANT da lista (como o webapp_sql_privilegios, com MAIL_LOCK=1).
const existentes = new Set(
  sql(`SELECT table_name FROM information_schema.tables WHERE table_schema = '${banco}'`).split('\n'),
);
const colunas = new Set(
  sql(
    `SELECT CONCAT(table_name, '.', column_name) FROM information_schema.columns WHERE table_schema = '${banco}'`,
  ).split('\n'),
);
const visoes = readFileSync(VISOES, 'utf8')
  .split('\n')
  .filter((l) => travaEmail === '0' || !l.includes('-- só com MAIL_LOCK=0'))
  .join('\n');
let grants = `CREATE USER '${sonda}'@'localhost' IDENTIFIED BY '${senha}';\n${visoes}\n`;
const concedidas = [];
for (const l of lista) {
  if (l.privilegios === '-') continue;
  if (l.origem !== 'visao' && !existentes.has(l.tabela)) continue;
  if (l.origem === 'migracao-do-d') {
    const cols = Object.values(porOperacao(l.privilegios)).flatMap((c) => (c === 'tabela' ? [] : c));
    if (!cols.every((c) => colunas.has(`${l.tabela}.${c}`))) continue;
  }
  grants += `GRANT ${emSql(l.privilegios)} ON \`${banco}\`.\`${l.tabela}\` TO '${sonda}'@'localhost';\n`;
  concedidas.push(l);
}
sql(grants);

// 2. As estatísticas e o general_log, só durante o comando.
const antes = Object.fromEntries(
  sql(
    "SELECT VARIABLE_NAME, VARIABLE_VALUE FROM information_schema.GLOBAL_VARIABLES WHERE VARIABLE_NAME IN ('USERSTAT', 'GENERAL_LOG', 'LOG_OUTPUT')",
    {
      bancoUsado: '',
    },
  )
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t')),
);
const restaurar = () =>
  sql(
    `SET GLOBAL general_log = '${antes.GENERAL_LOG ?? 'OFF'}';
     SET GLOBAL log_output = '${antes.LOG_OUTPUT ?? 'FILE'}';
     SET GLOBAL userstat = '${antes.USERSTAT ?? 'OFF'}';`,
    { bancoUsado: '' },
  );
let codigo = 1;
let negadas = -1;
let instrucoes = [];
try {
  sql(
    "SET GLOBAL userstat = 'ON'; FLUSH USER_STATISTICS; SET GLOBAL log_output = 'TABLE'; SET GLOBAL general_log = 'ON';",
    {
      bancoUsado: '',
    },
  );
  // 3. O comando, com a API na sonda.
  const r = spawnSync(comando[0], comando.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, E2E_API_DB_USER: sonda, E2E_API_DB_PASSWORD: senha },
  });
  codigo = r.status ?? 1;
} finally {
  sql("SET GLOBAL general_log = 'OFF';", { bancoUsado: '' });
  // 4. O que a sonda pediu e o que foi recusado.
  negadas = Number(
    sql(
      `SELECT COALESCE(SUM(ACCESS_DENIED), 0) FROM information_schema.USER_STATISTICS WHERE USER = '${sonda}'`,
      {
        bancoUsado: '',
      },
    ).trim() || 0,
  );
  instrucoes = sql(
    `SELECT HEX(argument) FROM mysql.general_log
      WHERE user_host LIKE '${sonda}[%' AND command_type IN ('Query', 'Execute')`,
    { bancoUsado: '' },
  )
    .split('\n')
    .filter(Boolean)
    .map((h) => Buffer.from(h, 'hex').toString('utf8'));
  // 5. A sonda sai, o general_log (que só esta ferramenta usa: o MariaDB
  // dos testes grava o log em arquivo) é esvaziado e as variáveis voltam ao
  // que eram — cada passo independente do anterior.
  for (const passo of ['TRUNCATE TABLE mysql.general_log', `DROP USER IF EXISTS '${sonda}'@'localhost'`]) {
    try {
      sql(passo, { bancoUsado: '' });
    } catch (e) {
      console.error(`limpeza: ${passo.split(' ').slice(0, 3).join(' ')} falhou (${String(e).slice(0, 80)})`);
    }
  }
  restaurar();
}

// A análise: cada privilégio da lista, usado ou não.
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const padrao = {
  SELECT: (t) => new RegExp(`\\b(?:FROM|JOIN)\\s+\`?${esc(t)}\`?(?:\\s|$|,|\\))`, 'i'),
  INSERT: (t) => new RegExp(`\\bINSERT\\s+(?:IGNORE\\s+)?INTO\\s+\`?${esc(t)}\`?\\b`, 'i'),
  // O INSERT ... ON DUPLICATE KEY UPDATE (a gravação das visões de configurações) também pede UPDATE.
  UPDATE: (t) =>
    new RegExp(
      `\\bUPDATE\\s+\`?${esc(t)}\`?\\b|\\bINSERT\\s+(?:IGNORE\\s+)?INTO\\s+\`?${esc(t)}\`?\\b[^]*\\bON\\s+DUPLICATE\\s+KEY\\s+UPDATE\\b`,
      'i',
    ),
  DELETE: (t) => new RegExp(`\\bDELETE\\s+(?:[a-z_]+\\s+)?FROM\\s+\`?${esc(t)}\`?\\b`, 'i'),
};
const semUso = [];
const resumo = [];
const porTabela = new Map();
for (const l of concedidas) {
  const atual = porTabela.get(l.tabela) ?? {};
  for (const [op, cols] of Object.entries(porOperacao(l.privilegios))) {
    const antesOp = atual[op];
    atual[op] =
      antesOp === 'tabela' || cols === 'tabela' ? 'tabela' : [...new Set([...(antesOp ?? []), ...cols])];
  }
  porTabela.set(l.tabela, atual);
}
for (const [tabela, ops] of porTabela) {
  const daTabela = instrucoes.filter((i) => OPERACOES.some((op) => padrao[op](tabela).test(i)));
  for (const op of OPERACOES) {
    if (!(op in ops)) continue;
    const doOp =
      op === 'SELECT'
        ? daTabela.filter(
            (i) =>
              padrao.SELECT(tabela).test(i) || padrao.UPDATE(tabela).test(i) || padrao.DELETE(tabela).test(i),
          )
        : daTabela.filter((i) => padrao[op](tabela).test(i));
    if (doOp.length === 0) {
      semUso.push(`${tabela}: ${op} (nenhuma instrução)`);
      continue;
    }
    if (ops[op] !== 'tabela') {
      const nao = ops[op].filter(
        (c) => !doOp.some((i) => new RegExp(`(?:\\b|\`)${esc(c)}(?:\\b|\`)`).test(i)),
      );
      if (nao.length) semUso.push(`${tabela}: ${op}(${nao.join(',')})`);
    }
    resumo.push(`${tabela} ${op}: ${doOp.length}`);
  }
}

const linhas = [
  `# Levantamento dos privilégios do Node (${new Date().toISOString().slice(0, 10)})`,
  '',
  `Comando: \`${comando.join(' ')}\` (código ${codigo}). Banco: \`${banco}\`.`,
  '',
  `- Recusas do banco à sonda (ACCESS_DENIED): **${negadas}**`,
  `- Instruções da sonda analisadas: ${instrucoes.length}`,
  `- Linhas da lista concedidas: ${concedidas.length} (de ${lista.filter((l) => l.privilegios !== '-').length} com privilégio)`,
  `- Privilégios sem uso neste comando: ${semUso.length}`,
  '',
  '## Sem uso neste comando',
  '',
  ...(semUso.length ? semUso.map((s) => `- ${s}`) : ['- nenhum']),
  '',
  '## Usados (tabela, operação: instruções)',
  '',
  ...resumo.map((s) => `- ${s}`),
  '',
];
writeFileSync(relatorio, linhas.join('\n'));
console.log(
  `relatório: ${relatorio} — recusas ${negadas}, sem uso ${semUso.length}, código do comando ${codigo}`,
);
process.exit(codigo === 0 && negadas === 0 ? 0 : 1);
