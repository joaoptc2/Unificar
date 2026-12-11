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
 *     mesma versão esperam a mesma sanitização (sem trabalho repetido). O
 *     cabeçalho, o rodapé e o modelo de capa do layout também passam por ele
 *     (layoutComPartesSanitizadas, item 26), invalidados na gravação;
 *  2. Vagas — semáforo com fila curta e espera máxima para os documentos
 *     grandes: no máximo N montados ao mesmo tempo (a resposta inteira na
 *     memória), o resto espera ou recebe 503 com Retry-After;
 *  3. PorChave — teto por pessoa (ou por IP, na cópia pública): ninguém
 *     ocupa sozinho as vagas de todos.
 */

import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { intraLayouts, type Db } from '@unificar/db';
import {
  refiltrarAtributos,
  trimPhp,
  type CampoHtmlDoLayout,
  type LayoutDocumento,
} from '@unificar/documentos';
import type { Config } from '../../config';
import type { LayoutLeve } from './layouts';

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

/** O pedaço da resposta do Node que as vagas observam (http.ServerResponse). */
export interface RespostaObservada {
  readonly destroyed: boolean;
  readonly writableFinished: boolean;
  once(evento: 'finish' | 'close', f: () => void): unknown;
}

/**
 * Prende a liberação ao fim da entrega: a vaga sai quando a resposta termina
 * de sair pelo socket (finish) ou a conexão fecha (close) — a resposta
 * inteira (o papel, o PDF, o CSV) fica na memória do Node até lá, e com o
 * Nginx sem arquivo temporário (proxy_max_temp_file_size 0) quem dita esse
 * tempo é o cliente (carga-03). Se a conexão já fechou (a pessoa desistiu
 * enquanto esperava na fila), libera na hora: o 'close' já passou e não
 * viria mais.
 */
export function liberarNaEntrega(res: RespostaObservada, liberar: Liberar): void {
  const uma = umaVez(liberar);
  if (res.destroyed || res.writableFinished) {
    uma();
    return;
  }
  res.once('finish', uma);
  res.once('close', uma);
}

/**
 * Libera quando as DUAS coisas terminam: o trabalho do pedido (a geração do
 * PDF, a consulta do CSV) e a entrega da resposta. Quem desiste no meio não
 * solta a vaga antes de o trabalho acabar (abrir e fechar não empilha
 * gerações); a resposta lenta não a solta antes de sair pelo socket. Devolve
 * a função que o pedido chama quando o trabalho acaba (no finally).
 */
