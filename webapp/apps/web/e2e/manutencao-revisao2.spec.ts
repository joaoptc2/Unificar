/**
 * Manutenção (parte a) — regressões da revisão 2 nas telas
 * (docs/porte-manutencao.md §16.10), com o gesto da pessoa:
 *
 *  - web2-01: duas abas na mesma OS; a peça lançada numa recarrega os campos
 *    que a pessoa não mexeu (o que a outra aba gravou não se perde ao salvar);
 *  - web2-02: o resultado da peça sem estoque, da assinatura em branco e da
 *    Nova OS aparece à vista, com o foco, e não some em 5 s (1280 e 390 px);
 *  - web2-03: o QR do local sem rede, com 500 ou 429 não diz "QR inválido" e
 *    tem "Tentar de novo"; volta sozinho quando a rede volta;
 *  - web2-04: no status da lista, a seta do teclado não grava; o "Aplicar" grava;
 *  - web2-05: quem só vê chega aos campos da OS pelo Tab e rola a descrição;
 *  - web2-06: nenhuma violação de CSP (script-src eval) nas telas;
 *  - fid2-01: a etiqueta aberta sem sessão volta a ela depois do login;
 *  - fid2-03: a hora que não existe em São Paulo sai como no PHP.
 */
import { expect, test, type Page } from '@playwright/test';
import { MAN, TOKENS, idDaOs, idDoEquipamento } from './apoio/manutencao';
import { CONTAS, SENHA } from './apoio/contas';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso, avisoDaAcao, comBanco, linha } from './apoio/telasManutencao';

/** Cria uma OS pela API (com a sessão da página) e devolve o id. */
async function novaOs(page: Page, titulo: string, extra: Record<string, unknown> = {}): Promise<number> {
  const r = await chamarApi(page, 'POST', '/manutencao/os', {
    titulo,
    tipo: 'corrective',
    prioridade: 'medium',
    ...extra,
  });
  expect(r.status, JSON.stringify(r.json)).toBeLessThan(300);
  return (r.json as { id: number }).id;
}

/** Escolhe no seletor de peças a opção que contém `nome` (o saldo no rótulo muda de um teste a outro). */
async function escolherPeca(page: Page, nome: string): Promise<void> {
  const pecas = page.locator('.card').filter({ hasText: 'Peças Utilizadas' });
  const valor = await pecas
    .getByLabel('Peça', { exact: true })
    .locator('option', { hasText: nome })
    .first()
    .getAttribute('value');
  expect(valor, `opção da peça ${nome}`).not.toBeNull();
  await pecas.getByLabel('Peça', { exact: true }).selectOption(valor ?? '');
}

const pecasDa = (page: Page) => page.locator('.card').filter({ hasText: 'Peças Utilizadas' });

test('web2-01: a peça lançada numa aba recarrega o que a outra gravou; salvar não apaga', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  const titulo = unico('Duas abas');
  const id = await novaOs(page, titulo);
  await page.goto(`/app/manutencao/os/${id}`);
  const b = await context.newPage();
  await b.goto(`/app/manutencao/os/${id}`);
  await b.getByLabel('Solução', { exact: true }).fill('Trocado o sifão (aba B)');
  await b.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(b, 'OS atualizada!')).toBeVisible();

  // A aba A, aberta antes, lança uma peça: o detalhe chega de novo.
  await escolherPeca(page, MAN.pecas.filtro);
  await pecasDa(page).getByLabel('Quantidade', { exact: true }).fill('1');
  await pecasDa(page).getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecasDa(page), 'Peça adicionada.')).toBeVisible();
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('Trocado o sifão (aba B)');
  await page.getByLabel('Observação', { exact: true }).fill('Observação da aba A');
  await page.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(page, 'OS atualizada!')).toBeVisible();
  const gravada = await linha<{ solution: string | null; observation: string | null }>(
    'SELECT solution, observation FROM man_service_orders WHERE id = ?',
    [id],
  );
  expect(gravada).toEqual({ solution: 'Trocado o sifão (aba B)', observation: 'Observação da aba A' });

  // Campo que a pessoa já mexeu e a outra aba também gravou: fica o texto
  // dela, e a tela avisa antes de salvar por cima.
  await page.goto(`/app/manutencao/os/${id}`);
  await page.getByLabel('Solução', { exact: true }).fill('Texto da aba A, ainda não salvo');
  await b.goto(`/app/manutencao/os/${id}`);
  await b.getByLabel('Solução', { exact: true }).fill('Outro texto salvo na aba B');
  await b.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(b, 'OS atualizada!')).toBeVisible();
  await escolherPeca(page, MAN.pecas.filtro);
  await pecasDa(page).getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecasDa(page), 'Peça adicionada.')).toBeVisible();
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('Texto da aba A, ainda não salvo');
  await expect(page.getByRole('alert').filter({ hasText: /alterada em outra tela: Solução/ })).toBeVisible();
  vigia.conferir();
});

