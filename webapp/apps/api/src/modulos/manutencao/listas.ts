/**
 * Teto das listas que o PHP mostra inteiras (seg1-02, carga1-01; DM114):
 * calibrações, planos, checklists e rotas. No PHP o memory_limit derrubava só
 * o pedido (PDM122); no Node o heap esgotado derruba o processo e todos os
 * pedidos em andamento de todos os módulos (porte-documentos §20). Aqui a
 * lista para no primeiro dos dois tetos — de linhas e de bytes de texto (os
 * textos longos somados, com uma folga fixa por linha para as colunas curtas
 * e o JSON) — e a resposta avisa do corte. A conta é do banco (funções de
 * janela, uma consulta): nenhuma linha de fora do teto chega ao processo.
 *
 * E uma vaga por processo (sem a de pessoa: duas abas da mesma pessoa só
 * esperam na fila): poucas listas grandes montadas ao mesmo tempo.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import { Manutencao } from '@unificar/shared';
import { Lotado, Vagas } from '../../nucleo/documentos/carga';

const LG = Manutencao.LIMITES_GESTAO_MANUTENCAO;
const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;

type Executor = { execute: (q: SQL) => Promise<unknown> };

/** Folga fixa por linha: as colunas curtas (nomes, datas, números) e o JSON da resposta. */
export const FOLGA_LINHA = 512;

export interface Corte {
  ids: number[];
  total: number;
  cortada: boolean;
}

/**
 * As linhas que cabem nos tetos, na ordem da tela. `tabela`, `onde`, `ordem` e
 * `bytes` são SQL sobre a tabela sem apelido (as colunas qualificadas pelo nome
 * dela, como o Drizzle as escreve); `ordem` termina no id (desempate estável).
 */
export async function cortarLista(
  db: Executor,
  q: { tabela: SQL; onde: SQL; ordem: SQL; bytes: SQL },
  tetos: { linhas: number; bytes: number } = { linhas: LG.listaInteiraLinhas, bytes: LG.listaInteiraBytes },
): Promise<Corte> {
  const r = (await db.execute(sql`
    SELECT t.id AS id, t.total AS total FROM (
      SELECT id,
             ROW_NUMBER() OVER (ORDER BY ${q.ordem}) AS n,
             SUM(${q.bytes}) OVER (ORDER BY ${q.ordem} ROWS UNBOUNDED PRECEDING) AS acumulado,
             COUNT(*) OVER () AS total
        FROM ${q.tabela}
       WHERE ${q.onde}
    ) t
    WHERE t.n <= ${tetos.linhas} AND t.acumulado <= ${tetos.bytes}
    ORDER BY t.n`)) as [{ id: number; total: number | string }[]];
  const linhas = r[0];
  let total = linhas.length > 0 ? Number(linhas[0]!.total) : 0;
  if (linhas.length === 0) {
    // Nada coube (ou nada há): o total vem de uma contagem simples.
    const c = (await db.execute(sql`SELECT COUNT(*) AS n FROM ${q.tabela} WHERE ${q.onde}`)) as [
      { n: number | string }[],
    ];
    total = Number(c[0][0]?.n ?? 0);
  }
  return { ids: linhas.map((l) => Number(l.id)), total, cortada: linhas.length < total };
}

/**
 * carga2-03: o mesmo corte de `cortarLista` sobre uma consulta qualquer (com
 * junções): `consulta` é um SELECT sem ORDER BY, e `ordem` e `bytes` usam as
 * colunas dele pelo apelido `q`. Devolve as linhas que cabem, na ordem, e o
 * total sem o corte.
 */
