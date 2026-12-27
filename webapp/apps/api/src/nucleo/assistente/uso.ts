/**
 * Custo, teto e registro do Assistente (core/src/Assistente.php:114-152,
 * 204-213, 331-363; docs/porte-meu-espaco.md MS127–MS131; DMS8, XMS11,
 * XMS13).
 *
 * O registro (ia_uso) guarda contagens — função, modelo, tokens, custo em
 * milésimos de centavo, caracteres enviados, ok, ms — e, no erro, só a
 * categoria fixa (os textos do PHP sem a parte variável que a API devolve).
 * O texto enviado e a resposta NUNCA entram aqui (MS125).
 *
 * O teto mensal (XMS13, PDMS9): o PHP confere o saldo e só grava o custo na
 * volta da chamada — N chamadas simultâneas passam todas pela conferência
 * com o mesmo saldo e estouram o teto. No app, a conferência e a reserva são
 * atômicas: GET_LOCK('unificar:ia-teto:<banco>', 5) numa conexão própria do
 * pool, soma do mês, e, cabendo, uma linha de RESERVA com o custo MÁXIMO da
 * chamada (entrada pelos bytes UTF-8 do sistema e do texto + max_tokens de
 * saída, ok = 0, erro "Em andamento"); a trava sai antes da chamada. "Cabendo"
 * quer dizer que o saldo exato do mês (teto × 1000 − gasto, em milésimos de
 * centavo) cobre a reserva inteira (revisão 1, carga1-06): o PHP só recusava
 * com saldo ≤ 0, e N chamadas grandes com pouco saldo passavam do teto. Na volta, a linha recebe o
 * custo real — também na resposta 200 sem texto, que é cobrada (revisão 2,
 * seg2-02) —, a reserva inteira quando não se sabe se houve cobrança (tempo
 * esgotado, conexão caída) ou a estimativa do PHP quando a API recusou com
 * status. Uma queda no
 * meio deixa a reserva: o teto fica conservador, nunca estourado. Sem a
 * trava em 5 s, recusa com o texto do teto.
 */
import { sql } from 'drizzle-orm';
import { Meu, Nucleo } from '@unificar/shared';
import type { Banco, Db } from '@unificar/db';
import { agoraSaoPaulo } from '../datas';

/** Base do nome da trava; o nome completo leva o banco (Nucleo.SQL_NOME_DA_TRAVA). */
export const TRAVA_TETO_IA = 'unificar:ia-teto';
/** Segundos de espera pela trava antes de recusar. */
export const ESPERA_DA_TRAVA_S = 5;
/** O erro da linha de reserva enquanto a chamada está no ar. */
export const ERRO_EM_ANDAMENTO = 'Em andamento';

/** date('Y-m-01 00:00:00') no fuso do PHP (America/Sao_Paulo). */
export function inicioDoMes(agora: Date = new Date()): string {
  return `${agoraSaoPaulo(agora).slice(0, 7)}-01 00:00:00`;
}

type Consulta = (sqlTexto: string, params?: unknown[]) => Promise<unknown>;

async function gastoPela(q: Consulta, desde: string): Promise<number> {
  const [linhas] = (await q('SELECT COALESCE(SUM(milicentavos), 0) AS t FROM ia_uso WHERE created_at >= ?', [
    desde,
  ])) as [{ t: number | string }[]];
  return Number(linhas[0]?.t ?? 0);
}

/** Assistente::gastoDoMes: soma de milicentavos do mês, SEM filtrar ok (MS128). */
export async function gastoDoMes(db: Db, agora: Date = new Date()): Promise<number> {
  const r = (await db.execute(
    sql`SELECT COALESCE(SUM(milicentavos), 0) AS t FROM ia_uso WHERE created_at >= ${inicioDoMes(agora)}`,
  )) as unknown as [{ t: number | string }[]];
  return Number(r[0][0]?.t ?? 0);
}

/** Saldo em centavos para a tela ("Resta US$ X no mês"); null = sem teto. */
export async function saldoParaTela(db: Db, tetoCentavos: number): Promise<number | null> {
  if (tetoCentavos <= 0) return null;
  return Meu.saldoCentavos(tetoCentavos, await gastoDoMes(db));
}

/** Assistente::resumoDoMes (MS131). */
export async function resumoDoMes(db: Db, agora: Date = new Date()): Promise<Meu.ResumoDoMes> {
  const r = (await db.execute(
    sql`SELECT COUNT(*) AS chamadas, COALESCE(SUM(milicentavos), 0) AS mili,
               COALESCE(SUM(tokens_in), 0) AS tin, COALESCE(SUM(tokens_out), 0) AS tout,
               COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0) AS falhas
          FROM ia_uso WHERE created_at >= ${inicioDoMes(agora)}`,
  )) as unknown as [
    {
      chamadas: number;
      mili: string | number;
      tin: string | number;
      tout: string | number;
      falhas: string | number;
    }[],
  ];
  const l = r[0][0];
  return {
    chamadas: Number(l?.chamadas ?? 0),
    centavos: Math.floor(Number(l?.mili ?? 0) / 1000),
    tokens: Number(l?.tin ?? 0) + Number(l?.tout ?? 0),
    falhas: Number(l?.falhas ?? 0),
  };
}

