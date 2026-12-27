/**
 * Notas pessoais (modules/meu/pages/notas.php; docs/porte-meu-espaco.md
 * MS36–MS45). O conteúdo passa pelo sanitizador de HTML do núcleo no
 * servidor (packages/documentos, porte do HtmlSanitizer); aqui ficam a
 * paleta, o corte antes do sanitizador e a forma da resposta.
 */
import { z } from 'zod';
import {
  CampoAparado,
  CampoMeu,
  DataHoraBanco,
  IdRegistro,
  LIMITES_MEU,
  cortarCaracteres,
  cortarOuNulo,
  textoDoCampo,
} from './comum';

/** Paleta fixa (MEU_NOTA_CORES, notas.php:12); '' = sem cor. */
export const PALETA_NOTAS = ['', '#fff8c5', '#dcffe4', '#dbeafe', '#fae8ff', '#ffe4e6'] as const;

export const NotaEntrada = z.object({
  titulo: CampoAparado,
  /** HTML como veio do editor; o servidor corta em 200 000 e sanitiza. */
  conteudo: CampoMeu,
  /** Fora da paleta (ou não texto) → sem cor (notas.php:35-36). */
  cor: CampoMeu,
});
export type NotaEntrada = z.infer<typeof NotaEntrada>;

/** O que o servidor faz ANTES do sanitizador: título e corte do conteúdo (notas.php:23-36). */
export function prepararNota(n: NotaEntrada): {
  titulo: string | null;
  conteudoBruto: string;
  cor: string | null;
} {
  const corLida =
    typeof n.cor === 'string' && (PALETA_NOTAS as readonly string[]).includes(n.cor) ? n.cor : '';
  return {
    titulo: cortarOuNulo(n.titulo, LIMITES_MEU.caracteresTitulo),
    conteudoBruto: cortarCaracteres(textoDoCampo(n.conteudo), LIMITES_MEU.caracteresNota),
    cor: corLida === '' ? null : corLida,
  };
}

/** Lista: fixadas primeiro, depois as mexidas mais recentemente (meu_notas). */
export const ConsultaNotas = z.object({
  arquivadas: z.string().max(5).optional(),
  /** Onde começa a página (revisão 1; `inicioDaLista`). */
  inicio: z.string().max(20).optional(),
});

export const NotaResposta = z.object({
  id: IdRegistro,
  titulo: z.string().nullable(),
  /** HTML já sanitizado (como gravado). */
  conteudo: z.string().nullable(),
  cor: z.string().nullable(),
  fixada: z.boolean(),
  arquivada: z.boolean(),
  atualizadaEm: DataHoraBanco,
});
export type NotaResposta = z.infer<typeof NotaResposta>;

export const ListaNotasResposta = z.object({
  notas: z.array(NotaResposta),
  totalArquivadas: z.number().int().nonnegative(),
  /**
   * A lista vem em páginas por orçamento de bytes (revisão 1, carga1-05
   * estendido; LIMITES_MEU.notasPorPagina e bytesPorPaginaDaLista): há mais
   * depois desta? E onde começa a próxima.
   */
  temMais: z.boolean(),
  proximo: z.number().int().nonnegative(),
});
export type ListaNotasResposta = z.infer<typeof ListaNotasResposta>;