export function liberarNoFim(res: RespostaObservada, liberar: Liberar): Liberar {
  let pendentes = 2;
  const parte = () => {
    pendentes--;
    if (pendentes === 0) liberar();
  };
  liberarNaEntrega(res, parte);
  return umaVez(parte);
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
 * Orçamento de bytes do processo (carga2-02, carga2-05): soma o tamanho do
 * que está em memória por causa de um pedido (o papel em montagem para o
 * PDF, o PDF pronto esperando sair pelo socket) e recusa o pedido novo que
 * passaria do teto. O PHP-FPM paga isso no memory_limit de UM pedido; aqui
 * o heap e o cgroup são de todos.
 */
export class OrcamentoDeBytes {
  private emUso = 0;

  constructor(readonly max: number) {}

  estado(): { emUso: number; max: number } {
    return { emUso: this.emUso, max: this.max };
  }

  /** Já no teto (ou acima): o pedido novo é recusado antes de ler qualquer coisa. */
  lotado(): boolean {
    return this.emUso >= this.max;
  }

  /** Reserva `bytes` se couberem; null = não cabem agora (a rota responde 503). */
  tentar(bytes: number): Liberar | null {
    if (this.emUso + bytes > this.max) return null;
    return this.somar(bytes);
  }

  /** Soma sem conferir (o que já existe, como o PDF pronto); devolve quem tira. */
  somar(bytes: number): Liberar {
    const n = Math.max(0, bytes);
    this.emUso += n;
    return umaVez(() => {
      this.emUso -= n;
    });
  }
}

/**
 * O que o leitor de um item do cache devolve quando o texto lido não é o da
 * chave pedida (a linha mudou entre o resumo e a leitura): o texto é
 * sanitizado para este pedido e NÃO é guardado sob a chave antiga.
 */
export class LidoSemGuardar {
  constructor(readonly texto: string) {}
}

/**
 * LRU de textos sanitizados com teto em bytes e sanitização única por chave:
 * quem chega enquanto a mesma chave está sendo carregada espera o mesmo
 * resultado.
 *
 * O tamanho de cada item é o que o V8 ocupa: 1 byte por caractere quando
 * todos estão até U+00FF (a "one-byte string" do V8 — o base64 de uma imagem
 * embutida, o texto em português sem aspas tipográficas), 2 bytes quando
 * algum passa disso. §21.6, sondas ao vivo: antes contava sempre 2 por
 * caractere, e um cabeçalho de 10 MB de imagem (20 MB contados) e os dois de
 * 12 MB de outro papel (48 MB) não cabiam juntos nos 64 MB: um expulsava o
 * outro e cada papel voltava a sanitizar 12–24 MB com o laço de eventos
 * parado 2,3–2,7 s, mesmo repetido.
 */
export class CacheDeSanitizados {
  private readonly itens = new Map<string, { valor: string; bytes: number }>();
  private readonly carregando = new Map<string, Promise<string>>();
  private bytes = 0;
  /** Quantas sanitizações de fato rodaram (log de operação e testes). */
  sanitizacoes = 0;

  constructor(
    private readonly bytesMax: number,
    private readonly sanitizar: (html: string) => string,
  ) {}

  /** Bytes que o V8 usa para guardar `s` (1 por caractere até U+00FF; senão 2). */
  static tamanho(s: string): number {
    // eslint-disable-next-line no-control-regex -- U+0000 também cabe num byte (a "one-byte string" do V8)
    return /[^\u0000-\u00ff]/.test(s) ? s.length * 2 : s.length;
  }

  estado(): { itens: number; bytes: number } {
    return { itens: this.itens.size, bytes: this.bytes };
  }

  /** Para os testes: a chave está guardada? */
  tem(chave: string): boolean {
    return this.itens.has(chave);
  }

  private readonly geracoes = new Map<string, number>();

  /**
   * A geração de um grupo de chaves (as partes de um layout): entra na chave
   * e muda a cada esquecer(grupo) — uma sanitização da versão anterior ainda
   * em curso, que termine depois da gravação, fica numa chave que ninguém
   * mais pede.
   */
  geracao(grupo: string): number {
    return this.geracoes.get(grupo) ?? 0;
  }

  /** Invalida o grupo (a gravação de um layout): apaga as chaves dele e troca a geração. */
  esquecer(grupo: string): void {
    this.geracoes.set(grupo, this.geracao(grupo) + 1);
    const prefixo = `${grupo}:`;
    for (const [chave, item] of this.itens) {
      if (!chave.startsWith(prefixo)) continue;
      this.itens.delete(chave);
      this.bytes -= item.bytes;
    }
  }

  async obter(chave: string, ler: () => Promise<string | LidoSemGuardar>): Promise<string> {
    const pronto = this.itens.get(chave);
    if (pronto !== undefined) {
      // LRU: reinsere no fim (o Map guarda a ordem de inserção)
      this.itens.delete(chave);
      this.itens.set(chave, pronto);
      return pronto.valor;
    }
    const emCurso = this.carregando.get(chave);
    if (emCurso) return emCurso;
    const promessa = (async () => {
      const lido = await ler();
      this.sanitizacoes++;
      if (lido instanceof LidoSemGuardar) return this.sanitizar(lido.texto);
      const limpo = this.sanitizar(lido);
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
      const [velha, item] = this.itens.entries().next().value as [string, { valor: string; bytes: number }];
      this.itens.delete(velha);
      this.bytes -= item.bytes;
    }
    this.itens.set(chave, { valor, bytes: t });
    this.bytes += t;
  }
}

/**
 * §21.6, sondas ao vivo: a refiltragem das variáveis em atributo (D24,
 * refiltrarAtributos: o parse5 da parte inteira, já com as variáveis
 * trocadas) guardada pelo resumo (SHA-256) do texto trocado — o resultado só
 * depende dele. Sem isto, cada pedido ao mesmo papel refazia a análise: com
 * uma capa de 909 KB (abaixo de PAPEL_PESADO_KB) e 2,3 M de custo, 40 pedidos
 * de uma pessoa ficaram em fila no laço de eventos, 200–250 ms cada, e a rota
 * de saúde chegou a 7–12 s. LRU síncrono (montarPapel é síncrono), com teto
 * em bytes como o do cache de sanitizados; o resumo de 1 MB custa ~3 ms.
 */
export class RefiltragensGuardadas {
  private readonly itens = new Map<string, { valor: string; bytes: number }>();
  private bytes = 0;
  /** Quantas refiltragens de fato rodaram (testes). */
  refiltragens = 0;

  constructor(
    private readonly bytesMax: number,
    private readonly refiltrarDeFato: (html: string) => string,
  ) {}

  estado(): { itens: number; bytes: number } {
    return { itens: this.itens.size, bytes: this.bytes };
  }

  /** refiltrarAtributos(html), pelo resumo do texto quando já foi feita. */
  readonly refiltrar = (html: string): string => {
    const chave = createHash('sha256').update(html).digest('base64url');
    const pronto = this.itens.get(chave);
    if (pronto !== undefined) {
      this.itens.delete(chave);
      this.itens.set(chave, pronto);
      return pronto.valor;
    }
    this.refiltragens++;
    const valor = this.refiltrarDeFato(html);
    const t = CacheDeSanitizados.tamanho(valor);
    if (t <= this.bytesMax / 2) {
      while (this.bytes + t > this.bytesMax && this.itens.size > 0) {
        const [velha, item] = this.itens.entries().next().value as [string, { valor: string; bytes: number }];
        this.itens.delete(velha);
        this.bytes -= item.bytes;
      }
      this.itens.set(chave, { valor, bytes: t });
      this.bytes += t;
    }
    return valor;
  };
}

/** As colunas do layout que a chave do cache e as partes HTML precisam. */
export type LayoutComPartes = LayoutDocumento & { id: number; updatedAt: string };

/** O grupo das chaves das partes de um layout no cache (esquecido na gravação). */
export const grupoDoLayout = (id: number) => `layout:${id}`;

const CAMPOS_HTML: readonly CampoHtmlDoLayout[] = ['headerHtml', 'footerHtml', 'coverHtml'];

/** A chave de uma parte do layout no cache: grupo, geração, updated_at, campo e o SHA-256 (hex) do texto cru. */
const chaveDaParte = (
  id: number,
  geracao: number,
  updatedAt: string,
  campo: CampoHtmlDoLayout,
  resumo: string,
) => `${grupoDoLayout(id)}:g${geracao}:${updatedAt}:${campo}:${resumo}`;

/**
 * Item 26 do piloto: o cabeçalho, o rodapé e o modelo de capa do layout pelo
 * MESMO cache de sanitizados do conteúdo — antes eram sanitizados de novo em
 * cada visualização, impressão, PDF e cópia pública (D5), e um cabeçalho com
 * 15 MB de imagem embutida custava ~0,5 s de laço de eventos por papel.
 *
 * A chave é o id, a geração (trocada quando o app novo grava ou exclui o
 * layout), o updated_at (uma gravação pelo PHP o muda — ON UPDATE
 * CURRENT_TIMESTAMP), o campo e um resumo (SHA-256, em hexadecimal, o mesmo
 * do SHA2(coluna, 256) do banco) do texto cru. O resumo fecha o caso que o
 * updated_at não pega: o PHP gravar o layout duas vezes no MESMO segundo, com
 * a parte do mesmo tamanho, e o app novo ler entre as duas gravações — com só
 * o tamanho na chave, o cabeçalho anterior ficava no papel até a chave sair
 * do cache. Esta forma recebe o layout INTEIRO (a pré-visualização, depois da
 * vaga): o resumo de 15 MB custa ~35 ms aqui. O papel, a visualização, o PDF
 * e a cópia pública usam layoutComPartesDoBanco, que nem lê o texto cru
 * quando a parte já está no cache. Parte vazia (ou só espaços) dá '' sem
 * passar pelo cache, como o sanitizador.
 */
export async function layoutComPartesSanitizadas<L extends LayoutComPartes>(
  cache: CacheDeSanitizados,
  l: L,
): Promise<L> {
  const geracao = cache.geracao(grupoDoLayout(l.id));
  const [headerHtml, footerHtml, coverHtml] = await Promise.all(
    CAMPOS_HTML.map(async (campo) => {
      const texto = l[campo] ?? '';
      if (trimPhp(texto) === '') return '';
      const resumo = createHash('sha256').update(texto).digest('hex');
      return cache.obter(chaveDaParte(l.id, geracao, l.updatedAt, campo, resumo), async () => texto);
    }),
  );
  return { ...l, partesSanitizadas: { headerHtml, footerHtml, coverHtml } };
}

const COLUNA_DA_PARTE = {
  headerHtml: intraLayouts.headerHtml,
  footerHtml: intraLayouts.footerHtml,
  coverHtml: intraLayouts.coverHtml,
} as const;

/** O layout leve com as partes sanitizadas: pronto para o papel (LayoutDocumento). */
export type LayoutLeveComPartes = LayoutLeve &
  LayoutDocumento & { partesSanitizadas: Readonly<Record<CampoHtmlDoLayout, string>> };

/**
 * §21.6, sondas ao vivo: as partes HTML de um layout LEVE (acharLayoutLeve),
 * pelo cache de sanitizados, sem trazer o texto cru ao processo quando a
 * parte já está guardada — a chave leva o SHA2(coluna, 256) calculado pelo
 * banco (o mesmo resumo de layoutComPartesSanitizadas). Só a parte que falta
 * no cache é lida, uma de cada vez (entre uma e outra o laço de eventos
 * atende os outros pedidos), junto com o resumo dela na MESMA consulta: se a
 * linha mudou depois do resumo da chave, o texto lido é sanitizado para este
 * pedido e não é guardado sob a chave antiga (LidoSemGuardar).
 *
 * Antes o papel lia o layout inteiro (três MEDIUMTEXT de até 16 MB) a cada
 * pedido, antes das barreiras de carga, e calculava o resumo no laço de
 * eventos (~35 ms por 15 MB).
 */
export async function layoutComPartesDoBanco(
  db: Db,
  cache: CacheDeSanitizados,
  l: LayoutLeve,
): Promise<LayoutLeveComPartes> {
  const partes: Record<CampoHtmlDoLayout, string> = { headerHtml: '', footerHtml: '', coverHtml: '' };
  const bytes: Record<CampoHtmlDoLayout, number> = {
    headerHtml: l.bytesCabecalho,
    footerHtml: l.bytesRodape,
    coverHtml: l.bytesModeloCapa,
  };
  const campos = CAMPOS_HTML.filter((c) => bytes[c] > 0);
  if (campos.length > 0) {
    const geracao = cache.geracao(grupoDoLayout(l.id));
    const sha = (c: CampoHtmlDoLayout) => sql<string | null>`SHA2(${COLUNA_DA_PARTE[c]}, 256)`;
    const [r] = await db
      .select({ headerHtml: sha('headerHtml'), footerHtml: sha('footerHtml'), coverHtml: sha('coverHtml') })
      .from(intraLayouts)
      .where(eq(intraLayouts.id, l.id))
      .limit(1);
    for (const campo of campos) {
      const resumo = r?.[campo] ?? null;
      if (resumo === null) continue; // a parte foi apagada depois da leitura leve
      partes[campo] = await cache.obter(chaveDaParte(l.id, geracao, l.updatedAt, campo, resumo), async () => {
        const [lida] = await db
          .select({ texto: COLUNA_DA_PARTE[campo], resumo: sha(campo) })
          .from(intraLayouts)
          .where(eq(intraLayouts.id, l.id))
          .limit(1);
        const texto = lida?.texto ?? '';
        return lida?.resumo === resumo ? texto : new LidoSemGuardar(texto);
      });
    }
  }
  return { ...l, partesSanitizadas: partes };
}

export interface OpcoesCarga {
  cacheBytes: number;
  pesadoBytes: number;
  pesadosSimultaneos: number;
  pesadosFila: number;
  pesadosEsperaMs: number;
  pesadosPorPessoa: number;
  pdfPorPessoa: number;
  /** Teto do papel inteiro de UM PDF (texto, capa e imagens embutidas). */
  pdfPapelMaxBytes: number;
  pdfMontagemMaxBytes: number;
  pdfEntregaMaxBytes: number;
  /** Teto de UM papel da tela, medido antes de montar (medirPapel). */
  papelMaxBytes: number;
  /** Soma dos papéis grandes da tela em montagem ou à espera de entrega. */
  papelMontagemMaxBytes: number;
  downloadsPorPessoa: number;
  csvPorPessoa: number;
  csvSimultaneos: number;
  csvFila: number;
  csvEsperaMs: number;
}

/** As barreiras de um processo da API (uma instância por servidor). */
export class CargaDeDocumentos {
  readonly cache: CacheDeSanitizados;
  readonly vagas: Vagas;
  readonly porPessoa: PorChave;
  /** PDFs em andamento por pessoa (seg-04): 1 gerando + 1 na fila, no padrão. */
  readonly pdfPorPessoa: PorChave;
  /**
   * Exportações CSV dos Documentos (carga-01): cada uma junta até 10 000
   * linhas e o arquivo inteiro na memória até a entrega — sem teto, dezenas
   * de pedidos simultâneos esgotavam o heap de 512 MB e derrubavam o
   * processo de todos. Teto por pessoa (recusa na hora) e vagas no processo
   * (fila curta).
   */
  readonly csvPorPessoa: PorChave;
  readonly csv: Vagas;
  /** Downloads de arquivo em andamento por pessoa (X14). */
  readonly downloadsPorPessoa: PorChave;
  /**
   * carga2-02: bytes de papel sendo montados para PDF ao mesmo tempo (o
   * conteúdo, a capa e as imagens embutidas). O heap paga muitas vezes esse
   * tamanho (o texto, a sanitização, o papel montado, a mensagem ao
   * Chromium, o PDF em base64): um papel de ~29 MB de fotos esgotava sozinho
   * os 512 MB e derrubava o processo.
   */
  readonly pdfMontagem: OrcamentoDeBytes;
  /**
   * carga2-05: bytes de PDFs prontos que ainda não saíram pelo socket. A
   * vaga do motor sai no fim da geração; sem este teto, clientes lentos
   * prendiam no Node quantos PDFs quisessem (pessoas × PDF_POR_PESSOA).
   */
  readonly pdfEntrega: OrcamentoDeBytes;
  /**
   * v3-carga_pdf-03: bytes (UTF-8, §21.6) dos papéis grandes da TELA em
   * montagem ou à espera de um cliente lento (a resposta inteira fica no
   * processo até sair pelo socket). As vagas contam pedidos; isto conta
   * tamanho.
   */
  readonly papelMontagem: OrcamentoDeBytes;
  /** §21.6: as refiltragens (D24) já feitas, pelo texto trocado (um quarto do teto do cache). */
  readonly refiltragens: RefiltragensGuardadas;

  constructor(
    readonly o: OpcoesCarga,
    sanitizar: (html: string) => string,
  ) {
    this.cache = new CacheDeSanitizados(o.cacheBytes, sanitizar);
    this.refiltragens = new RefiltragensGuardadas(Math.floor(o.cacheBytes / 4), refiltrarAtributos);
    this.vagas = new Vagas(o.pesadosSimultaneos, o.pesadosFila, o.pesadosEsperaMs);
    this.porPessoa = new PorChave(o.pesadosPorPessoa);
    this.pdfPorPessoa = new PorChave(o.pdfPorPessoa);
    this.csvPorPessoa = new PorChave(o.csvPorPessoa);
    this.csv = new Vagas(o.csvSimultaneos, o.csvFila, o.csvEsperaMs);
    this.downloadsPorPessoa = new PorChave(o.downloadsPorPessoa);
    this.pdfMontagem = new OrcamentoDeBytes(o.pdfMontagemMaxBytes);
    this.pdfEntrega = new OrcamentoDeBytes(o.pdfEntregaMaxBytes);
    this.papelMontagem = new OrcamentoDeBytes(o.papelMontagemMaxBytes);
  }

  /**
   * carga2-02: o papel de um PDF (`bytes`: o conteúdo e a capa gravados, com
   * as imagens embutidas) passa do teto de um papel → 'grande' (422); não
   * cabe agora na soma dos papéis em montagem → 'ocupado' (503). Senão,
   * reserva e devolve quem solta (no fim da geração).
   */
  reservarMontagemDePdf(bytes: number): Liberar | 'grande' | 'ocupado' {
    if (bytes > this.o.pdfPapelMaxBytes) return 'grande';
    return this.pdfMontagem.tentar(bytes) ?? 'ocupado';
  }

  /** carga2-02: o papel já montado (com as imagens do layout) ainda cabe no teto de um papel? */
  papelDePdfCabe(html: string): boolean {
    return Buffer.byteLength(html, 'utf8') <= this.o.pdfPapelMaxBytes;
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
    pdfPapelMaxBytes: Math.round(c.PDF_PAPEL_MAX_MB * 1024 * 1024),
    pdfMontagemMaxBytes: Math.round(c.PDF_MONTAGEM_MAX_MB * 1024 * 1024),
    pdfEntregaMaxBytes: Math.round(c.PDF_ENTREGA_MAX_MB * 1024 * 1024),
    papelMaxBytes: Math.round(c.PAPEL_MAX_MB * 1024 * 1024),
    papelMontagemMaxBytes: Math.round(c.PAPEL_MONTAGEM_MAX_MB * 1024 * 1024),
    downloadsPorPessoa: c.DOCUMENTOS_DOWNLOADS_POR_PESSOA,
    csvPorPessoa: c.DOCUMENTOS_CSV_POR_PESSOA,
    csvSimultaneos: c.DOCUMENTOS_CSV_SIMULTANEOS,
    csvFila: c.DOCUMENTOS_CSV_FILA,
    csvEsperaMs: c.DOCUMENTOS_CSV_ESPERA_MS,
  };
}
