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
 *
 * Revisão, rodada 1 (carga1-03), duas barreiras a mais:
 *  - por pessoa: cada pessoa tem um cálculo por vez e até
 *    CALCULOS_POR_PESSOA_NA_FILA esperando a vez dela, ANTES da fila do
 *    processo — uma sessão que dispara dezenas de relatórios não ocupa as
 *    vagas e a fila de todo mundo (antes, 40 pedidos abandonados de uma
 *    pessoa deixavam o painel das outras com 503 ou ~30 s de espera);
 *  - desistência: quem fecha a conexão enquanto espera sai sem calcular; a
 *    posição na fila do processo só é devolvida quando a vez chega (a classe
 *    dos Documentos não tira ninguém do meio da fila), e até lá a vaga da
 *    pessoa também fica presa — abrir e fechar pedidos não enche a fila de
 *    todos.
 */
import { Enfermagem } from '@unificar/shared';
import { Lotado, Vagas, umaVez, type Liberar, type RespostaObservada } from '../../nucleo/documentos/carga';

const E = Enfermagem;

/** A fila de cada pessoa: `vagas` cálculos dela ao mesmo tempo, os outros esperam a vez. */
export class VagasPorPessoa {
  private readonly filas = new Map<number, Vagas>();

  constructor(
    private readonly vagas: number,
    private readonly naFila: number,
    private readonly esperaMs: number,
  ) {}

  /** Entra (ou espera a vez); sem lugar na fila da pessoa, ou espera demais → Lotado. */
  async entrar(pessoa: number): Promise<Liberar> {
    let fila = this.filas.get(pessoa);
    if (!fila) {
      fila = new Vagas(this.vagas, this.naFila, this.esperaMs);
      this.filas.set(pessoa, fila);
    }
    const dela = fila;
    let liberar: Liberar;
    try {
      liberar = await dela.entrar();
    } catch (e) {
      this.esquecerSeVazia(pessoa, dela);
      throw e;
    }
    return umaVez(() => {
      liberar();
      this.esquecerSeVazia(pessoa, dela);
    });
  }

  /** Quantas pessoas têm cálculo em andamento ou esperando (para o log). */
  pessoas(): number {
    return this.filas.size;
  }

  private esquecerSeVazia(pessoa: number, fila: Vagas): void {
    const e = fila.estado();
    if (e.ocupadas === 0 && e.naFila === 0 && this.filas.get(pessoa) === fila) this.filas.delete(pessoa);
  }
}

/** Uma por processo (o app é um por processo). Os testes trocam as duas por outras e devolvem. */
export const calculos: { vagas: Vagas; porPessoa: VagasPorPessoa } = {
  vagas: new Vagas(E.CALCULOS_SIMULTANEOS, E.CALCULOS_NA_FILA, E.CALCULOS_ESPERA_MS),
  porPessoa: new VagasPorPessoa(1, E.CALCULOS_POR_PESSOA_NA_FILA, E.CALCULOS_ESPERA_MS),
};

/** Por que o cálculo não rodou: sem vaga (no processo ou na fila da pessoa) ou a conexão fechou na espera. */
export type RecusaDaVaga = 'lotado' | 'desistiu';

export interface PedidoDeCalculo {
  /** Quem pede (users.id): a fila da pessoa. */
  pessoa: number;
  /** A resposta do Node (reply.raw): fechada antes de terminar = a pessoa desistiu. */
  resposta?: RespostaObservada;
}

/** A conexão fechou sem a resposta ter saído inteira? */
function fechada(r: RespostaObservada | undefined): boolean {
  return Boolean(r && r.destroyed && !r.writableFinished);
}

/** Resolve com 'desistiu' quando a conexão fechar antes de a resposta sair (nunca, sem resposta). */
function quandoDesistir(r: RespostaObservada | undefined): Promise<'desistiu'> {
  if (!r) return new Promise<never>(() => undefined);
  if (fechada(r)) return Promise.resolve('desistiu');
  return new Promise((resolver) => {
    r.once('close', () => {
      if (!r.writableFinished) resolver('desistiu');
    });
  });
}

/** Espera a vaga, ou a desistência, o que vier primeiro. */
async function vagaOuDesistencia(
  entrada: Promise<Liberar>,
  desistiu: Promise<'desistiu'>,
): Promise<Liberar | RecusaDaVaga> {
  return Promise.race([
    entrada.catch((e: unknown) => {
      if (e instanceof Lotado) return 'lotado' as const;
      throw e;
    }),
    desistiu,
  ]);
}

/**
 * Roda `fn` numa vaga: primeiro a da pessoa, depois a do processo. Sem vaga
 * (fila cheia ou espera demais) → { recusa: 'lotado' } e a rota responde 503;
 * a conexão fechou na espera → { recusa: 'desistiu' }, sem calcular.
 */
export async function comVaga<T>(
  pedido: PedidoDeCalculo,
  fn: () => Promise<T>,
): Promise<{ valor: T } | { recusa: RecusaDaVaga }> {
  const desistiu = quandoDesistir(pedido.resposta);
  const entradaPessoal = calculos.porPessoa.entrar(pedido.pessoa);
  const pessoal = await vagaOuDesistencia(entradaPessoal, desistiu);
  if (pessoal === 'desistiu') {
    // A vez da pessoa chega depois (ou a espera acaba): solta sem calcular.
    entradaPessoal.then(
      (l) => l(),
      () => undefined,
    );
    return { recusa: 'desistiu' };
  }
  if (pessoal === 'lotado') return { recusa: 'lotado' };

  const entradaGeral = calculos.vagas.entrar();
  let geral: Liberar | RecusaDaVaga;
  try {
    geral = await vagaOuDesistencia(entradaGeral, desistiu);
  } catch (e) {
    pessoal();
    throw e;
  }
  if (geral === 'desistiu') {
    // A posição na fila do processo só sai quando a vez chega: até lá, a
    // vaga da pessoa também fica presa.
    entradaGeral.then(
      (l) => {
        l();
        pessoal();
      },
      () => pessoal(),
    );
    return { recusa: 'desistiu' };
  }
  if (geral === 'lotado') {
    pessoal();
    return { recusa: 'lotado' };
  }
  try {
    // Desistiu no mesmo instante em que a vaga chegou: não calcula para ninguém.
    if (fechada(pedido.resposta)) return { recusa: 'desistiu' };
    return { valor: await fn() };
  } finally {
    geral();
    pessoal();
  }
}

/**
 * Uma leitura por vez (seg2-01): quem pede enquanto uma leitura está em curso
 * espera a próxima, que começa quando ela termina e serve a todos os que
 * chegaram nesse meio-tempo. Cada pedido recebe dados lidos depois da sua
 * chegada (a tela que acabou de gravar vê a gravação), e 32 aberturas juntas
 * fazem no máximo duas leituras em vez de 32. Falha da leitura vai para quem
 * esperava por ela; a seguinte começa do zero.
 */
export function umaLeituraPorVez<T>(ler: () => Promise<T>): () => Promise<T> {
  let emCurso: Promise<T> | null = null;
  let seguinte: Promise<T> | null = null;
  const iniciar = (): Promise<T> => {
    const p: Promise<T> = ler().finally(() => {
      if (emCurso === p) emCurso = null;
    });
    emCurso = p;
    return p;
  };
  return () => {
    if (emCurso === null) return iniciar();
    if (seguinte === null) {
      seguinte = emCurso
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => {
          seguinte = null;
          return iniciar();
        });
    }
    return seguinte;
  };
}
