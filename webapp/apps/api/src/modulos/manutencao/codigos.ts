/**
 * Código de identificação do equipamento no banco (docs/porte-manutencao.md
 * MA41–MA46; M/lib/asset_code.php): gerar um código único (primeiro dígito
 * de 1 a 9, gerador criptográfico), garantir o código de um equipamento
 * (UPDATE condicionado ao vazio, repetindo na colisão da chave única),
 * atribuir em lote com teto e gravar com um código novo repetindo quando a
 * chave única recusar.
 *
 * Nenhum GET chama isto (XM1, DM6): só os POST explícitos e a rotina.
 * Nenhuma auditoria (o PHP não audita códigos, MA98). O log leva só ids.
 */
import { randomInt } from 'node:crypto';
import { and, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { manEquipment, type Db } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { chaveDuplicada } from './comum';

const { LIMITES_MANUTENCAO: L, MENSAGENS_MANUTENCAO: M, codigoValido, comDigitoVerificador } = Manutencao;

/** A chave única do código (migração 007). */
export const CHAVE_DO_CODIGO = 'uk_man_equipment_asset_code';

export class CodigoNaoGerado extends Error {
  constructor() {
    super(M.codigoUnicoFalhou);
  }
}

const semCodigo = () => or(isNull(manEquipment.assetCode), eq(manEquipment.assetCode, ''));

/** man_asset_code_exists(): algum equipamento (de qualquer unidade) tem este código? */
export async function codigoExiste(db: Db, digitos: string, excetoId = 0): Promise<boolean> {
  const [r] = await db
    .select({ id: manEquipment.id })
    .from(manEquipment)
    .where(and(eq(manEquipment.assetCode, digitos), ne(manEquipment.id, excetoId)))
    .limit(1);
  return Boolean(r);
}

/** Onze dígitos aleatórios, o primeiro de 1 a 9, mais o DV (crypto.randomInt). */
export function sortearCodigo(): string {
  let onze = String(randomInt(1, 10));
  for (let i = 1; i < 11; i++) onze += String(randomInt(0, 10));
  return comDigitoVerificador(onze);
}

/** man_asset_code_generate(): um código que não exista no banco (até 50 tentativas). */
export async function gerarCodigo(db: Db): Promise<string> {
  for (let i = 0; i < L.tentativasGerarCodigo; i++) {
    const codigo = sortearCodigo();
    if (!(await codigoExiste(db, codigo))) return codigo;
  }
  throw new CodigoNaoGerado();
}

/**
 * man_asset_code_ensure(): o código atual se válido; senão grava um novo
 * onde ainda está vazio, repetindo na colisão (até 5); se outra requisição
 * preencheu antes, devolve o gravado. Um código inválido NÃO vazio já
 * gravado não é trocado (o UPDATE não pega) e é o que volta (MA42).
 * null = equipamento inexistente.
 */
export async function garantirCodigo(db: Db, id: number): Promise<string | null> {
  const ler = async () => {
    const [r] = await db
      .select({ codigo: manEquipment.assetCode })
      .from(manEquipment)
      .where(eq(manEquipment.id, id))
      .limit(1);
    return r;
  };
  const atual = await ler();
  if (!atual) return null;
  if (atual.codigo !== null && codigoValido(atual.codigo)) return atual.codigo;
  for (let i = 0; i < L.tentativasChaveUnicaCodigo; i++) {
    const codigo = await gerarCodigo(db);
    let afetadas: number;
    try {
      const [r] = await db
        .update(manEquipment)
        .set({ assetCode: codigo })
        .where(and(eq(manEquipment.id, id), semCodigo()));
      afetadas = r.affectedRows;
    } catch (e) {
      if (chaveDuplicada(e, CHAVE_DO_CODIGO) || chaveDuplicada(e, 'asset_code')) continue;
      throw e;
    }
    if (afetadas > 0) return codigo;
    const gravado = await ler();
    if (gravado?.codigo) return gravado.codigo;
  }
  throw new CodigoNaoGerado();
}

/** man_asset_code_missing_count(): quantos equipamentos (de todas as unidades) estão sem código. */
export async function contarSemCodigo(db: Db): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(manEquipment)
    .where(semCodigo());
  return r?.n ?? 0;
}

/**
 * man_asset_code_ensure_all($limite): até `limite` equipamentos sem código,
 * em ordem de id; a falha de um não para os outros (só o id no log).
 * Devolve quantos receberam.
 */
export async function atribuirEmLote(
  db: Db,
  limite: number,
  aoFalhar: (id: number) => void = () => {},
): Promise<number> {
  const ids = await db
    .select({ id: manEquipment.id })
    .from(manEquipment)
    .where(semCodigo())
    .orderBy(manEquipment.id)
    .limit(Math.max(1, Math.trunc(limite)));
  let n = 0;
  for (const { id } of ids) {
    try {
      if ((await garantirCodigo(db, id)) !== null) n++;
    } catch {
      aoFalhar(id);
    }
  }
  return n;
}

/**
 * man_asset_code_with_new_code(): executa `inserir(codigo)` com um código
 * novo, repetindo com outro quando a chave única DO CÓDIGO recusar (até 5);
 * outra violação sobe (MA46).
 */
export async function comCodigoNovo<T>(db: Db, inserir: (codigo: string) => Promise<T>): Promise<T> {
  let ultimo: unknown = null;
  for (let i = 0; i < L.tentativasChaveUnicaCodigo; i++) {
    const codigo = await gerarCodigo(db);
    try {
      return await inserir(codigo);
    } catch (e) {
      if (!(chaveDuplicada(e, CHAVE_DO_CODIGO) || chaveDuplicada(e, 'asset_code'))) throw e;
      ultimo = e;
    }
  }
  throw ultimo instanceof Error ? ultimo : new CodigoNaoGerado();
}
