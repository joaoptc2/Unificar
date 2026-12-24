/**
 * Espião do banco para os testes (correção das correções da Manutenção,
 * docs/porte-manutencao.md §18.19): o que um pedido de fato pede e recebe do
 * banco, para pegar a volta de uma coluna longa à consulta mesmo quando a
 * resposta sai igual (o contrato Zod joga fora o campo a mais e o corte é
 * feito também no JS).
 *
 *  - `consultas`: o texto de cada consulta mandada pelas conexões do pool
 *    (query e execute do mysql2), na ordem;
 *  - `bytesLidos`: os bytes que chegaram do banco pelos sockets dessas
 *    conexões desde que o espião começou — as linhas que o processo leu,
 *    inteiras, antes de qualquer corte.
 *
 * Um espião por vez; o protótipo da conexão do mysql2 ganha um invólucro só
 * na primeira vez (fica no processo do arquivo de teste, inerte sem espião).
 */
import type { Banco } from '@unificar/db';

interface ConexaoComSocket {
  stream?: { bytesRead?: number };
}

interface Espiao {
  consultas: string[];
  vistas: Map<ConexaoComSocket, number>;
}

let ativo: Espiao | null = null;
const MARCA = Symbol.for('unificar.espiaoDoBanco');

function textoDaConsulta(a: unknown): string {
  if (typeof a === 'string') return a;
  if (a && typeof a === 'object' && 'sql' in a && typeof a.sql === 'string') return a.sql;
  return '';
}

async function instalar(banco: Banco): Promise<void> {
  const c = await banco.pool.getConnection();
  const proto = Object.getPrototypeOf((c as unknown as { connection: object }).connection) as Record<
    string | symbol,
    unknown
  >;
  c.release();
  for (const nome of ['query', 'execute']) {
    let p = proto;
    while (p && !Object.prototype.hasOwnProperty.call(p, nome)) p = Object.getPrototypeOf(p) as typeof p;
    if (!p) throw new Error(`mysql2 sem ${nome}`);
    const original = p[nome] as ((...a: unknown[]) => unknown) & { [MARCA]?: true };
    if (original[MARCA]) continue;
    const envolvido = function (this: ConexaoComSocket, ...a: unknown[]) {
      if (ativo) {
        ativo.consultas.push(textoDaConsulta(a[0]));
        // Os bytes do socket ANTES desta consulta: a resposta chega depois, de forma assíncrona.
        if (!ativo.vistas.has(this)) ativo.vistas.set(this, this.stream?.bytesRead ?? 0);
      }
      return original.apply(this, a);
    } as typeof original;
    envolvido[MARCA] = true;
    p[nome] = envolvido;
  }
}

export interface Medida<T> {
  resultado: T;
  /** O texto de cada consulta, na ordem. */
  consultas: string[];
  /** Bytes que chegaram do banco durante `fn`. */
  bytesLidos: number;
}

/** Roda `fn` com o espião ligado e devolve o que foi pedido e lido do banco. */
export async function espiarBanco<T>(banco: Banco, fn: () => Promise<T>): Promise<Medida<T>> {
  await instalar(banco);
  if (ativo) throw new Error('espiarBanco já está ligado');
  const e: Espiao = { consultas: [], vistas: new Map() };
  ativo = e;
  try {
    const resultado = await fn();
    let bytesLidos = 0;
    for (const [conexao, antes] of e.vistas) bytesLidos += (conexao.stream?.bytesRead ?? antes) - antes;
    return { resultado, consultas: e.consultas, bytesLidos };
  } finally {
    ativo = null;
  }
}
