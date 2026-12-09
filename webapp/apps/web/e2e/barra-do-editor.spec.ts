/**
 * A barra do editor nos dois lados (o editor do PHP, assets/core/doc-editor.js,
 * e o do app novo, componentes/editor/quill.ts): o seletor de fonte e o de
 * tamanho mostram o que vale no trecho onde está o cursor.
 *
 * Achado da navegação de 09/12/2026: as listas de fonte e de tamanho não
 * tinham opção padrão. O Quill punha no rótulo a primeira opção da lista
 * ("8pt") ao abrir o editor — com o texto em 11pt — e, depois de escolher um
 * tamanho num trecho, o rótulo ficava nele em qualquer lugar do texto (o
 * Quill 2 não limpa o rótulo quando o trecho não tem o formato). Agora as
 * duas listas começam por "Padrão" (a fonte e o tamanho do documento),
 * marcada onde o trecho não tem formato próprio; escolher "Padrão" tira o
 * formato do trecho, e os dois editores gravam o mesmo HTML.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { editorDoApp, editorDoPhp, entrarNoPhp, PHP, servirArquivosDoPhp } from './apoio/php';
import { entrar, vigiar } from './apoio/telas';

/** O texto que a pessoa vê no rótulo do seletor (o ::before do Quill). */
async function rotulo(barra: Locator, formato: 'font' | 'size'): Promise<string> {
  return barra
    .locator(`.ql-picker.ql-${formato} .ql-picker-label`)
    .evaluate((el) => getComputedStyle(el, '::before').content.replace(/^"|"$/g, ''));
}

async function percorrer(page: Page, { area, barra }: { area: Locator; barra: Locator }): Promise<string> {
  // ao abrir: o padrão do documento, não a primeira opção da lista
  await expect.poll(() => rotulo(barra, 'size')).toBe('Padrão');
  expect(await rotulo(barra, 'font')).toBe('Padrão');

  await area.click();
  await page.keyboard.type('simples');
  await page.keyboard.press('Enter');
  await page.keyboard.type('grande');
  await page.keyboard.press('Shift+Home');
  await barra.locator('.ql-picker.ql-size .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-size .ql-picker-item[data-value="14pt"]').click();
  expect(await rotulo(barra, 'size')).toBe('14pt');

  // o cursor no parágrafo sem tamanho próprio: o rótulo volta ao padrão
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('End');
  await expect.poll(() => rotulo(barra, 'size')).toBe('Padrão');

  // e volta ao 14pt no trecho que tem
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await expect.poll(() => rotulo(barra, 'size')).toBe('14pt');

  // escolher "Padrão" tira o tamanho do trecho
  await page.keyboard.press('Shift+Home');
  await barra.locator('.ql-picker.ql-size .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-size .ql-picker-item:not([data-value])').click();
  expect(await rotulo(barra, 'size')).toBe('Padrão');
  return area.evaluate((el) => el.innerHTML);
}

test('fonte e tamanho: o rótulo mostra o que vale no trecho, e "Padrão" tira o formato, nos dois editores', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  await servirArquivosDoPhp(context);

  await entrar(page, 'admin');
  await page.goto('/app/intranet/editor');
  const htmlApp = await percorrer(page, editorDoApp(page));

  await entrarNoPhp(page, 'admin');
  await page.goto(`${PHP}/index.php?m=intranet&page=editor`);
  const htmlPhp = await percorrer(page, editorDoPhp(page));

  expect(htmlApp).toBe('<p>simples</p><p>grande</p>');
  expect(htmlPhp).toBe(htmlApp);
  vigia.conferir();
});
