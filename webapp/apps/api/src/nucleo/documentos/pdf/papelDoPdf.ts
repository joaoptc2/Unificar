/**
 * O papel do PDF do servidor (Documentos e Intranet), medido ANTES de ler as
 * imagens e de montar — v3-carga_pdf-01, 02 e 05 da verificação
 * independente (docs/porte-documentos.md, §21).
 *
 * Antes, os tetos de carga2-02 olhavam só o conteúdo e a capa gravados, e a
 * conferência "de novo com o papel montado" vinha DEPOIS de montarPapel,
 * estilosParaPdf e conferirImagens. O que o layout acrescenta passava sem
 * conta e estourava o heap antes da recusa:
 *  - as variáveis da capa e do layout ({{titulo}} escapado, {{logo}} com o
 *    data: inteiro do logo): uma capa de 1 MB virava um papel de 156 MB;
 *  - o fundo do layout (até 5 MB), embutido três vezes, e o fundo da capa;
 *  - o cabeçalho, o rodapé e o modelo de capa (MEDIUMTEXT, até 16 MB cada).
 *
 * Agora: (1) o que está gravado mais as imagens pelo tamanho do arquivo
 * (lstat, sem ler), vezes o que o papel as repete, decide a reserva e a
 * recusa antes de sanitizar; (2) medirPapel, com as variáveis trocadas e os
 * data: pelo tamanho, decide de novo antes de ler as imagens; (3) só então
 * as imagens são lidas e o papel montado, com o laço de eventos liberado
 * entre os passos síncronos (montar, estilos, conferir).
 */
import { setImmediate as cederVez } from 'node:timers/promises';
import {
  REFILTRAGEM_MAX,
  VEZES_DO_FUNDO_NO_PAPEL,
  estilosParaPdf,
  medidaDoPapel,
  montarPapel,
  vazioPhp,
  type GeometriaPapel,
  type LayoutDocumento,
  type OpcoesPapel,
} from '@unificar/documentos';
import type { Config } from '../../../config';
import type { Dependencias } from '../../../tipos';
import { dataUriDoUpload, tamanhoDoDataUri } from '../arquivos';
import type { CargaDeDocumentos, Liberar } from '../carga';
import { ambienteDoPapel } from '../pagina';
import { ErroPdf } from './erros';
import { bytesDosCorposDeImagem, conferirImagens } from './imagens';

/** CSP do papel do PDF: o Chromium do PDF não tem rede; imagens e fontes só embutidas. */
export const CSP_DO_PDF = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

type LayoutComImagens = Pick<LayoutDocumento, 'logoPath' | 'backgroundPath' | 'coverBackgroundPath'>;

/** O tamanho do data: de cada imagem dos layouts (logo, fundo, fundo da capa), pelo lstat — sem ler. */
export async function tamanhosDasImagens(
  config: Config,
  layouts: readonly (LayoutComImagens | null | undefined)[],
): Promise<Map<string, number>> {
  const caminhos = new Set<string>();
  for (const l of layouts) {
    for (const c of [l?.logoPath, l?.backgroundPath, l?.coverBackgroundPath])
      if (c && !vazioPhp(c)) caminhos.add(c);
  }
  const tamanhos = new Map<string, number>();
  await Promise.all([...caminhos].map(async (c) => tamanhos.set(c, await tamanhoDoDataUri(config, c))));
  return tamanhos;
}

/**
 * v3-carga_pdf-02: as imagens que o papel certamente embute, antes de saber
 * o resto: o fundo das páginas três vezes (VEZES_DO_FUNDO_NO_PAPEL) e, com
 * capa possível, o fundo da capa (o próprio, senão o das páginas) uma vez.
 * O logo só entra pela medida exata (depende de quantos {{logo}} há).
 */
export function imagensCertasNoPapel(
  layout: LayoutComImagens,
  capaLayout: LayoutComImagens | null,
  capaPossivel: boolean,
  tamanhos: ReadonlyMap<string, number>,
): number {
  const de = (c: string | null | undefined) => (c && !vazioPhp(c) ? (tamanhos.get(c) ?? 0) : 0);
  let total = VEZES_DO_FUNDO_NO_PAPEL * de(layout.backgroundPath);
  if (capaPossivel) {
    const lc = capaLayout ?? layout;
    total += !vazioPhp(lc.coverBackgroundPath) ? de(lc.coverBackgroundPath) : de(lc.backgroundPath);
  }
  return total;
}

export interface PapelDoPdf {
  html: string;
  geometria: GeometriaPapel;
  org: string;
}