for (const largura of [1280, 390]) {
  test(`web2-02 (${largura} px): peça sem estoque e assinatura em branco — o aviso à vista, com o foco, sem sumir`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: largura, height: largura === 390 ? 844 : 720 });
    const vigia = vigiar(page);
    // A recusa esperada (409 da peça sem estoque, 422 da assinatura em branco).
    vigia.permitir(/status of (409|422)/);
    await entrar(page, 'manGestor');
    const titulo = unico(`Aviso à vista ${largura}`);
    const id = await novaOs(page, titulo);
    // Em andamento, para o quadro da assinatura aparecer.
    expect(
      (await chamarApi(page, 'POST', `/manutencao/os/${id}/status`, { status: 'in_progress' })).status,
    ).toBe(200);
    await page.goto(`/app/manutencao/os/${id}`);
    await escolherPeca(page, MAN.pecas.fusivel);
    await pecasDa(page).getByLabel('Quantidade', { exact: true }).fill('99');
    const botao = pecasDa(page).getByRole('button', { name: 'Adicionar Peça' });
    await botao.scrollIntoViewIfNeeded();
    await botao.click();
    const alerta = avisoDaAcao(pecasDa(page), 'Estoque insuficiente para esta peça.');
    await expect(alerta).toBeInViewport();
    await expect(alerta).toBeFocused();
    await page.waitForTimeout(5600);
    await expect(alerta).toBeVisible();

    const quadro = page.locator('.card').filter({ hasText: 'Assinatura Digital' });
    await quadro.getByRole('button', { name: 'Salvar Assinatura' }).scrollIntoViewIfNeeded();
    await quadro.getByRole('button', { name: 'Salvar Assinatura' }).click();
    const invalida = avisoDaAcao(quadro, 'Assinatura inválida.');
    await expect(invalida).toBeInViewport();
    await expect(invalida).toBeFocused();
    vigia.conferir();
  });
}

test('web2-02 (390 px): erro da Nova OS — o alerta da janela recebe o foco e fica à vista', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/os');
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill('x'.repeat(300));
  await janela.getByRole('button', { name: 'Criar OS' }).scrollIntoViewIfNeeded();
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  const erro = janela.getByRole('alert').filter({ hasText: 'O título pode ter até 255 caracteres.' });
  await expect(erro).toBeInViewport();
  await expect(erro).toBeFocused();
  vigia.conferir();
});

