/**
 * Diferencial da rotina de aniversários (docs/porte-rh-parte-c.md §7.3,
 * RHC82, DR212, XR222): o R/cron/check_birthdays.php numa cópia do banco
 * contra o passo `aniversarios` da rh-rotina noutra cópia da MESMA base —
 * as notificações gravadas comparadas linha a linha (conta, módulo, tipo,
 * título, mensagem, link), a segunda execução sem nada novo nos dois lados, e
 * a saída do Node só com contagens (a do PHP leva nomes: PDR224).
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { passoAniversarios } from '../../src/modulos/rh/aniversariantes';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'rh6n_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const COPIA_PHP = nomeDaCopia('rh6c_aniv_php');
const COPIA_NODE = nomeDaCopia('rh6c_aniv_node');
const TITULO = 'Aniversariante(s) do dia!';
let principal: Banco;
let php: Banco;
let node: Banco;
const hoje = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 10);
const mmdd = hoje.slice(5);

type Linha = Record<string, unknown>;
const consulta = async (b: Banco, q: ReturnType<typeof sql>): Promise<Linha[]> =>
  ((await b.db.execute(q)) as unknown as [Linha[]])[0];

function cronPhp(): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
       Autoloader::register();
       define('CRON_AUTORIZADO', true);
       require ${JSON.stringify(join(RAIZ, 'modules/rh/cron/check_birthdays.php'))};`,
    ],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_DB_NAME: COPIA_PHP, UNIFICAR_CONFIG: CONFIG_PHP },
    },
  );
}

async function avisos(b: Banco): Promise<Linha[]> {
  return consulta(
    b,
    sql`SELECT user_id, module, type, title, message, link FROM notifications WHERE title = ${TITULO} ORDER BY user_id, id`,
  );
}

async function limparSemeadura(b: Banco): Promise<void> {
  await b.db.execute(sql`DELETE FROM notifications WHERE title = ${TITULO}`);
  await b.db.execute(sql`DELETE FROM rh_employees WHERE full_name LIKE ${`${P}%`}`);
  await limparFixtures(b.db, P);
}

beforeAll(async () => {
  principal = bancoDaCopia(BANCO);
  await limparSemeadura(principal);
  const ins = (nome: string, cpf: string, nasc: string, status: string) =>
    principal.db.execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, contract_type, status)
      VALUES (${`${P}${nome}`}, ${cpf}, ${nasc}, '2020-01-01', 'CLT', ${status})`);
  await ins('Primeira', '00000009201', `1985-${mmdd}`, 'ativo');
  await ins('Segunda', '00000009202', `1999-${mmdd}`, 'ativo');
  await ins('Desligada', '00000009203', `1980-${mmdd}`, 'desligado');
  await ins('OutroDia', '00000009204', mmdd === '01-01' ? '1990-01-02' : '1990-01-01', 'ativo');
  for (const n of ['um', 'dois']) {
    const id = await criarUsuario(principal.db, {
      username: `${P}${n}`,
      hash: 'x',
      nome: `Conta ${n}`,
      email: `${P}${n}@example.com`,
      admin: false,
    });
    await conceder(principal.db, 'user', id, 'rh', ['birthdays.view']);
  }
  copiarBanco(COPIA_PHP);
  copiarBanco(COPIA_NODE);
  await limparSemeadura(principal);
  php = bancoDaCopia(COPIA_PHP);
  node = bancoDaCopia(COPIA_NODE);
}, 180_000);

afterAll(async () => {
  await php?.encerrar();
  await node?.encerrar();
  await principal?.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
});

describe('rotina de aniversários: PHP x Node na mesma base', () => {
  it.skipIf(mmdd === '02-29')(
    'as mesmas notificações, uma por conta; a segunda execução não grava nada',
    async () => {
      const saidaPhp = cronPhp();
      expect(saidaPhp).toContain('Verificação de aniversariantes concluída');
      const rel = await passoAniversarios({ db: node.db, simular: false });
      const a = await avisos(php);
      const b = await avisos(node);
      expect(a.length).toBeGreaterThan(0);
      expect(b).toEqual(a);
      expect(String(b[0]!.message)).toBe(`Hoje fazem aniversário: ${P}Primeira, ${P}Segunda.`);
      // Só contagens na saída do Node (o PHP escreve os nomes: PDR224).
      expect(rel).toEqual({ aniversariantes: 2, avisosAniversario: a.length });
      expect(JSON.stringify(rel)).not.toContain(P);
      cronPhp();
      expect((await passoAniversarios({ db: node.db, simular: false })).avisosAniversario).toBe(0);
      expect(await avisos(php)).toHaveLength(a.length);
      expect(await avisos(node)).toHaveLength(b.length);
    },
  );
});
