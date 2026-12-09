/**
 * Proteções de carga das páginas pesadas de documento (o papel, a cópia
 * pública, o editor e o PDF) — achados seg-03, seg-04 e pdf-03 da
 * verificação do piloto.
 *
 * O PHP-FPM atende cada pedido num processo isolado; aqui um processo só
 * atende todo mundo, e sanitizar 8–16 MB de documento custa ~1 s de laço de
 * eventos e algumas centenas de MB de heap. Sem proteção, 20 pedidos
 * anônimos simultâneos à cópia pública de um documento grande esgotavam o
 * heap de 512 MB da unit, e um único IP, dentro do teto de requisições,
 * deixava a API lenta para todos. Três barreiras:
 *
 *  1. CacheDeSanitizados — o conteúdo sanitizado fica em memória (LRU com
 *     teto em bytes), com a chave da versão (documento, versão, updated_at,
 *     tamanho): cada versão é sanitizada UMA vez, e pedidos simultâneos da
 *     mesma versão esperam a mesma sanitização (sem trabalho repetido);
 *  2. Vagas — semáforo com fila curta e espera máxima para os documentos
 *     grandes: no máximo N montados ao mesmo tempo (a resposta inteira na
 *     memória), o resto espera ou recebe 503 com Retry-After;
 *  3. PorChave — teto por pessoa (ou por IP, na cópia pública): ninguém
 *     ocupa sozinho as vagas de todos.
 */

import type { Config } from '../../config';

/** Erro de lotação: a rota responde 503 com Retry-After. */
export class Lotado extends Error {
  constructor(readonly motivo: 'vagas' | 'pessoa') {
    super(`lotado: ${motivo}`);
  }
}

export type Liberar = () => void;

/** Libera uma vez só, por mais que seja chamada (fim da resposta, erro, conexão fechada). */
export function umaVez(f: Liberar): Liberar {
  let feito = false;
  return () => {
    if (feito) return;
    feito = true;
    f();
  };
}

export class Vagas {
  private ativos = 0;
  private readonly fila: { liberar: () => void; desistir: () => void }[] = [];

  constructor(
    private readonly vagas: number,
    private readonly filaMax: number,
    private readonly esperaMaxMs: number,
  ) {}

  estado(): { ocupadas: number; naFila: number } {
    return { ocupadas: this.ativos, naFila: this.fila.length };
  }

  /** Entra (ou espera na fila); a vaga é devolvida pela função retornada. */
  async entrar(): Promise<Liberar> {
    if (this.ativos < this.vagas) {
      this.ativos++;
      return umaVez(() => this.soltar());
    }
    if (this.fila.length >= this.filaMax) throw new Lotado('vagas');
    await new Promise<void>((resolver, rejeitar) => {
      const item = {
        liberar: () => {
          clearTimeout(timer);
          resolver();
        },
        desistir: () => rejeitar(new Lotado('vagas')),
      };
      const timer = setTimeout(() => {
        const i = this.fila.indexOf(item);
        if (i >= 0) this.fila.splice(i, 1);
        item.desistir();
      }, this.esperaMaxMs);
      this.fila.push(item);
    });
    // a vaga foi passada adiante por soltar(): ativos não muda
    return umaVez(() => this.soltar());
  }

  private soltar(): void {
    const proximo = this.fila.shift();
    if (proximo) proximo.liberar();
    else this.ativos--;
  }
}

/** Teto de pedidos em andamento por chave (pessoa ou IP). */
export class PorChave {
  private readonly emAndamento = new Map<string, number>();

  constructor(private readonly max: number) {}

  /** null = a chave já está no teto (a rota recusa na hora, sem ler nada). */
  tentar(chave: string): Liberar | null {
    const n = this.emAndamento.get(chave) ?? 0;
    if (n >= this.max) return null;
    this.emAndamento.set(chave, n + 1);
    return umaVez(() => {
      const atual = (this.emAndamento.get(chave) ?? 1) - 1;
      if (atual <= 0) this.emAndamento.delete(chave);
      else this.emAndamento.set(chave, atual);
    });
  }

  quantos(chave: string): number {
    return this.emAndamento.get(chave) ?? 0;
  }
}

/**
 * LRU de textos sanitizados com teto em bytes (estimado: 2 bytes por
 * caractere, o pior caso do V8) e sanitização única por chave: quem chega
 * enquanto a mesma chave está sendo carregada espera o mesmo resultado.
 */
