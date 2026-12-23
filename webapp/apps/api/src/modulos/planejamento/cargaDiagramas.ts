/**
 * Tetos do trabalho pesado dos diagramas no processo único do Node
 * (seg1-02, carga1-01, carga1-02 da revisão, XPL31).
 *
 * No PHP, validar, codificar e desenhar um diagrama de 2 MB prendia só o
 * worker do pedido; aqui o laço de eventos atende todos os módulos. O que
 * fica do lado de cá:
 *
 *  - miniaturas sabidamente grandes demais (acima de 256 KB, gravadas como
 *    NULL, como no PHP) ficam lembradas por id e versão: a lista não refaz o
 *    desenho a cada abertura só para jogá-lo fora;
 *  - o texto gravado que este processo escreveu (salvar, restaurar, criar)
 *    é canônico: o "mudou?" do salvar compara direto, sem decodificar e
 *    recodificar o gravado (o PHP compara com o recodificado; para um texto
 *    canônico dá o mesmo);
 *  - um diagrama grande (acima de 256 KB) em processamento por pessoa (429)
 *    e no máximo N no processo (503), com Retry-After — como o teto do PDF.
 *
 * As listas lembradas têm teto de entradas (a mais antiga sai primeiro).
 * Nada vai para o banco legado: é estado só deste processo.
 */
import { createHash } from 'node:crypto';
import type { Diagrama } from '@unificar/diagramas';
import {
  MINIATURA_MAX_BYTES,
  bytesUtf8,
  miniaturaDoDiagrama,
  pisoDaMiniatura,
  svgDoDiagrama,
  type OpcoesSvg,
} from '@unificar/diagramas';
import { PorChave, umaVez, type Liberar } from '../../nucleo/documentos/carga';
import type { Dependencias } from '../../tipos';
import { L } from './comum';

/** Mapa id → versão com teto de entradas (a inserção mais antiga sai). */
class Lembranca {
  private readonly mapa = new Map<number, number>();
  constructor(private readonly max: number) {}
  tem(id: number, versao: number): boolean {
    return this.mapa.get(id) === versao;
  }
  guardar(id: number, versao: number): void {
    this.mapa.delete(id);
    this.mapa.set(id, versao);
    if (this.mapa.size > this.max) {
      const primeiro = this.mapa.keys().next();
      if (!primeiro.done) this.mapa.delete(primeiro.value);
    }
  }
  get tamanho(): number {
    return this.mapa.size;
  }
}

export type VagaPesada = Liberar | 'pessoa' | 'processo';

/** O orçamento de tempo de um pedido para desenhar miniaturas que ainda não estão na memória. */
export interface Orcamento {
  inicio: number;
}
export const novoOrcamento = (): Orcamento => ({ inicio: performance.now() });
const esgotado = (o: Orcamento): boolean => performance.now() - o.inicio > L.orcamentoMiniaturasMs;

/**
 * carga2-01: as miniaturas dos modelos de diagrama ("Novo diagrama" e a lista de modelos),
 * guardadas por modelo e conteúdo (sha1 do JSON gravado), com teto de bytes somados (a mais
 * antiga sai). Antes, cada abertura desenhava o SVG de todos os modelos, sem piso nem teto:
 * 3 modelos largos davam 60 MB por resposta e 4 aberturas derrubavam o processo.
 */
class MiniaturasDeModelos {
  private readonly mapa = new Map<string, { chave: string; svg: string | null; bytes: number }>();
  private total = 0;
  constructor(private readonly maxBytes: number) {}
  ler(nome: string, chave: string): string | null | undefined {
    const e = this.mapa.get(nome);
    return e && e.chave === chave ? e.svg : undefined;
  }
  guardar(nome: string, chave: string, svg: string | null): void {
    const antigo = this.mapa.get(nome);
    if (antigo) {
      this.total -= antigo.bytes;
      this.mapa.delete(nome);
    }
    const bytes = svg === null ? 0 : svg.length * 2;
    this.mapa.set(nome, { chave, svg, bytes });
    this.total += bytes;
    for (const [k, e] of this.mapa) {
      if (this.total <= this.maxBytes || k === nome) break;
      this.total -= e.bytes;
      this.mapa.delete(k);
    }
  }
  get tamanho(): number {
    return this.mapa.size;
  }
}