test.describe('web2-03', () => {
  // Sem o service worker: com ele no meio, page.route não vê o pedido da página.
  test.use({ serviceWorkers: 'block' });

  test('web2-03: o QR do local sem rede, com 500 ou 429 tem "Tentar de novo"; só o 404 é "QR Code inválido"', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/Failed to load resource|net::ERR_FAILED|status of (429|500|404)/);
    const url = `/app/publico/manutencao/local?token=${TOKENS.local}`;
    const api = '**/app/api/publico/manutencao/locais?*';
    for (const [nome, resposta] of [
      ['500', { status: 500, body: JSON.stringify({ erro: 'erro', mensagem: 'Falha no servidor.' }) }],
      [
        '429',
        {
          status: 429,
          body: JSON.stringify({ erro: 'muitas_requisicoes', mensagem: 'Muitas requisições.' }),
        },
      ],
    ] as const) {
      await page.route(api, (r) => r.fulfill({ ...resposta, contentType: 'application/json' }));
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 }), nome).toHaveText('Não foi possível carregar');
      await expect(page.getByRole('heading', { name: 'QR Code inválido' })).toHaveCount(0);
      await page.unroute(api);
      await page.getByRole('button', { name: 'Tentar de novo' }).click();
      await expect(page.getByRole('heading', { name: MAN.locais.ativo })).toBeVisible();
    }
    // Sem rede: o mesmo; quando a rede volta, a página carrega sozinha.
    await page.route(api, (r) => r.abort('internetdisconnected'));
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Não foi possível carregar');
    await expect(page.getByText('Sem conexão com o servidor.')).toBeVisible();
    await page.unroute(api);
    await context.setOffline(true);
    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: MAN.locais.ativo })).toBeVisible();
    // O token que não existe continua com o texto do PHP.
    await page.goto(`/app/publico/manutencao/local?token=${'f'.repeat(32)}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('QR Code inválido');
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0);
    vigia.conferir();
  });
});

test('web2-04: na lista, a seta do teclado não grava o status; o "Aplicar" grava uma vez', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  const titulo = unico('Status pelo teclado');
  const id = await novaOs(page, titulo);
  expect((await chamarApi(page, 'POST', `/manutencao/os/${id}/status`, { status: 'completed' })).status).toBe(
    200,
  );
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith(`/manutencao/os/${id}/status`))
      posts.push(r.postData() ?? '');
  });
  await page.goto(`/app/manutencao/os?busca=${encodeURIComponent(titulo)}`);
  const linhaOs = page.locator('tbody tr').filter({ hasText: titulo });
  const status = linhaOs.getByRole('combobox', { name: /Status da OS/ });
  await expect(status).toHaveValue('completed');
  await status.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  expect(posts, 'a seta não grava').toEqual([]);
  await expect(status).toBeFocused();
  const gravado = async () =>
    (await linha<{ status: string }>('SELECT status FROM man_service_orders WHERE id = ?', [id]))?.status;
  expect(await gravado()).toBe('completed');
  const escolhido = await status.inputValue();
  expect(escolhido).not.toBe('completed');
  await page.keyboard.press('Tab');
  await expect(linhaOs.getByRole('button', { name: /^Aplicar/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(avisoDaAcao(linhaOs, 'Status atualizado!')).toBeFocused();
  expect(posts).toHaveLength(1);
  expect(await gravado()).toBe(escolhido);
  vigia.conferir();
});

test('web2-05: quem só vê chega aos campos da OS pelo Tab e rola a descrição longa pelo teclado', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  const descricao = Array.from({ length: 48 }, (_, i) => `Linha ${i + 1} da descrição longa da OS.`).join(
    '\n',
  );
  const id = await novaOs(page, unico('Descrição longa'), { descricao });
  const contexto = await browser.newContext();
  const leitor = await contexto.newPage();
  const vigiaLeitor = vigiar(leitor);
  try {
    await entrar(leitor, 'manVisualizador');
    await leitor.goto(`/app/manutencao/os/${id}`);
    const campo = leitor.getByLabel('Descrição', { exact: true });
    await expect(campo).toHaveJSProperty('readOnly', true);
    await expect(campo).toHaveJSProperty('disabled', false);
    await leitor.getByLabel('Título', { exact: true }).focus();
    let chegou = false;
    for (let i = 0; i < 12 && !chegou; i++) {
      await leitor.keyboard.press('Tab');
      chegou = await campo.evaluate((el) => el === document.activeElement);
    }
    expect(chegou, 'a descrição recebe o foco pelo Tab').toBe(true);
    await leitor.keyboard.press('PageDown');
    await expect.poll(() => campo.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    vigiaLeitor.conferir();
  } finally {
    await contexto.close();
  }
  vigia.conferir();
});

test('web2-06: nenhuma violação de CSP (eval) nas telas do app e na pública', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { violacoes: string[] };
    w.violacoes = [];
    document.addEventListener('securitypolicyviolation', (e) => w.violacoes.push(e.violatedDirective));
  });
  await entrar(page, 'manGestor');
  for (const rota of [
    '/app/manutencao/os',
    '/app/manutencao/equipamentos',
    `/app/publico/manutencao/local?token=${TOKENS.local}`,
  ]) {
    await page.goto(rota);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as unknown as { violacoes: string[] }).violacoes), rota).toEqual(
      [],
    );
  }
});

test('fid2-01: a etiqueta aberta sem sessão volta a ela, com a mesma query, depois do login', async ({
  page,
}) => {
  const id = await comBanco((pool) => idDoEquipamento(pool, MAN.equipamentos.monitor));
  await page.goto(`/app/api/manutencao/equipamentos/etiquetas?ids=${id}&tamanho=a4`);
  await expect(page).toHaveURL(/\/app\/entrar\?volta=/);
  await page.getByLabel('CPF, e-mail ou usuário').fill(CONTAS.manGestor.usuario);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/app/api/manutencao/equipamentos/etiquetas\\?ids=${id}&tamanho=a4$`),
  );
  await expect(page).toHaveTitle(/Etiquetas/);
});

test('fid2-03: OS criada na hora que não existiu em São Paulo aparece 1 h adiante, como no PHP', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  const eq = await comBanco((pool) => idDoEquipamento(pool, MAN.equipamentos.gerador));
  const titulo = unico('Virada do horário de verão');
  const id = await novaOs(page, titulo, { equipamentoId: String(eq) });
  await comBanco((pool) =>
    pool.query("UPDATE man_service_orders SET created_at = '2018-11-04 00:30:00' WHERE id = ?", [id]),
  );
  await page.goto(`/app/manutencao/equipamentos/${eq}`);
  const evento = page.locator('.man-timeline-item').filter({ hasText: titulo });
  await expect(evento).toContainText('04/11/2018 01:30');
  expect(await comBanco((pool) => idDaOs(pool, titulo))).toBe(id);
  vigia.conferir();
});
