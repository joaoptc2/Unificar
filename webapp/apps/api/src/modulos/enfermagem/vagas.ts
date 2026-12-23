/**
 * Vagas dos cálculos da vigilância — XE20 (docs/porte-enfermagem.md, §3.5 e
 * §15.6). O painel, a lista com filtro calculado (status, alerta, retorno) e
 * o relatório carregam milhares de cirurgias e tentativas na memória para
 * derivar status e alerta na hora (§2, B). O Node é um processo só, com
 * 512 MB de heap para todos os módulos: sem teto, 10 painéis e 10 relatórios
 * ao mesmo tempo passaram desses 512 MB; com 2 vagas, ficaram em 204 MB, no
 * mesmo tempo total. Como o cálculo usa a CPU do mesmo processo, rodar mais
 * de dois juntos não termina antes; só gasta memória.
 *
 * As vagas são as dos Documentos (`Vagas`, carga-01): CALCULOS_SIMULTANEOS
 * por processo, os outros esperam na fila (até CALCULOS_NA_FILA, no máximo
 * CALCULOS_ESPERA_MS cada); lotada ou demorada demais, a rota responde 503.
 */
import { Enfermagem } from '@unificar/shared';
import { Lotado, Vagas, type Liberar } from '../../nucleo/documentos/carga';

const E = Enfermagem;

/** Uma por processo (o app é um por processo). Os testes trocam `vagas` por outra e devolvem. */
export const calculos: { vagas: Vagas } = {
  vagas: new Vagas(E.CALCULOS_SIMULTANEOS, E.CALCULOS_NA_FILA, E.CALCULOS_ESPERA_MS),
};

/** Roda `fn` numa vaga; sem vaga (fila cheia ou espera demais) → `null`, e a rota responde 503. */
export async function comVaga<T>(fn: () => Promise<T>): Promise<{ valor: T } | null> {
  let liberar: Liberar;
  try {
    liberar = await calculos.vagas.entrar();
  } catch (e) {
    if (e instanceof Lotado) return null;
    throw e;
  }
  try {
    return { valor: await fn() };
  } finally {
    liberar();
  }
}