/**
 * Do papel já sanitizado (opcoes) ao HTML que vai ao Chromium, com os tetos
 * ANTES de cada passo caro. `reservado` é o que a rota já reservou na soma
 * dos papéis em montagem (carga.reservarMontagemDePdf); se a medida exata
 * passar disso, a diferença é reservada e entregue a `aoReservar` (quem
 * solta no fim da geração). Recusas: ErroPdf('grande') acima de
 * PDF_PAPEL_MAX_MB, ErroPdf('ocupado') sem lugar na soma.
 */
export async function montarPapelDoPdf(e: {
  deps: Dependencias;
  carga: CargaDeDocumentos;
  hospitalId: number | null;
  opcoes: OpcoesPapel;
  tamanhos: ReadonlyMap<string, number>;
  reservado: number;
  aoReservar: (soltar: Liberar) => void;
}): Promise<PapelDoPdf> {
  const { config } = e.deps;
  const limiteDoTexto = config.PDF_HTML_MAX_MB * 1024 * 1024;
  const base = await ambienteDoPapel(e.deps, e.hospitalId, { cspMeta: CSP_DO_PDF, urlDe: () => '' });
  // (2) a medida exata, em bytes UTF-8 (§21.6), com as variáveis e os data: pelo
  // tamanho (o base64 é ASCII: caractere = byte) — antes de ler as imagens
  const {
    bytes: medido,
    refiltragem,
    foraDasImagens,
  } = medidaDoPapel(e.opcoes, base, (c) => e.tamanhos.get(c) ?? 0, bytesDosCorposDeImagem);
  if (medido > e.carga.o.pdfPapelMaxBytes) throw new ErroPdf('grande');
  // §21.6 item 2: a refiltragem das variáveis em atributo (D24) tem teto próprio
  if (refiltragem > REFILTRAGEM_MAX) throw new ErroPdf('grande');
  // §21.6, sondas ao vivo: o texto fora das imagens (pdf-01) também pela
  // medida, por baixo do que o papel montado terá — antes a recusa vinha só
  // depois de montar, refiltrar e conferir (400–480 ms de laço parado para
  // um 422 que a medida já sabia).
  if (foraDasImagens > limiteDoTexto) throw new ErroPdf('grande');
  // pdf2-01 também antes de montar: os elementos do conteúdo e da capa já
  // estão no texto sanitizado (as variáveis entram escapadas, sem tag nova),
  // por baixo do papel montado, que ainda tem a moldura e o layout. Uma capa
  // com 150 mil <li> (1,6 MB) era montada e refiltrada para só então ser
  // recusada pela contagem (~460 ms de laço parado).
  const elementos = contarElementos(e.opcoes.conteudoHtml) + contarElementos(e.opcoes.capa?.html ?? '');
  if (elementos > config.PDF_ELEMENTOS_MAX) throw new ErroPdf('grande');
  if (medido > e.reservado) {
    const extra = e.carga.pdfMontagem.tentar(medido - e.reservado);
    if (!extra) throw new ErroPdf('ocupado');
    e.aoReservar(extra);
  }
  // (3) só as imagens que o papel usa, já medidas
  const embutidas = new Map<string, string>();
  await Promise.all(
    [...e.tamanhos]
      .filter(([, t]) => t > 0)
      .map(async ([c]) => embutidas.set(c, await dataUriDoUpload(config, c))),
  );
  const amb = {
    ...base,
    urlDe: (c: string) => embutidas.get(c) ?? '',
    refiltrar: e.carga.refiltragens.refiltrar,
  };
  const montado = montarPapel(e.opcoes, amb);
  await cederVez();
  // seg-10/pdf2-02: só no PDF do servidor, os styles sem as propriedades caras.
  const html = estilosParaPdf(montado.html);
  // carga2-02: o papel montado ainda cabe (rede de segurança barata da medida acima)
  if (Buffer.byteLength(html, 'utf8') > e.carga.o.pdfPapelMaxBytes) throw new ErroPdf('grande');
  await cederVez();
  const { bytesFora } = conferirImagens(html, {
    megapixelsPorImagem: config.PDF_IMAGEM_MAX_MP,
    megapixelsNoTotal: config.PDF_IMAGENS_MAX_MP,
  });
  // pdf-01: recusa barata pelo tamanho do texto, antes de abrir o navegador.
  if (bytesFora > limiteDoTexto) throw new ErroPdf('grande');
  await cederVez();
  // pdf2-01: e pela estrutura — o custo do Chromium é por elemento.
  if (contarElementos(html) > config.PDF_ELEMENTOS_MAX) throw new ErroPdf('grande');
  return { html, geometria: montado.geometria, org: amb.org };
}

/** Elementos (tags de abertura) do papel: o custo do Chromium é por elemento (pdf2-01). */
export function contarElementos(html: string): number {
  let n = 0;
  for (let i = html.indexOf('<'); i >= 0; i = html.indexOf('<', i + 1)) {
    const c = html.charCodeAt(i + 1);
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) n++;
  }
  return n;
}
