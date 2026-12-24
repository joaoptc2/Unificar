/**
 * Testes exclusivos: os que mudam o que os outros arquivos veem ao mesmo
 * tempo (desativar um módulo ou todos os layouts, o cron do PHP que notifica
 * todos os gestores, a migração pendente que põe o aviso em toda tela do
 * admin, a unidade padrão) e os que contam o que é de todos (as não lidas de
 * uma conta, os arquivos da pasta de uploads de Documentos).
 *
 * Com --workers=2 o Playwright roda dois arquivos lado a lado, e um teste
 * desses derrubava o vizinho conforme a ordem (o "3 não lidas" no lugar de 2,
 * o "Módulo não encontrado ou desativado." no meio da interoperação). O
 * playwright.config.ts põe os marcados num projeto à parte ("exclusivos-marcados"),
 * que só começa depois de todos os outros e roda um de cada vez:
 *
 *   test('...', { tag: EXCLUSIVO_TAG }, async ({ page }) => { ... });
 */
export const EXCLUSIVO_TAG = '@exclusivo';

/** O filtro do projeto (grep) e o do projeto comum (grepInvert). */
export const EXCLUSIVO = /@exclusivo\b/;
