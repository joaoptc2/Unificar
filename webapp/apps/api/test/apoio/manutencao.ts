/**
 * Apoio dos testes da Manutenção (docs/porte-manutencao.md §7): o harness
 * PHP das funções do módulo, as fixtures (setores, categorias, equipamentos,
 * peças, OS, locais) com um prefixo no nome — e a limpeza só do que leva o
 * prefixo —, e os presets do catálogo em chaves concretas.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { like, sql } from 'drizzle-orm';
import {
  manEquipment,
  manEquipmentCategories,
  manParts,
  manQrLocations,
  manSectors,
  manServiceOrders,
  type Db,
} from '@unificar/db';
import { CATALOGO, Manutencao } from '@unificar/shared';
import { CONFIG_PHP } from './servidorPhp';

const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS = resolve(aqui, '../diferencial/php/manutencao.php');

/** Roda o harness da Manutenção (test/diferencial/php/manutencao.php). */
export function consultarManutencaoPhp<T = unknown>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
  ambiente: Record<string, string> = {},
): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
      ...ambiente,
    },
    maxBuffer: 512 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

/** As chaves concretas de um preset do catálogo (curingas expandidos). */
export function chavesDoPreset(preset: keyof typeof Manutencao.PRESETS_MANUTENCAO): string[] {
  const todas = Object.entries(CATALOGO.manutencao.permissoes).flatMap(([r, def]) =>
    Object.keys(def.acoes).map((a) => `${r}.${a}`),
  );
  const padroes = Manutencao.PRESETS_MANUTENCAO[preset].chaves as readonly string[];
  return todas.filter((k) =>
    padroes.some((p) => p === '*' || p === k || (p.endsWith('.*') && k.startsWith(p.slice(0, -1)))),
  );
}

export async function criarSetorMan(
  db: Db,
  nome: string,
  status: 'active' | 'inactive' = 'active',
): Promise<number> {
  const [r] = await db.insert(manSectors).values({ hospitalId: 1, name: nome, status });
  return r.insertId;
}

export async function criarCategoriaMan(db: Db, nome: string): Promise<number> {
  const [r] = await db.insert(manEquipmentCategories).values({ hospitalId: 1, name: nome });
  return r.insertId;
}

export async function criarEquipamento(
  db: Db,
  nome: string,
  extra: Partial<typeof manEquipment.$inferInsert> = {},
): Promise<number> {
  const [r] = await db.insert(manEquipment).values({ hospitalId: 1, name: nome, ...extra });
  return r.insertId;
}

export async function criarPeca(
  db: Db,
  nome: string,
  quantidade: number,
  extra: Partial<typeof manParts.$inferInsert> = {},
): Promise<number> {
  const [r] = await db.insert(manParts).values({ hospitalId: 1, name: nome, quantity: quantidade, ...extra });
  return r.insertId;
}

export async function criarOs(
  db: Db,
  titulo: string,
  extra: Partial<typeof manServiceOrders.$inferInsert> = {},
): Promise<number> {
  const [r] = await db.insert(manServiceOrders).values({
    hospitalId: 1,
    osNumber: `OS-T-${Math.random().toString(16).slice(2, 12).toUpperCase()}`,
    title: titulo,
    ...extra,
  });
  return r.insertId;
}

export async function criarLocal(
  db: Db,
  nome: string,
  token: string,
  extra: Partial<typeof manQrLocations.$inferInsert> = {},
): Promise<number> {
  const [r] = await db.insert(manQrLocations).values({ hospitalId: 1, name: nome, token, ...extra });
  return r.insertId;
}

/** Apaga o que o teste criou (tudo com o prefixo no nome ou no título). */
export async function limparManutencao(db: Db, prefixo: string): Promise<void> {
  const l = `${prefixo}%`;
  const oss = sql`(SELECT id FROM (SELECT id FROM man_service_orders WHERE title LIKE ${l} OR title LIKE ${`%- ${l}`} OR observation LIKE ${`Local: ${l}`}) t)`;
  await db.execute(
    sql`DELETE FROM man_stock_movements WHERE reason REGEXP 'OS #' AND part_id IN (SELECT id FROM man_parts WHERE name LIKE ${l})`,
  );
  await db.execute(sql`DELETE FROM man_os_parts WHERE os_id IN ${oss}`);
  await db.execute(sql`DELETE FROM man_service_orders WHERE id IN ${oss}`);
  await db.execute(
    sql`DELETE FROM man_stock_movements WHERE part_id IN (SELECT id FROM man_parts WHERE name LIKE ${l})`,
  );
  await db.execute(
    sql`DELETE FROM man_os_parts WHERE part_id IN (SELECT id FROM man_parts WHERE name LIKE ${l})`,
  );
  await db.delete(manParts).where(like(manParts.name, l));
  await db.delete(manQrLocations).where(like(manQrLocations.name, l));
  await db.execute(
    sql`DELETE FROM man_service_orders WHERE equipment_id IN (SELECT id FROM man_equipment WHERE name LIKE ${l})`,
  );
  await db.delete(manEquipment).where(like(manEquipment.name, l));
  await db.delete(manEquipmentCategories).where(like(manEquipmentCategories.name, l));
  await db.delete(manSectors).where(like(manSectors.name, l));
  await db.execute(
    sql`DELETE FROM notifications WHERE module = 'manutencao' AND (title LIKE ${l} OR message LIKE ${`%${prefixo}%`})`,
  );
}

/**
 * Apaga o que os testes da parte (b) criaram com o prefixo (planos e as OS
 * deles, calibrações dos equipamentos do prefixo, técnicos, checklists e
 * execuções, rotas e inspeções). Chamar antes do limparManutencao, que
 * apaga os equipamentos, as peças e os setores.
 */
export async function limparGestao(db: Db, prefixo: string): Promise<void> {
  const l = `${prefixo}%`;
  await db.execute(
    sql`DELETE FROM man_service_orders WHERE title LIKE ${`Manutenção: ${l}`} OR title LIKE ${`[Preventiva] ${l}`}`,
  );
  await db.execute(sql`DELETE FROM man_maintenance_plans WHERE title LIKE ${l}`);
  await db.execute(
    sql`DELETE FROM man_equipment_calibrations WHERE equipment_id IN (SELECT id FROM man_equipment WHERE name LIKE ${l})`,
  );
  await db.execute(sql`DELETE FROM man_technicians WHERE name LIKE ${l}`);
  await db.execute(
    sql`DELETE FROM man_cleaning_executions WHERE schedule_id IN (SELECT id FROM man_cleaning_schedules WHERE title LIKE ${l})
        OR sector_id IN (SELECT id FROM man_sectors WHERE name LIKE ${l})`,
  );
  await db.execute(sql`DELETE FROM man_cleaning_schedules WHERE title LIKE ${l}`);
  await db.execute(
    sql`DELETE FROM man_inspection_executions WHERE route_id IN (SELECT id FROM man_inspection_routes WHERE title LIKE ${l})`,
  );
  await db.execute(sql`DELETE FROM man_inspection_routes WHERE title LIKE ${l}`);
}

/** Uma pasta de dados temporária (uploads e storage) para as fotos. */
export function pastasDeTeste(): { raiz: string; uploads: string; storage: string; apagar: () => void } {
  const raiz = mkdtempSync(join(tmpdir(), 'man7-'));
  return {
    raiz,
    uploads: join(raiz, 'uploads'),
    storage: join(raiz, 'storage'),
    apagar: () => rmSync(raiz, { recursive: true, force: true }),
  };
}

/** Um PNG de 1×1 válido (a foto de teste). */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
