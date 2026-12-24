/**
 * sql/consultas/manutencao-planos-sem-os-producao.sql (PDM121; junção da
 * etapa 7b, 24/12/2026): a consulta somente leitura da etapa 11 que lista os
 * planos preventivos cuja última execução ficou sem a OS — o passo 1 do cron
 * do PHP avança o plano antes de gravar a OS e, na colisão do número, o plano
 * fica sem ela (docs/porte-manutencao.md §18.16).
 *
 * No banco de testes, com planos fictícios de uma unidade própria: a OS da
 * rotina (pela marca no fim da descrição, do PHP e do app) e a do botão
 * "Gerar OS" (pelo título) contam; o plano avançado sem OS entra na lista; o
 * nunca executado, a OS de outro plano (marca #<id>5) e a OS de outra unidade
 * não contam como dele. A saída só tem ids e contagens: nenhum título.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { RAIZ } from '../apoio/servidorPhp';

const P = 'int7bpso_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const MARCA = 'Gerado automaticamente pelo plano de manutenção #';

let banco: Banco;
const ids = { unidade: 0, outra: 0, equipamento: 0, rotina: 0, botao: 0, semOs: 0, nunca: 0, outroPlano: 0 };

type Linha = Record<string, unknown>;
async function executar(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
async function inserir(q: ReturnType<typeof sql>): Promise<number> {
  const [r] = (await banco.db.execute(q)) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

async function limpar(): Promise<void> {
  await executar(sql`DELETE FROM man_hospitals WHERE name LIKE ${`${P}%`}`);
}

async function plano(titulo: string, executado: boolean, unidade = ids.unidade): Promise<number> {
  return inserir(sql`
    INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, last_executed, status)
    VALUES (${unidade}, ${ids.equipamento}, ${`${P}${titulo}`}, 'monthly', CURDATE() + INTERVAL 30 DAY,
            ${executado ? sql`NOW() - INTERVAL 2 DAY` : sql`NULL`}, 'active')`);
}

async function os(unidade: number, numero: string, titulo: string, descricao: string | null): Promise<void> {
  await executar(sql`
    INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title, description, created_at)
    VALUES (${unidade}, ${ids.equipamento}, ${`${P}${numero}`}, 'preventive', 'medium', 'open', ${titulo},
            ${descricao}, NOW() - INTERVAL 2 DAY)`);
}

beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO,
  });
  await limpar();
  ids.unidade = await inserir(sql`INSERT INTO man_hospitals (name) VALUES (${`${P}unidade`})`);
  ids.outra = await inserir(sql`INSERT INTO man_hospitals (name) VALUES (${`${P}outra`})`);
  ids.equipamento = await inserir(
    sql`INSERT INTO man_equipment (hospital_id, name) VALUES (${ids.unidade}, ${`${P}equipamento`})`,
  );
  ids.rotina = await plano('Plano da rotina', true);
  ids.botao = await plano('Plano do botão', true);
  ids.semOs = await plano('Plano sem OS', true);
  ids.nunca = await plano('Plano nunca executado', false);
  ids.outroPlano = await plano('Plano com a OS de outro', true);
  // A OS da rotina (PHP e app): a marca no fim da descrição, com a descrição livre antes.
  await os(ids.unidade, 'R1', `[Preventiva] ${P}Plano da rotina`, `Trocar filtro\n${MARCA}${ids.rotina}`);
  // A do botão "Gerar OS": o título, a descrição do plano sem marca.
  await os(ids.unidade, 'B1', `Manutenção: ${P}Plano do botão`, null);
  // A marca de outro plano (o id dele seguido de 5) não é deste.
  await os(ids.unidade, 'X1', `[Preventiva] ${P}outro`, `${MARCA}${ids.outroPlano}5`);
  // A OS certa, mas noutra unidade, também não.
  await os(ids.outra, 'U1', `[Preventiva] ${P}Plano sem OS`, `${MARCA}${ids.semOs}`);
});

afterAll(async () => {
  await executar(sql`DELETE FROM man_service_orders WHERE os_number LIKE ${`${P}%`}`);
  await limpar();
  await banco.encerrar();
});

describe('sql/consultas/manutencao-planos-sem-os-producao.sql (PDM121)', () => {
  it('lista o plano avançado sem OS, e não o da rotina, o do botão nem o nunca executado; só ids e contagens', () => {
    const conexao = [
      ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
      '-u',
      process.env.DB_USER ?? 'root',
      ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
    ];
    const saida = execFileSync('mariadb', [...conexao, BANCO], {
      input: readFileSync(join(RAIZ, 'sql/consultas/manutencao-planos-sem-os-producao.sql')),
      encoding: 'utf8',
    });
    const linhas = saida.split('\n');
    const contagem = linhas[linhas.indexOf('planos_executados\tplanos_sem_os') + 1]!.split('\t').map(Number);
    expect(contagem[0]).toBeGreaterThanOrEqual(4);
    expect(contagem[1]).toBeGreaterThanOrEqual(2);
    const inicio = linhas.indexOf('plano_id\thospital_id\tequipamento_id');
    expect(inicio).toBeGreaterThan(0);
    const listados = linhas
      .slice(inicio + 1)
      .filter((l) => l.trim() !== '')
      .map((l) => l.split('\t').map(Number));
    const daUnidade = listados.filter(([, h]) => h === ids.unidade).map(([id]) => id);
    expect(daUnidade.sort((a, b) => a! - b!)).toEqual([ids.semOs, ids.outroPlano].sort((a, b) => a - b));
    expect(listados.find(([id]) => id === ids.semOs)).toEqual([ids.semOs, ids.unidade, ids.equipamento]);
    // LGPD: nenhum título, descrição ou nome na saída.
    expect(saida).not.toContain(P);
    expect(saida).not.toContain('Plano');
  });
});