export interface LinhaDeUso {
  userId: number | null;
  funcao: string;
  modelo: string;
  tokensIn: number;
  tokensOut: number;
  milicentavos: number;
  chars: number;
  ok: boolean;
  /** Categoria fixa (XMS11) ou null. */
  erro: string | null;
  ms: number;
}

function valores(l: LinhaDeUso): unknown[] {
  return [
    l.userId,
    Array.from(l.funcao).slice(0, 40).join(''),
    Array.from(l.modelo).slice(0, 60).join(''),
    Math.max(0, Math.trunc(l.tokensIn)),
    Math.max(0, Math.trunc(l.tokensOut)),
    Math.max(0, Math.trunc(l.milicentavos)),
    Math.max(0, Math.trunc(l.chars)),
    l.ok ? 1 : 0,
    l.erro === null || l.erro === '' ? null : Array.from(l.erro).slice(0, 255).join(''),
    Math.max(0, Math.trunc(l.ms)),
  ];
}

const INSERIR =
  'INSERT INTO ia_uso (user_id, funcao, modelo, tokens_in, tokens_out, milicentavos, chars_enviados, ok, erro, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/** Assistente::registrar: uma linha (uma recusa antes de sair grava custo 0, como o PHP). */
export async function registrarUso(banco: Banco, l: LinhaDeUso): Promise<number> {
  const [r] = (await banco.pool.query(INSERIR, valores(l))) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

/** A linha de reserva recebe o resultado da chamada (custo real ou estimativa). */
export async function fecharUso(
  banco: Banco,
  id: number,
  l: Omit<LinhaDeUso, 'userId' | 'funcao' | 'modelo' | 'chars'>,
) {
  await banco.pool.query(
    'UPDATE ia_uso SET tokens_in = ?, tokens_out = ?, milicentavos = ?, ok = ?, erro = ?, ms = ? WHERE id = ?',
    [
      Math.max(0, Math.trunc(l.tokensIn)),
      Math.max(0, Math.trunc(l.tokensOut)),
      Math.max(0, Math.trunc(l.milicentavos)),
      l.ok ? 1 : 0,
      l.erro === null || l.erro === '' ? null : Array.from(l.erro).slice(0, 255).join(''),
      Math.max(0, Math.trunc(l.ms)),
      id,
    ],
  );
}

export type ResultadoDaReserva = { reservado: true; id: number } | { reservado: false; id: number };

/**
 * Confere o teto e reserva o custo máximo de uma chamada, atomicamente
 * (DMS8). Sem teto (0), só grava a reserva. Recusada (saldo ≤ 0, saldo que
 * não cobre a reserva — carga1-06 — ou trava ocupada), grava a recusa com
 * custo 0 e o texto do teto, como o PHP.
 */
export async function reservarChamada(
  banco: Banco,
  args: {
    tetoCentavos: number;
    reserva: LinhaDeUso;
    agora?: Date;
  },
): Promise<ResultadoDaReserva> {
  const conexao = await banco.pool.getConnection();
  const q: Consulta = (s, p) => conexao.query(s, p);
  try {
    if (args.tetoCentavos <= 0) {
      const [r] = (await q(INSERIR, valores(args.reserva))) as [{ insertId: number }];
      return { reservado: true, id: Number(r.insertId) };
    }
    const [trava] = (await q(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, ${ESPERA_DA_TRAVA_S}) AS ok`, [
      TRAVA_TETO_IA,
    ])) as [{ ok: number | null }[]];
    const recusa: LinhaDeUso = {
      ...args.reserva,
      tokensIn: 0,
      tokensOut: 0,
      milicentavos: 0,
      ok: false,
      erro: Meu.ERROS_ASSISTENTE.teto,
    };
    if (Number(trava[0]?.ok) !== 1) {
      const [r] = (await q(INSERIR, valores(recusa))) as [{ insertId: number }];
      return { reservado: false, id: Number(r.insertId) };
    }
    try {
      const gasto = await gastoPela(q, inicioDoMes(args.agora));
      const saldoExato = args.tetoCentavos * 1000 - gasto;
      if (Meu.saldoCentavos(args.tetoCentavos, gasto) <= 0 || saldoExato < args.reserva.milicentavos) {
        const [r] = (await q(INSERIR, valores(recusa))) as [{ insertId: number }];
        return { reservado: false, id: Number(r.insertId) };
      }
      const [r] = (await q(INSERIR, valores(args.reserva))) as [{ insertId: number }];
      return { reservado: true, id: Number(r.insertId) };
    } finally {
      await q(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_TETO_IA]);
    }
  } finally {
    conexao.release();
  }
}
