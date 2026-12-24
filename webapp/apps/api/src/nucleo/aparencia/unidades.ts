/**
 * Identidade por unidade (docs/porte-aparencia.md AP3, AP60, AP61;
 * Branding::unitOverrides/saveUnit e o cartão da Aparência): as 7 chaves
 * `brand.unit.<id>.<chave>` sobrepõem o portal só com mais de uma unidade
 * ativa. O cartão grava 3 delas (nome, primária, destaque); vazio grava NULL
 * ("herda do portal").
 *
 * Divergência: unidade que não está ativa em `doc_hospitals` é recusada com
 * 404 "Unidade inválida." (XA12; o PHP gravava chaves órfãs, PDA7). Regra de
 * negócio mantida para o dono: a sobreposição só alcança a unidade da
 * sessão, que o login sempre põe na padrão (PDA9); o logo por unidade não tem
 * tela (PDA8).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Aparencia } from '@unificar/shared';
import type { Config } from '../../config';
import { tabelaAusente } from '../errosBanco';
import { FILTROS, gravarChave } from './gravacao';
import { lerMarca, multiUnidade, sobreposicaoDaUnidade, type Tx } from './marca';

const A = Aparencia;

/** As unidades ativas por nome (o cartão do PHP): id e nome, nada mais (AP66). */
export async function unidadesAtivas(db: Db): Promise<{ id: number; nome: string }[]> {
  try {
    const [linhas] = (await db.execute(
      sql`SELECT id, name FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1 ORDER BY name`,
    )) as unknown as [{ id: number; name: string }[]];
    return linhas.map((l) => ({ id: Number(l.id), nome: l.name }));
  } catch (erro) {
    if (tabelaAusente(erro)) return [];
    throw erro;
  }
}

/** GET /aparencia/unidades (AP60): vazia com uma unidade só; os valores do portal para os placeholders. */
export async function listaDeUnidades(db: Db): Promise<Aparencia.ListaUnidades> {
  const { valores, gravadas } = await lerMarca(db, null);
  const portal = { name: valores.name, primary: valores.primary, accent: valores.accent };
  if (!(await multiUnidade(db))) return { unidades: [], portal };
  const unidades = (await unidadesAtivas(db)).map((u) => {
    const sobre = sobreposicaoDaUnidade(gravadas, u.id);
    return {
      id: u.id,
      nome: u.nome,
      personalizacoes: Object.keys(sobre).length,
      name: sobre.name ?? '',
      primary: sobre.primary ?? '',
      accent: sobre.accent ?? '',
    };
  });
  return { unidades, portal };
}

/** A unidade está ativa? (XA12) */
export async function unidadeAtiva(db: Db, id: number): Promise<boolean> {
  try {
    const [linhas] = (await db.execute(
      sql`SELECT id FROM doc_hospitals WHERE id = ${id} AND deleted_at IS NULL AND is_active = 1 LIMIT 1`,
    )) as unknown as [{ id: number }[]];
    return linhas.length > 0;
  } catch (erro) {
    if (tabelaAusente(erro)) return false;
    throw erro;
  }
}

/**
 * Branding::saveUnit (AP61): cada chave das 7 presente no pedido, validada
 * contra a sobreposição atual da unidade; vazio → NULL.
 */
export async function salvarUnidade(
  tx: Tx,
  config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>,
  id: number,
  entrada: Readonly<Partial<Record<string, string>>>,
): Promise<void> {
  const { gravadas } = await lerMarca(tx, null);
  const atual = sobreposicaoDaUnidade(gravadas, id);
  for (const k of A.CHAVES_POR_UNIDADE) {
    const bruto = entrada[k];
    if (bruto === undefined) continue;
    const v = A.normalizarCampo(k, bruto, atual[k] ?? '', FILTROS);
    await gravarChave(tx, config, `${A.SETTINGS_MARCA.prefixoUnidade}${id}.${k}`, v === '' ? null : v);
  }
}