export class CacheDeSanitizados {
  private readonly itens = new Map<string, string>();
  private readonly carregando = new Map<string, Promise<string>>();
  private bytes = 0;
  /** Quantas sanitizações de fato rodaram (log de operação e testes). */
  sanitizacoes = 0;

  constructor(
    private readonly bytesMax: number,
    private readonly sanitizar: (html: string) => string,
  ) {}

  private static tamanho(s: string): number {
    return s.length * 2;
  }

  estado(): { itens: number; bytes: number } {
    return { itens: this.itens.size, bytes: this.bytes };
  }

  /** Para os testes: a chave está guardada? */
  tem(chave: string): boolean {
    return this.itens.has(chave);
  }

  async obter(chave: string, ler: () => Promise<string>): Promise<string> {
    const pronto = this.itens.get(chave);
    if (pronto !== undefined) {
      // LRU: reinsere no fim (o Map guarda a ordem de inserção)
      this.itens.delete(chave);
      this.itens.set(chave, pronto);
      return pronto;
    }
    const emCurso = this.carregando.get(chave);
    if (emCurso) return emCurso;
    const promessa = (async () => {
      const bruto = await ler();
      this.sanitizacoes++;
      const limpo = this.sanitizar(bruto);
      this.guardar(chave, limpo);
      return limpo;
    })();
    this.carregando.set(chave, promessa);
    try {
      return await promessa;
    } finally {
      this.carregando.delete(chave);
    }
  }

  private guardar(chave: string, valor: string): void {
    const t = CacheDeSanitizados.tamanho(valor);
    // Um item que sozinho tomaria mais de metade do cache não entra: ele
    // expulsaria todos os outros a cada leitura.
    if (t > this.bytesMax / 2) return;
    while (this.bytes + t > this.bytesMax && this.itens.size > 0) {
      const [velha, v] = this.itens.entries().next().value as [string, string];
      this.itens.delete(velha);
      this.bytes -= CacheDeSanitizados.tamanho(v);
    }
    this.itens.set(chave, valor);
    this.bytes += t;
  }
}

export interface OpcoesCarga {
  cacheBytes: number;
  pesadoBytes: number;
  pesadosSimultaneos: number;
  pesadosFila: number;
  pesadosEsperaMs: number;
  pesadosPorPessoa: number;
  pdfPorPessoa: number;
}

/** As barreiras de um processo da API (uma instância por servidor). */
export class CargaDeDocumentos {
  readonly cache: CacheDeSanitizados;
  readonly vagas: Vagas;
  readonly porPessoa: PorChave;
  /** PDFs em andamento por pessoa (seg-04): 1 gerando + 1 na fila, no padrão. */
  readonly pdfPorPessoa: PorChave;

  constructor(
    readonly o: OpcoesCarga,
    sanitizar: (html: string) => string,
  ) {
    this.cache = new CacheDeSanitizados(o.cacheBytes, sanitizar);
    this.vagas = new Vagas(o.pesadosSimultaneos, o.pesadosFila, o.pesadosEsperaMs);
    this.porPessoa = new PorChave(o.pesadosPorPessoa);
    this.pdfPorPessoa = new PorChave(o.pdfPorPessoa);
  }

  /**
   * Reserva para montar um documento de `bytes` (conteúdo + capa). Pequeno:
   * nada a reservar. Grande: o teto da pessoa (recusa na hora) e uma vaga
   * (espera na fila ou recusa). A função devolvida libera as duas.
   */
  async reservar(chavePessoa: string, bytes: number): Promise<Liberar> {
    if (bytes <= this.o.pesadoBytes) return () => undefined;
    const daPessoa = this.porPessoa.tentar(chavePessoa);
    if (!daPessoa) throw new Lotado('pessoa');
    try {
      const vaga = await this.vagas.entrar();
      return umaVez(() => {
        vaga();
        daPessoa();
      });
    } catch (e) {
      daPessoa();
      throw e;
    }
  }
}

export function opcoesDaCarga(c: Config): OpcoesCarga {
  return {
    cacheBytes: Math.round(c.PAPEL_CACHE_MB * 1024 * 1024),
    pesadoBytes: c.PAPEL_PESADO_KB * 1024,
    pesadosSimultaneos: c.PAPEL_PESADOS_SIMULTANEOS,
    pesadosFila: c.PAPEL_PESADOS_FILA,
    pesadosEsperaMs: c.PAPEL_PESADOS_ESPERA_MS,
    pesadosPorPessoa: c.PAPEL_PESADOS_POR_PESSOA,
    pdfPorPessoa: c.PDF_POR_PESSOA,
  };
}
