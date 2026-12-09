/**
 * Gerador de PDF no servidor: Chromium headless (playwright-core) dentro do
 * processo da API, numa fila com concorrência limitada
 * (docs/piloto-intranet.md, §5). Recurso novo — a impressão do navegador
 * continua sendo o caminho de paridade com o PHP.
 *
 * Proteções, todas exercitadas em test/integracao/intranet-pdf.test.ts:
 *  - JavaScript da página DESLIGADO; o passo "promover" do papel (R65) roda
 *    como código do servidor (page.evaluate funciona com o JS desligado);
 *  - quatro camadas contra rede: page.route('**') aborta tudo, contexto
 *    offline, CSP no <meta> (só data: em imagens e fontes) e o Chromium com
 *    DNS morto (--host-resolver-rules) e proxy apontando para uma porta
 *    fechada (inclusive para o loopback: <-loopback>);
 *  - tempo máximo para setContent + evaluate + pdf; estourou → o navegador
 *    é aposentado (o próximo PDF abre outro) e, se não fechar em 5 s, morto
 *    com SIGKILL; o trabalho abandonado confere o prazo a cada passo e fecha
 *    o próprio contexto (achado pdf-02: um navegador travado ficava como o
 *    atual e todo PDF seguinte esperava o prazo inteiro);
 *  - fila com espera máxima e no máximo `gerandoPorPessoa` vagas gerando por
 *    pessoa (seg-09/pdf2-02: com o teto por pessoa igual ao número de vagas,
 *    uma pessoa ocupava as duas e os outros recebiam 503);
 *  - páginas: a altura do documento é medida ANTES de imprimir (seg-10: 37
 *    bytes de '<div style="height:3000000mm">' seguravam uma vaga pelos 20 s
 *    do prazo, com ~725 MB, e o teto de páginas só era conferido depois de
 *    imprimir tudo) e a impressão para na página paginasMax + 1 (pageRanges);
 *    tamanho máximo na saída;
 *  - contexto novo por PDF (sem cookie, cache ou armazenamento comum) e
 *    navegador reciclado a cada N PDFs, ao cair ou ocioso;
 *  - sandbox do Chromium ligado (PDF_SEM_SANDBOX só fora de produção).
 */
import type { FastifyBaseLogger } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import type * as Playwright from 'playwright-core';
import type { Config } from '../../../config';
import { ErroPdf } from './erros';

type Browser = Playwright.Browser;
type BrowserContext = Playwright.BrowserContext;

/**
 * O playwright-core só é carregado quando o primeiro navegador abre:
 * importado no topo, ele soma ~95 MB ao processo da API desde a partida
 * (medição da etapa Integrar, docs/piloto-intranet.md), mesmo que ninguém
 * peça um PDF.
 */
let playwright: Promise<typeof Playwright> | null = null;
const carregarPlaywright = () => (playwright ??= import('playwright-core'));

export interface OpcoesMotorPdf {
  /** Executável do Chromium; '' = o do playwright-core (PLAYWRIGHT_BROWSERS_PATH). */
  executavel: string;
  concorrencia: number;
  /**
   * Vagas que uma mesma pessoa pode ocupar gerando ao mesmo tempo: no máximo
   * concorrência − 1 (e pelo menos 1), para sempre sobrar uma para os outros.
   */
  gerandoPorPessoa: number;
  filaMax: number;
  esperaMaxMs: number;
  tempoMaxMs: number;
  tamanhoMaxBytes: number;
  paginasMax: number;
  renderizacoesPorNavegador: number;
  ociosoMs: number;
  semSandbox: boolean;
}

export interface PedidoPdf {
  /** HTML completo do papel, já com a CSP no <meta> e as imagens do layout em data:. */
  html: string;
  /**
   * Tamanho da página em mm (a geometria do papel). Com ele, a altura do
   * documento é medida antes de imprimir e o pedido é recusado (pdf_grande)
   * se nem a conta por baixo cabe em paginasMax páginas.
   */
  pagina?: { larguraMm: number; alturaMm: number };
  /** Código do passo "promover" (scriptPromover), executado depois do load. */
  promover: string;
  /** Metadados: título do documento e Creator (nome da organização). */
  titulo: string;
  criador: string;
}

