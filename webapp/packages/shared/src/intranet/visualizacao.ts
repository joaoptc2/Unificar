/**
 * Contratos da visualização, impressão, PDF do servidor e cópia pública
 * (modules/intranet/pages/render.php).
 *
 * A página do documento (o papel timbrado) é HTML servido pela API com CSP
 * própria e mostrado pela tela num iframe; a barra de ações fica na tela, fora
 * do documento (docs/piloto-intranet.md, §3 e D7). Por isso cada página tem
 * duas rotas: os dados da barra (JSON) e o documento (text/html).
 */
import { z } from 'zod';
import { IdRegistro, inteiroPhp } from './comum';

/**
 * (int) $_GET['v'] do PHP: ausente, lixo ou ≤ 0 = a versão atual. Igual à
 * atual também é "a atual" (não exige history.view). A leitura é a do PHP
 * (inteiroPhp, conferido contra o PHP): "1abc" é 1, "1.5" é 1, "0x1" é 0 —
 * o Number() do JavaScript lia "0x1" como 1 e "1abc" como lixo (fid-06).
 * Parâmetro repetido (?v=1&v=2): vale o último, como no $_GET.
 */
export const VersaoPedida = z
  .preprocess((v: unknown) => {
    const texto: unknown = Array.isArray(v) ? (v as unknown[])[v.length - 1] : v;
    if (typeof texto === 'string') return inteiroPhp(texto);
    return typeof texto === 'number' ? inteiroPhp(String(texto)) : 0;
  }, z.number().int())
  .catch(0);

/** 'ver' = page=view (documents.view); 'imprimir' = page=print (documents.export) e imprime sozinho. */
export const ModoPagina = z.enum(['ver', 'imprimir']);
export type ModoPagina = z.infer<typeof ModoPagina>;

/** GET /intranet/documentos/:id/visualizacao e GET /intranet/documentos/:id/pagina */
export const ConsultaPaginaDocumento = z.object({
  modo: ModoPagina.default('ver'),
  v: VersaoPedida,
});
export type ConsultaPaginaDocumento = z.input<typeof ConsultaPaginaDocumento>;

/** Dados da barra de ações da visualização/impressão. */
export const VisualizacaoDocumento = z.object({
  id: IdRegistro,
  /** Título da versão exibida. */
  titulo: z.string(),
  /** Versão exibida: a pedida, ou a atual quando a pedida não existe (sem aviso, como no PHP). */
  versao: z.number().int().nonnegative(),
  versaoAtual: z.number().int().nonnegative(),
  /** Selo "versão do histórico". */
  versaoDoHistorico: z.boolean(),
  /** Botões "Salvar em PDF / Imprimir" e "Baixar PDF" (documents.export). */
  podeExportar: z.boolean(),
  /** Link "Editar": documents.edit e versão atual. */
  podeEditar: z.boolean(),
});
export type VisualizacaoDocumento = z.infer<typeof VisualizacaoDocumento>;

/** GET /intranet/documentos/:id/pdf — recurso novo (documents.export). */
export const ConsultaPdf = z.object({ v: VersaoPedida });
export type ConsultaPdf = z.input<typeof ConsultaPdf>;

/**
 * GET /publico/intranet/documento e GET /publico/intranet/documento/pagina
 *
 * O token vai na query, e não no caminho: o log do Node e o do Nginx gravam
 * o caminho, nunca a query (o mesmo motivo do formato de log do Nginx). O
 * servidor aplica o filtro do PHP (só [a-f0-9]) antes de procurar.
 */
export const ConsultaCopiaPublica = z.object({
  token: z.string().max(256).default(''),
});
export type ConsultaCopiaPublica = z.input<typeof ConsultaCopiaPublica>;

/** Barra da cópia pública: só o título (e o botão de imprimir). */
export const CopiaPublicaResposta = z.object({
  titulo: z.string(),
});
export type CopiaPublicaResposta = z.infer<typeof CopiaPublicaResposta>;
