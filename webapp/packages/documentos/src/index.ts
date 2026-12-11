/**
 * @unificar/documentos — o motor de documentos no papel timbrado, porte de
 * Core\DocLayout, Core\HtmlSanitizer e Core\CssSanitizer.
 *
 * Funções puras: texto entra, texto sai. Banco (seleção de layouts),
 * arquivos (imagens do layout) e o Chromium do PDF ficam na API
 * (apps/api/src/nucleo/documentos). Por isso este pacote serve igual à API,
 * ao worker (quando os cron de Documentos e RH migrarem) e à tela, que
 * importa só @unificar/documentos/layout (slugs e configuração do editor).
 */
export * from './php';
export * from './utf8';
export * from './layout';
export * from './sanitizarHtml';
export * from './sanitizarCss';
export * from './variaveis';
export * from './conteudoCss';
export * from './renderizar';
export * from './pdf';
