/**
 * Apoio dos testes da Enfermagem (Busca Fonada da CCIH): cirurgias e
 * tentativas fictícias gravadas direto no banco, com o paciente começando
 * pelo prefixo do teste, e a limpeza só do que leva o prefixo (as tentativas
 * saem pela cascata). Datas relativas a hoje (São Paulo).
 */
import { inArray, like, or, sql } from 'drizzle-orm';
import { enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas, type Db } from '@unificar/db';
import { hojeSaoPaulo } from '../../src/nucleo/datas';
import { somarDias } from '../../src/modulos/enfermagem/regras';

/** Hoje − n dias (n negativo = no futuro). */
export function diasAtras(n: number): string {
  return somarDias(hojeSaoPaulo(), -n)!;
}

export type NovaCirurgia = Partial<typeof enfCirurgias.$inferInsert> & { paciente: string };

export async function criarCirurgia(db: Db, c: NovaCirurgia): Promise<number> {
  const [r] = await db.insert(enfCirurgias).values({
    dataCirurgia: diasAtras(40),
    medico: 'DR. FICTICIO',
    procedimento: 'ABDOMINOPLASTIA',
    ...c,
  });
  return r.insertId;
}

export async function criarTentativa(
  db: Db,
  t: Partial<typeof enfTentativas.$inferInsert> & { cirurgiaId: number },
): Promise<number> {
  const [r] = await db.insert(enfTentativas).values({ data: diasAtras(5), resultado: 'nao_atendeu', ...t });
  return r.insertId;
}

/** Apaga as cirurgias (e, pela cascata, as tentativas) e as listas com o prefixo. */
export async function limparEnfermagem(db: Db, prefixo: string): Promise<void> {
  await db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${prefixo}%`));
  await db
    .delete(enfMedicos)
    .where(or(like(enfMedicos.nome, `${prefixo}%`), like(enfMedicos.nome, `${prefixo.toUpperCase()}%`)));
  await db.delete(enfProcedimentos).where(like(enfProcedimentos.nome, `${prefixo}%`));
}

/** As linhas de enf_cirurgias com o prefixo, sem id e carimbos (para comparar). */
export async function cirurgiasDoPrefixo(db: Db, prefixo: string) {
  const linhas = await db
    .select()
    .from(enfCirurgias)
    .where(like(enfCirurgias.paciente, `${prefixo}%`))
    .orderBy(enfCirurgias.id);
  return linhas;
}

export async function tentativasDe(db: Db, ids: number[]) {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(enfTentativas)
    .where(inArray(enfTentativas.cirurgiaId, ids))
    .orderBy(enfTentativas.id);
}

/** Define (ou apaga, com null) uma chave enf.* de settings. */
export async function definirConfigEnf(
  db: Db,
  chave: string,
  valor: string | null | undefined,
): Promise<void> {
  if (valor === undefined) {
    await db.execute(sql`DELETE FROM settings WHERE setting_key = ${chave}`);
    return;
  }
  await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${chave}, ${valor})
                       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
}