export interface ResultadoPdf {
  pdf: Uint8Array;
  paginas: number;
  ms: number;
  /** Pedidos de rede que a rota abortou (deve ser 0 num documento sanitizado). */
  requisicoesBloqueadas: number;
}

interface Instancia {
  navegador: Promise<Browser>;
  /** PID do processo do navegador, lido logo depois de abrir (para o SIGKILL de um navegador travado). */
  pid?: number;
  usos: number;
  emUso: number;
  aposentada: boolean;
}

/** PID do processo "browser" pelo próprio Chromium (o Browser do playwright não expõe o processo). */
async function pidDe(b: Browser): Promise<number | undefined> {
  try {
    const cdp = await b.newBrowserCDPSession();
    const r = await cdp.send('SystemInfo.getProcessInfo');
    await cdp.detach().catch(() => undefined);
    return r.processInfo.find((x) => x.type === 'browser')?.id;
  } catch {
    return undefined;
  }
}

const ARGUMENTOS = [
  // DNS morto e proxy numa porta fechada (9, "discard"): mesmo que algo
  // escapasse da rota e do modo offline, não haveria para onde ir.
  '--host-resolver-rules=MAP * ~NOTFOUND',
  '--proxy-server=http://127.0.0.1:9',
  '--proxy-bypass-list=<-loopback>',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--disable-sync',
  '--disable-extensions',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-features=Translate,MediaRouter,OptimizationHints',
];

/** Milímetros → pixels CSS (96 por polegada), a conta do Chromium. */
const PX_POR_MM = 96 / 25.4;

export function opcoesDoMotorPdf(c: Config): OpcoesMotorPdf {
  return {
    executavel: c.PDF_CHROMIUM_PATH,
    concorrencia: c.PDF_CONCORRENCIA,
    gerandoPorPessoa: Math.max(1, Math.min(c.PDF_POR_PESSOA, c.PDF_CONCORRENCIA - 1)),
    filaMax: c.PDF_FILA_MAX,
    esperaMaxMs: c.PDF_ESPERA_MAX_MS,
    tempoMaxMs: c.PDF_TEMPO_MAX_MS,
    tamanhoMaxBytes: Math.round(c.PDF_TAMANHO_MAX_MB * 1024 * 1024),
    paginasMax: c.PDF_PAGINAS_MAX,
    renderizacoesPorNavegador: c.PDF_RENDERIZACOES_POR_NAVEGADOR,
    ociosoMs: c.PDF_OCIOSO_MS,
    semSandbox: c.PDF_SEM_SANDBOX,
  };
}

/** Quem pede o PDF: a pessoa (vagas por pessoa) ou a conferência de saúde (vaga própria). */
export interface QuemPede {
  /** Chave da pessoa ("pessoa:<id>"); sem ela, o pedido não conta para ninguém. */
  chave?: string;
  /**
   * /healthz/pdf (pdf2-05): fora das vagas e da fila dos documentos — uma
   * página só, uma conferência por vez. Antes, com as vagas tomadas, a
   * conferência esperava 10 s na fila, respondia pdf_ocupado e o publicar.sh
   * voltava o link de uma versão saudável.
   */
  saude?: boolean;
}

interface NaFila {
  chave: string | undefined;
  liberar: () => void;
  desistir: () => void;
}

export class MotorPdf {
  private atual: Instancia | null = null;
  private ativos = 0;
  private readonly fila: NaFila[] = [];
  /** Vagas gerando por pessoa. */
  private readonly gerandoPor = new Map<string, number>();
  private saudeEmCurso = false;
  private timerOcioso: NodeJS.Timeout | null = null;
  private encerrado = false;

  constructor(
    private readonly o: OpcoesMotorPdf,
    private readonly log?: FastifyBaseLogger,
  ) {}

  /** Para os testes e para o log de operação. */
  estado(): { gerando: number; naFila: number } {
    return { gerando: this.ativos, naFila: this.fila.length };
  }