export async function consultaCortada<T>(
  db: Executor,
  q: { consulta: SQL; ordem: SQL; bytes: SQL },
  tetos: { linhas: number; bytes: number } = { linhas: LG.listaInteiraLinhas, bytes: LG.listaInteiraBytes },
): Promise<{ linhas: T[]; total: number; cortada: boolean }> {
  const r = (await db.execute(sql`
    SELECT * FROM (
      SELECT q.*,
             ROW_NUMBER() OVER (ORDER BY ${q.ordem}) AS corte_n,
             SUM(${q.bytes}) OVER (ORDER BY ${q.ordem} ROWS UNBOUNDED PRECEDING) AS corte_acumulado,
             COUNT(*) OVER () AS corte_total
        FROM (${q.consulta}) q
    ) t
    WHERE t.corte_n <= ${tetos.linhas} AND t.corte_acumulado <= ${tetos.bytes}
    ORDER BY t.corte_n`)) as [Record<string, unknown>[]];
  const brutas = r[0];
  let total = brutas.length > 0 ? Number(brutas[0]!.corte_total) : 0;
  if (brutas.length === 0) {
    const c = (await db.execute(sql`SELECT COUNT(*) AS n FROM (${q.consulta}) q`)) as [
      { n: number | string }[],
    ];
    total = Number(c[0][0]?.n ?? 0);
  }
  const linhas = brutas.map((l) => {
    const { corte_n: _n, corte_acumulado: _a, corte_total: _t, ...resto } = l;
    return resto as T;
  });
  return { linhas, total, cortada: linhas.length < total };
}

/**
 * carga2-02/carga2-03: as leituras pesadas que não são listas da tela (o MTBF
 * do Indicadores, o relatório ANVISA): 2 ao mesmo tempo, fila de 32, espera
 * de 20 s; lotado, 503 com Retry-After. Sem vaga por pessoa: duas abas da
 * mesma pessoa só esperam a vez.
 */
const vagasDeLeituraPesada = new Vagas(2, 32, 20_000);

export class LeituraPesadaLotada extends Error {}

/**
 * Executa a leitura pesada numa vaga do processo; lotado, LeituraPesadaLotada.
 * Exportada para os testes tomarem as vagas (correção das correções, carga2-02).
 */
export async function comVagaDeLeituraPesada<T>(trabalho: () => Promise<T>): Promise<T> {
  let soltar: () => void;
  try {
    soltar = await vagasDeLeituraPesada.entrar();
  } catch (e) {
    if (e instanceof Lotado) throw new LeituraPesadaLotada();
    throw e;
  }
  try {
    return await trabalho();
  } finally {
    soltar();
  }
}

/** comVagaDeLeituraPesada com a resposta da lotação (503 e Retry-After). */
export async function leituraPesadaComVaga<T>(
  reply: FastifyReply,
  trabalho: () => Promise<T>,
): Promise<T | FastifyReply> {
  try {
    return await comVagaDeLeituraPesada(trabalho);
  } catch (e) {
    if (!(e instanceof LeituraPesadaLotada)) throw e;
    reply.header('retry-after', '10');
    return reply.code(503).send({ erro: 'ocupado', mensagem: G.leiturasLotadas });
  }
}

/** A ordem das linhas `ids` (a do corte) aplicada ao resultado já lido. */
export function naOrdem<T extends { id: number }>(ids: readonly number[], linhas: readonly T[]): T[] {
  const pos = new Map(ids.map((id, i) => [id, i]));
  return [...linhas].sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
}

/** Vagas das listas inteiras: 4 montadas ao mesmo tempo, fila de 32, espera de 15 s (depois, 503). */
const vagasDeLista = new Vagas(4, 32, 15_000);

export class ListaLotada extends Error {}

/** Executa a montagem da lista numa vaga do processo; lotado, ListaLotada (a rota responde 503). */
export async function comVagaDeLista<T>(trabalho: () => Promise<T>): Promise<T> {
  let soltar: () => void;
  try {
    soltar = await vagasDeLista.entrar();
  } catch (e) {
    if (e instanceof Lotado) throw new ListaLotada();
    throw e;
  }
  try {
    return await trabalho();
  } finally {
    soltar();
  }
}

/** comVagaDeLista com a resposta da lotação (503 e Retry-After, como as vagas pesadas). */
export async function listaComVaga<T>(
  reply: FastifyReply,
  trabalho: () => Promise<T>,
): Promise<T | FastifyReply> {
  try {
    return await comVagaDeLista(trabalho);
  } catch (e) {
    if (!(e instanceof ListaLotada)) throw e;
    reply.header('retry-after', '10');
    return reply.code(503).send({ erro: 'ocupado', mensagem: G.listasLotadas });
  }
}
