/**
 * Catálogos do motor de layouts de documentos (Core\DocLayout) que não
 * dependem do banco: tamanhos de página, fontes e tamanhos de fonte padrão,
 * limites do cadastro de layouts.
 *
 * Os layouts são do NÚCLEO (tabela intra_layouts, Administração >
 * Padronização > Layouts de documentos) e servem também aos módulos
 * Documentos, RH e Planejamento. Moram aqui porque o piloto da Intranet é o
 * primeiro a migrar; quem migrar depois importa daqui.
 *
 * Valores copiados de core/src/DocLayout.php (pageSizes, defaultFonts,
 * defaultSizes) e core/controllers/admin_layouts.php (limites); o teste
 * diferencial confere com o PHP.
 */
import { z } from 'zod';

/** DocLayout::pageSizes(): largura × altura em mm, em retrato. A ordem é a do select. */
export const TAMANHOS_PAGINA = {
  A4: { rotulo: 'A4 (210 × 297 mm)', largura: 210, altura: 297 },
  A3: { rotulo: 'A3 (297 × 420 mm)', largura: 297, altura: 420 },
  A5: { rotulo: 'A5 (148 × 210 mm)', largura: 148, altura: 210 },
  Letter: { rotulo: 'Carta (216 × 279 mm)', largura: 216, altura: 279 },
  Oficio: { rotulo: 'Ofício (216 × 330 mm)', largura: 216, altura: 330 },
} as const;

export const TamanhoPagina = z.enum(['A4', 'A3', 'A5', 'Letter', 'Oficio']);
export type TamanhoPagina = z.infer<typeof TamanhoPagina>;

export const Orientacao = z.enum(['portrait', 'landscape']);
export type Orientacao = z.infer<typeof Orientacao>;

/** intra_layouts.kind: capa e páginas, só páginas (corpo) ou só capa. */
export const UsoLayout = z.enum(['both', 'page', 'cover']);
export type UsoLayout = z.infer<typeof UsoLayout>;

/** Rótulos da coluna "Uso" da lista de layouts (admin_layouts.php:41). */
export const ROTULOS_USO_LAYOUT: Record<UsoLayout, string> = {
  both: 'Capa e páginas',
  page: 'Páginas',
  cover: 'Capa',
};

/** Rótulos do select "Uso do layout" do formulário (admin_layouts.php:147). */
export const OPCOES_USO_LAYOUT: Record<UsoLayout, string> = {
  both: 'Capa e páginas',
  page: 'Somente páginas (corpo)',
  cover: 'Somente capa',
};

/** DocLayout::defaultFonts(): fontes oferecidas quando o layout não restringe. */
export const FONTES_PADRAO = [
  'Arial',
  'Helvetica',
  'Calibri',
  'Cambria',
  'Times New Roman',
  'Georgia',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Segoe UI',
  'Garamond',
  'Courier New',
] as const;

/** DocLayout::defaultSizes(). */
export const TAMANHOS_FONTE_PADRAO = [
  '8pt',
  '9pt',
  '10pt',
  '11pt',
  '12pt',
  '14pt',
  '16pt',
  '18pt',
  '20pt',
  '24pt',
  '28pt',
  '36pt',
] as const;

/** Limites do cadastro (admin_layouts.php:398-405): margens 0..60 mm, cabeçalho/rodapé 0..80 mm. */
export const LIMITES_LAYOUT = {
  margemMaxMm: 60,
  alturaCabecalhoRodapeMaxMm: 80,
  margensPadrao: { superior: 20, direita: 15, inferior: 20, esquerda: 15 },
} as const;

/**
 * Imagens do layout (admin_layouts.php:417-420). `campoPhp` é o nome do
 * campo no PHP, que aparece nas mensagens de erro ("Imagem inválida em
 * "background"...") — o texto é o mesmo nos dois lados.
 */
export const IMAGENS_LAYOUT = {
  logo: { campoPhp: 'logo', bytesMax: 2 * 1024 * 1024, tipos: ['png', 'jpg', 'webp'] },
  fundo: { campoPhp: 'background', bytesMax: 5 * 1024 * 1024, tipos: ['png', 'jpg'] },
  fundoCapa: { campoPhp: 'cover_background', bytesMax: 5 * 1024 * 1024, tipos: ['png', 'jpg'] },
} as const;
export type ImagemLayout = keyof typeof IMAGENS_LAYOUT;

/**
 * Variáveis aceitas no cabeçalho, rodapé e capa (DocLayout::placeholders).
 * A ordem é a das telas do PHP.
 */
export const VARIAVEIS_LAYOUT = [
  '{{logo}}',
  '{{org}}',
  '{{titulo}}',
  '{{subtitulo}}',
  '{{codigo}}',
  '{{setor}}',
  '{{autor}}',
  '{{data}}',
  '{{versao}}',
] as const;
