/**
 * Vagas das leituras pesadas do RH, parte (b) — revisão 1, carga1-02
 * (docs/porte-rh.md XR126): o painel de vacinas (todos os ativos × todos os
 * registros, avaliados na memória) e a escala mensal sem setor (todos os
 * ativos e afastados com os plantões do mês). No PHP, o `memory_limit`
 * derruba só aquele pedido (PDR122); no Node, esgotar o heap derruba o
 * processo de todos os módulos — com 9 000 ativos, cerca de 25 painéis ao
 * mesmo tempo bastavam. Pela regra do §8 da migração (todo limite que no PHP
 * derruba só o pedido vira teto explícito), elas entram em vagas do
 * processo: VAGAS ao mesmo tempo, fila de NA_FILA esperando até ESPERA_MS;
 * lotado, 503 com Retry-After. Sem vaga por pessoa: duas abas da mesma pessoa
 * só esperam a vez (o padrão das leituras pesadas da Manutenção).
 */
import type { FastifyReply } from 'fastify';
import { RH } from '@unificar/shared';
import { Lotado, Vagas } from '../../nucleo/documentos/carga';

/** As leituras pesadas que correm ao mesmo tempo no processo. */
export const VAGAS_LEITURA_PESADA_RH = 4;
/** Quantas esperam a vez; além disso, 503 na hora. */
export const NA_FILA_LEITURA_PESADA_RH = 16;
/** Quanto uma espera dura antes do 503. */
export const ESPERA_MS_LEITURA_PESADA_RH = 20_000;

const vagas = new Vagas(VAGAS_LEITURA_PESADA_RH, NA_FILA_LEITURA_PESADA_RH, ESPERA_MS_LEITURA_PESADA_RH);

export class LeituraPesadaRhLotada extends Error {}

/**
 * Executa a leitura numa vaga; lotado, LeituraPesadaRhLotada. Exportada para
 * os testes ocuparem as vagas.
 */
export async function comVagaDeLeituraPesadaRh<T>(trabalho: () => Promise<T>): Promise<T> {
  let soltar: () => void;
  try {
    soltar = await vagas.entrar();
  } catch (e) {
    if (e instanceof Lotado) throw new LeituraPesadaRhLotada();
    throw e;
  }
  try {
    return await trabalho();
  } finally {
    soltar();
  }
}

/** comVagaDeLeituraPesadaRh com a resposta da lotação (503 e Retry-After). */
export async function leituraPesadaRh<T>(
  reply: FastifyReply,
  trabalho: () => Promise<T>,
): Promise<T | FastifyReply> {
  try {
    return await comVagaDeLeituraPesadaRh(trabalho);
  } catch (e) {
    if (!(e instanceof LeituraPesadaRhLotada)) throw e;
    reply.header('retry-after', '10');
    return reply.code(503).send({ erro: 'ocupado', mensagem: RH.MENSAGENS_RH_B.leiturasLotadas });
  }
}
