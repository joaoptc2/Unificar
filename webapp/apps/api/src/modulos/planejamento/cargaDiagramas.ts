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
import type { Diagrama } from '@unificar/diagramas';
import { miniaturaDoDiagrama } from '@unificar/diagramas';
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

export class CargaDiagramas {
  readonly grandes: Lembranca;
  readonly canonicos: Lembranca;
  readonly porPessoa: PorChave;
  private emAndamento = 0;

  constructor(
    readonly maxProcesso: number = L.diagramasPesadosPorProcesso,
    maxLembrados: number = L.miniaturasLembradas,
  ) {
    this.grandes = new Lembranca(maxLembrados);
    this.canonicos = new Lembranca(maxLembrados);
    this.porPessoa = new PorChave(1);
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
   * e `maxProcesso` no processo. Abaixo do limiar, passa sem vaga.
   */
  entrar(uid: number, bytes: number): VagaPesada {
    if (bytes <= L.diagramaPesadoBytes) return () => undefined;
    const pessoa = this.porPessoa.tentar(String(uid));
    if (!pessoa) return 'pessoa';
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