  /**
   * Todas as vagas e a fila tomadas: um pedido agora seria recusado. A rota
   * consulta antes de ler o documento e montar o papel — numa rajada, a
   * recusa não paga a sanitização e a montagem de um documento inteiro
   * (medido: 50 páginas, ~170 ms até o 503). O `vaga()` continua sendo a
   * barreira de verdade.
   */
  lotado(): boolean {
    return this.ativos >= this.o.concorrencia && this.fila.length >= this.o.filaMax;
  }

  /** A pessoa ainda pode ocupar mais uma vaga gerando? */
  private podeGerar(chave: string | undefined): boolean {
    return chave === undefined || (this.gerandoPor.get(chave) ?? 0) < this.o.gerandoPorPessoa;
  }

  private ocupar(chave: string | undefined): void {
    this.ativos++;
    if (chave !== undefined) this.gerandoPor.set(chave, (this.gerandoPor.get(chave) ?? 0) + 1);
  }

  private async vaga(chave: string | undefined): Promise<void> {
    if (this.encerrado) throw new ErroPdf('indisponivel');
    if (this.ativos < this.o.concorrencia && this.podeGerar(chave)) {
      this.ocupar(chave);
      return;
    }
    if (this.fila.length >= this.o.filaMax) throw new ErroPdf('ocupado');
    await new Promise<void>((resolver, rejeitar) => {
      const item: NaFila = {
        chave,
        liberar: () => {
          clearTimeout(timer);
          resolver();
        },
        desistir: () => rejeitar(new ErroPdf('ocupado')),
      };
      const timer = setTimeout(() => {
        const i = this.fila.indexOf(item);
        if (i >= 0) this.fila.splice(i, 1);
        item.desistir();
      }, this.o.esperaMaxMs);
      this.fila.push(item);
    });
    // a vaga foi ocupada em nome deste pedido por despachar()
  }

  private soltar(chave: string | undefined): void {
    this.ativos--;
    if (chave !== undefined) {
      const n = (this.gerandoPor.get(chave) ?? 1) - 1;
      if (n <= 0) this.gerandoPor.delete(chave);
      else this.gerandoPor.set(chave, n);
    }
    this.despachar();
  }

  /**
   * Passa as vagas livres aos primeiros da fila que ainda podem gerar: quem
   * já está no teto de vagas espera a própria vaga soltar, e quem chegou
   * depois, de outra pessoa, passa na frente.
   */
  private despachar(): void {
    while (this.ativos < this.o.concorrencia) {
      const i = this.fila.findIndex((item) => this.podeGerar(item.chave));
      if (i < 0) return;
      const [item] = this.fila.splice(i, 1);
      this.ocupar(item!.chave);
      item!.liberar();
    }
  }

  private lancar(): Instancia {
    const inst: Instancia = {
      navegador: carregarPlaywright()
        .then(({ chromium }) =>
          chromium.launch({
            headless: true,
            ...(this.o.executavel ? { executablePath: this.o.executavel } : {}),
            chromiumSandbox: !this.o.semSandbox,
            args: ARGUMENTOS,
            timeout: 15_000,
          }),
        )
        .then(async (b) => {
          inst.pid = await pidDe(b);
          return b;
        }),
      usos: 0,
      emUso: 0,
      aposentada: false,
    };
    inst.navegador.then(
      (b) =>
        b.on('disconnected', () => {
          inst.aposentada = true;
          if (this.atual === inst) this.atual = null;
        }),
      () => {
        inst.aposentada = true;
        if (this.atual === inst) this.atual = null;
      },
    );
    return inst;
  }

  private obter(): Instancia {
    if (this.timerOcioso) {
      clearTimeout(this.timerOcioso);
      this.timerOcioso = null;
    }
    if (!this.atual || this.atual.aposentada) this.atual = this.lancar();
    const inst = this.atual;
    inst.emUso++;
    inst.usos++;
    if (inst.usos >= this.o.renderizacoesPorNavegador) inst.aposentada = true;
    return inst;
  }

