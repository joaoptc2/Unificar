/**
 * Crítica de completude do piloto (etapa de fechamento): dois caminhos do
 * PHP que não tinham teste nem estavam descritos nas divergências.
 *
 *  - Documento excluído por outra pessoa enquanto o editor está aberto
 *    (editor.php:81-84): o PHP avisa "Documento não encontrado." e volta à
 *    lista, perdendo o texto. Aqui o aviso é o mesmo, mas o texto continua
 *    na tela para ser copiado — a regra do D11 (o estado do formulário é do
 *    navegador); nada é gravado.
 *  - Formulário de um layout que não existe (admin_layouts.php:104-108): o
 *    PHP abre um "Novo layout" em branco (exige `create`) e, ao salvar, cria
 *    um layout novo; aqui a tela diz "Layout não encontrado." (D19).
 */
import { expect, test } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

test('documento excluído durante a edição: o aviso do PHP, sem gravar, e o texto fica na tela (D11)', async ({
  page,
}) => {
  test.skip(EXTERNO, 'exclui direto no banco do e2e');
  const vigia = vigiar(page);
  // O PUT recusado (404) aparece no console do navegador; é o caso do teste.
  vigia.permitir(/status of 404/);
  await entrar(page, 'admin');
  const titulo = unico('Excluido');
  const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo,
    conteudoHtml: '<p>texto original</p>',
  });
  const id = (criado.json as { id: number }).id;
  await page.goto(`/app/intranet/editor/${id}`);
  const editor = page.getByRole('textbox', { name: 'Conteúdo do documento' });
  await expect(editor).toContainText('texto original');
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' e o que eu digitei');

  // outra pessoa exclui o documento (a exclusão leva as versões junto)
  const banco = abrirBanco();
  try {
    await banco.pool.query('DELETE FROM intra_documents WHERE id = ?', [id]);
  } finally {
    await banco.encerrar();
  }

  await page.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Documento não encontrado.' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/intranet/editor/${id}$`));
  await expect(editor).toContainText('e o que eu digitei');
  await expect(page.getByRole('button', { name: 'Salvar documento' })).toBeEnabled();

  // nada foi gravado: nem o documento de volta, nem uma versão órfã
  const conferir = abrirBanco();
  try {
    const [docs] = (await conferir.pool.query('SELECT COUNT(*) n FROM intra_documents WHERE title = ?', [
      titulo,
    ])) as unknown as [{ n: number }[]];
    const [versoes] = (await conferir.pool.query(
      'SELECT COUNT(*) n FROM intra_document_versions WHERE document_id = ?',
      [id],
    )) as unknown as [{ n: number }[]];
    expect(Number(docs[0]!.n)).toBe(0);
    expect(Number(versoes[0]!.n)).toBe(0);
  } finally {
    await conferir.encerrar();
  }
  vigia.conferir();
});

test('formulário de um layout que não existe: "Layout não encontrado.", sem abrir um "Novo layout" (D19)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 404/);
  await entrar(page, 'admin');
  await page.goto('/app/admin/layouts/987654321');
  await expect(page.getByText('Layout não encontrado.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Novo layout' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salvar layout' })).toHaveCount(0);
  vigia.conferir();
});