export class CargaDiagramas {
  readonly grandes: Lembranca;
  readonly canonicos: Lembranca;
  readonly porPessoa: PorChave;
  readonly modelos: MiniaturasDeModelos;
  private emAndamento = 0;

  constructor(
    readonly maxProcesso: number = L.diagramasPesadosPorProcesso,
    maxLembrados: number = L.miniaturasLembradas,
  ) {
    this.grandes = new Lembranca(maxLembrados);
    this.canonicos = new Lembranca(maxLembrados);
    this.porPessoa = new PorChave(1);
    this.modelos = new MiniaturasDeModelos(L.miniaturasModelosBytes);
  }

  /**
   * A miniatura de um modelo de diagrama (carga2-01, XPL35): da memória quando o conteúdo é o
   * mesmo; senão desenhada com o piso e o teto de 256 KB das miniaturas dos diagramas (acima
   * disso, null: a tela mostra o ícone e a contagem) — e só dentro do orçamento de tempo do
   * pedido; fora dele, null nesta resposta (desenhada numa próxima abertura).
   */
  miniaturaDeModelo(
    nome: string,
    data: string,
    dados: () => Diagrama,
    opcoes: OpcoesSvg,
    orcamento: Orcamento,
  ): string | null {
    const chave = createHash('sha1').update(data).digest('base64');
    const lembrada = this.modelos.ler(nome, chave);
    if (lembrada !== undefined) return lembrada;
    if (esgotado(orcamento)) return null;
    let svg: string | null = null;
    try {
      const d = dados();
      if (d.nodes.length > 0 && pisoDaMiniatura(d) <= MINIATURA_MAX_BYTES) {
        const s = svgDoDiagrama(d, opcoes);
        svg = s !== '' && bytesUtf8(s) <= MINIATURA_MAX_BYTES ? s : null;
      }
    } catch {
      svg = null;
    }
    this.modelos.guardar(nome, chave, svg);
    return svg;
  }

  /**
   * pdg_thumb com a lembrança: a miniatura sabidamente grande demais para
   * esta versão não é desenhada de novo (null, como o PHP gravaria).
   */
  miniatura(dados: Diagrama, id: number, versao: number): string | null {
    if (this.grandes.tem(id, versao)) return null;
    const m = miniaturaDoDiagrama(dados, id);
    if (m === null) this.grandes.guardar(id, versao);
    return m;
  }

  /**
   * Entra no trabalho pesado (diagrama acima de 256 KB): uma vaga por pessoa
   * e `maxProcesso` no processo. Abaixo do limiar, passa sem vaga — salvo com
   * `sempre` (carga2-03: salvar o desenho e salvar como modelo), em que a vaga
   * da pessoa vale em qualquer tamanho: o custo não vem só dos bytes, e uma
   * pessoa não manda vários salvamentos ao mesmo tempo (o editor salva um de
   * cada vez; outra aba recebe 429 e tenta de novo).
   */
  entrar(uid: number, bytes: number, sempre = false): VagaPesada {
    const pesado = bytes > L.diagramaPesadoBytes;
    if (!pesado && !sempre) return () => undefined;
    const pessoa = this.porPessoa.tentar(String(uid));
    if (!pessoa) return 'pessoa';
    if (!pesado) return pessoa;
    if (this.emAndamento >= this.maxProcesso) {
      pessoa();
      return 'processo';
    }
    this.emAndamento++;
    return umaVez(() => {
      this.emAndamento--;
      pessoa();
    });
  }

  get ocupadas(): number {
    return this.emAndamento;
  }
}

/** A carga de cada instância do app (as dependências são do app; os testes conferem por aqui). */
const CARGAS = new WeakMap<Dependencias, CargaDiagramas>();

export function cargaDeDiagramas(deps: Dependencias): CargaDiagramas {
  let c = CARGAS.get(deps);
  if (!c) {
    c = new CargaDiagramas();
    CARGAS.set(deps, c);
  }
  return c;
}