  private devolver(inst: Instancia): void {
    inst.emUso--;
    if (inst.aposentada && inst.emUso === 0) {
      if (this.atual === inst) this.atual = null;
      void fechar(inst);
    }
    if (this.atual && this.atual.emUso === 0 && !this.timerOcioso) {
      this.timerOcioso = setTimeout(() => {
        this.timerOcioso = null;
        const ocioso = this.atual;
        if (ocioso && ocioso.emUso === 0) {
          this.atual = null;
          void fechar(ocioso);
        }
      }, this.o.ociosoMs);
      this.timerOcioso.unref();
    }
  }

  /** PID do processo do navegador atual (log de operação e testes); undefined se não há. */
  async pidDoNavegador(): Promise<number | undefined> {
    const inst = this.atual;
    if (!inst) return undefined;
    try {
      await inst.navegador;
    } catch {
      return undefined;
    }
    return inst.pid;
  }

  /**
   * Gera o PDF. `p` pode ser uma função que monta o pedido: ela só roda
   * DEPOIS de conseguir a vaga (achado pdf-03) — os pedidos na fila não
   * guardam documentos inteiros na memória, só a promessa de montá-los. Um
   * erro dela (documento inexistente, sem permissão, imagens grandes) sai
   * como veio, e a vaga é devolvida.
   */
  async gerar(p: PedidoPdf | (() => Promise<PedidoPdf>), quem: QuemPede = {}): Promise<ResultadoPdf> {
    const t0 = Date.now();
    const { chave, saude = false } = quem;
    if (saude) {
      if (this.encerrado) throw new ErroPdf('indisponivel');
      if (this.saudeEmCurso) throw new ErroPdf('ocupado');
      this.saudeEmCurso = true;
    } else {
      await this.vaga(chave);
    }
    const devolverVaga = () => {
      if (saude) this.saudeEmCurso = false;
      else this.soltar(chave);
    };
    let pedido: PedidoPdf;
    try {
      pedido = typeof p === 'function' ? await p() : p;
    } catch (erro) {
      devolverVaga();
      throw erro;
    }
    const inst = this.obter();
    const estado: { contexto: BrowserContext | null; bloqueadas: number } = { contexto: null, bloqueadas: 0 };
    let estourou = false;
    try {
      // O trabalho confere o prazo depois de cada passo: abandonado (o prazo
      // venceu enquanto o navegador estava preso), ele fecha o contexto que
      // acabou de abrir e para — antes, ao destravar, ele seguia até o fim e
      // deixava um renderizador vivo por pedido abandonado.
      const conferirPrazo = async (ctx: BrowserContext | null) => {
        if (!estourou) return;
        if (ctx) await ctx.close().catch(() => undefined);
        throw new ErroPdf('demorou');
      };
      const trabalho = (async () => {
        const navegador = await inst.navegador;
        await conferirPrazo(null);
        const ctx = await navegador.newContext({
          javaScriptEnabled: false,
          offline: true,
          serviceWorkers: 'block',
          acceptDownloads: false,
          // a largura da página: a altura medida antes de imprimir é a da impressão
          ...(pedido.pagina
            ? {
                viewport: {
                  width: Math.max(1, Math.round(pedido.pagina.larguraMm * PX_POR_MM)),
                  height: Math.max(1, Math.round(pedido.pagina.alturaMm * PX_POR_MM)),
                },
              }
            : {}),
        });
        estado.contexto = ctx;
        await conferirPrazo(ctx);
        await ctx.route('**/*', (rota) => {
          estado.bloqueadas++;
          return rota.abort('blockedbyclient');
        });
        const pagina = await ctx.newPage();
        await conferirPrazo(ctx);
        await pagina.emulateMedia({ media: 'print' });
        await pagina.setContent(pedido.html, { waitUntil: 'load', timeout: this.o.tempoMaxMs });
        await conferirPrazo(ctx);
        await pagina.evaluate(pedido.promover);
        await conferirPrazo(ctx);
        if (pedido.pagina) {
          // seg-10: a conta por baixo (altura do documento ÷ altura da folha)
          // já passa do teto → recusa sem imprimir nada.
          const altura = Number(await pagina.evaluate('document.documentElement.scrollHeight'));
          const folhaPx = pedido.pagina.alturaMm * PX_POR_MM;
          if (folhaPx > 0 && Math.floor(altura / folhaPx) > this.o.paginasMax) throw new ErroPdf('grande');
          await conferirPrazo(ctx);
        }
        return pagina.pdf({
          preferCSSPageSize: true,
          printBackground: true,
          // e, se a conta por baixo errar, a impressão para logo depois do teto
          pageRanges: `1-${this.o.paginasMax + 1}`,
        });
      })();
      let timer: NodeJS.Timeout | undefined;
      const prazo = new Promise<never>((_r, rejeitar) => {
        timer = setTimeout(() => {
          estourou = true;
          rejeitar(new ErroPdf('demorou'));
        }, this.o.tempoMaxMs);
      });
      let bruto: Buffer;
      try {
        bruto = await Promise.race([trabalho, prazo]);
      } finally {
        clearTimeout(timer);
        trabalho.catch(() => undefined); // o trabalho abandonado não vira rejeição solta
      }
      if (bruto.length > this.o.tamanhoMaxBytes) throw new ErroPdf('grande');

      const doc = await PDFDocument.load(bruto, { updateMetadata: false });
      const paginas = doc.getPageCount();
      if (paginas > this.o.paginasMax) throw new ErroPdf('grande');
      // Metadados mínimos: sem autor (minimização; o rodapé já mostra o que o layout mandar).
      doc.setTitle(pedido.titulo);
      doc.setCreator(pedido.criador);
      doc.setProducer('Unificar');
      const pdf = await doc.save();
      if (pdf.length > this.o.tamanhoMaxBytes) throw new ErroPdf('grande');
      return { pdf, paginas, ms: Date.now() - t0, requisicoesBloqueadas: estado.bloqueadas };
    } catch (erro) {
      if (erro instanceof ErroPdf) throw erro;
      this.log?.error({ err: erro }, 'falha ao gerar PDF');
      throw new ErroPdf('indisponivel');
    } finally {
      // Prazo vencido: o navegador é aposentado SEMPRE, com ou sem contexto
      // aberto — o caso do navegador travado é justamente o newContext que
      // nunca volta (pdf-02). O próximo pedido abre outro navegador.
      if (estourou) inst.aposentada = true;
      const ctx = estado.contexto;
      if (ctx) {
        const fechou = await Promise.race([
          ctx.close().then(
            () => true,
            () => true,
          ),
          new Promise<boolean>((r) => setTimeout(() => r(false), 2000).unref()),
        ]);
        // Um contexto que não fecha: o navegador inteiro é aposentado e fechado.
        if (!fechou) inst.aposentada = true;
      }
      this.devolver(inst);
      devolverVaga();
    }
  }

  async encerrar(): Promise<void> {
    this.encerrado = true;
    if (this.timerOcioso) clearTimeout(this.timerOcioso);
    for (const item of this.fila.splice(0)) item.desistir();
    const inst = this.atual;
    this.atual = null;
    if (inst) await fechar(inst);
  }
}

/**
 * Fecha o navegador; se ele não responder em 5 s (travado), o processo é
 * morto com SIGKILL — o close() do playwright espera o navegador responder,
 * e um navegador preso ficava vivo para sempre (pdf-02). O launch também
 * tem prazo: um navegador que nem abriu não segura o fechamento.
 */
async function fechar(inst: Instancia): Promise<void> {
  let b: Browser;
  try {
    b = await Promise.race([
      inst.navegador,
      new Promise<never>((_r, rejeitar) =>
        setTimeout(() => rejeitar(new Error('sem navegador')), 20_000).unref(),
      ),
    ]);
  } catch {
    return; // nem abriu (ou já caiu)
  }
  const fechou = await Promise.race([
    b.close().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((r) => setTimeout(() => r(false), 5000).unref()),
  ]);
  if (!fechou && inst.pid) {
    try {
      process.kill(inst.pid, 'SIGKILL');
    } catch {
      // já saiu
    }
  }
}
