/**
 * Estados de carregamento e de falha das telas (o PHP não tinha: a página
 * vinha pronta do servidor). A API é atrasada ou derrubada pelo próprio
 * teste; sem service worker, para o teste poder responder no lugar dela.
 */
import { expect, test } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { entrar, vigiar } from './apoio/telas';

test.use({ serviceWorkers: 'block' });

test('lista: "Carregando…" enquanto a API responde; falha com "Tentar de novo"', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');

  let liberar: () => void = () => undefined;
  const espera = new Promise<void>((r) => (liberar = r));
  await page.route('**/app/api/intranet/documentos?*', async (rota) => {
    await espera;
    await rota.continue();
  });
  await page.goto('/app/intranet/documentos');
  await expect(page.getByRole('status').filter({ hasText: 'Carregando…' })).toBeVisible();
  liberar();
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.unroute('**/app/api/intranet/documentos?*');

  // Falha do servidor: a mensagem da API e o botão para tentar de novo.
  let falhar = true;
  await page.route('**/app/api/intranet/documentos?*', async (rota) => {
    if (!falhar) return rota.continue();
    return rota.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ erro: 'interno', mensagem: 'Erro interno do servidor.' }),
    });
  });
  vigia.permitir(/status of 500/);
  await page.reload();
  // Duas novas tentativas (1 s e 2 s) antes de desistir.
  await expect(page.getByRole('alert')).toContainText('Erro interno do servidor.', { timeout: 15_000 });
  falhar = false;
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Título' })).toBeVisible();
  vigia.conferir();
});

test('sem rede: a tela diz o que houve, em vez de ficar em branco', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/intranet/documentos');
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();
  await page.route('**/app/api/intranet/editor', (rota) => rota.abort('internetdisconnected'));
  vigia.permitir(/ERR_INTERNET_DISCONNECTED|Failed to load resource/);
  await page.getByRole('main').getByRole('link', { name: 'Novo documento' }).click();
  await expect(
    page.getByText('Sem conexão com o servidor. Verifique a rede e tente novamente.'),
  ).toBeVisible();
  vigia.conferir();
});

// Exclusivo: desliga todos os layouts, e o "Escrever no sistema" de quem
// estiver no formulário de Documentos ao lado fica desabilitado.
test(
  'nenhum layout de página ativo: aviso, select vazio e salvar desligado (R20)',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    const banco = abrirBanco();
    const [ativos] = (await banco.pool.query('SELECT id FROM intra_layouts WHERE active = 1')) as unknown as [
      { id: number }[],
    ];
    try {
      await banco.pool.query('UPDATE intra_layouts SET active = 0');
      await page.goto('/app/intranet/editor');
      await expect(page.getByText('Nenhum layout de página ativo. Cadastre um em')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Administração › Layouts de documentos' })).toHaveAttribute(
        'href',
        '/app/admin/layouts',
      );
      await expect(page.getByLabel('Layout de página (papel timbrado)').locator('option')).toHaveText([
        '(nenhum layout cadastrado)',
      ]);
      await expect(page.getByRole('button', { name: 'Salvar documento' })).toBeDisabled();
    } finally {
      if (ativos.length)
        await banco.pool.query('UPDATE intra_layouts SET active = 1 WHERE id IN (?)', [
          ativos.map((a) => a.id),
        ]);
      await banco.encerrar();
    }
    vigia.conferir();
  },
);
