/**
 * Revisão, rodada 1 do chat (docs/porte-chat.md §16): um teste por achado
 * das telas — os pedidos depois de sair em outra aba (web1-01), o canal que
 * reabria e levava o rascunho (web1-02), o Esc que fechava o painel
 * (web1-03), o anúncio repetido (web1-04), o foco ao fechar a gaveta
 * (web1-05), o combobox do compositor (web1-06), o contraste da barra
 * lateral (web1-07), a conversa direta criada por uma navegação (seg1-05), o
 * link antigo da lista que entrava no canal público (fid1-02), as não lidas
 * com teto e sem recontar no foco (carga1-03) e a thread em páginas
 * (carga1-06).
 *
 * Canais "e2e-" e mensagens das contas do chat saem no fim (apoio/chat.ts).
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import { Chat } from '@unificar/shared';
import { abrirBanco } from './apoio/banco';
import { abrirComo, compositor, criarCanal, enviar, idDe, limparChat, mensagem, sufixo } from './apoio/chat';
import { chamarApi, vigiar } from './apoio/telas';

const banco = abrirBanco();

test.describe.configure({ timeout: 120_000 });

test.afterAll(async () => {
  await limparChat(banco.pool);
  await banco.encerrar();
});

/** Os pedidos à API que a página faz a partir de agora. */
function contarPedidos(page: Page, filtro: (r: Request) => boolean = () => true) {
  const vistos: string[] = [];
  const ouvir = (r: Request) => {
    if (r.url().includes('/app/api/') && filtro(r)) vistos.push(`${r.method()} ${new URL(r.url()).pathname}`);
  };
  page.on('request', ouvir);
  return {
    vistos,
    parar: () => page.off('request', ouvir),
  };
}

/** A aba "volta ao foco" (o focusManager do TanStack Query ouve o visibilitychange). */
async function voltarAoFoco(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

test('web1-01: sair em outra aba não vira um laço de pedidos (Início e chat)', async ({ browser }) => {
  for (const tela of ['/app/', 'chat'] as const) {
    const { page, contexto } = await abrirComo(browser, 'chatAna');
    if (tela === 'chat') {
      const id = await criarCanal(page, `e2e-laco-${sufixo()}`);
      await page.goto(`/app/chat/canal/${id}`);
      await expect(compositor(page)).toBeVisible();
    } else {
      await page.goto(tela);
      await expect(page.locator('[data-teste="sino"]')).toBeVisible();
    }
    // A outra aba (mesmos cookies) sai.
    const outra = await contexto.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
    await outra.close();

    const pedidos = contarPedidos(page);
    // A aba volta ao foco: o feed do sino pergunta e recebe 401.
    await voltarAoFoco(page);
    await page.waitForTimeout(10_000);
    pedidos.parar();
    // Antes: o 401 do feed revalidava o /me, o /me fazia o sino pedir o feed
    // de novo, e os dois giravam — centenas de pedidos em 10 s.
    expect(pedidos.vistos.length, pedidos.vistos.join('\n')).toBeLessThanOrEqual(12);
    await expect(page.getByText('Sua sessão terminou', { exact: false }).first()).toBeVisible();
    await contexto.close();
  }
});

test('web1-02: o rascunho fica e o canal abre uma vez só, mesmo com o shell redesenhando', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const vigia = vigiar(contexto);
  const id = await criarCanal(page, `e2e-rascunho-${sufixo()}`);
  const aberturas = contarPedidos(
    page,
    (r) => r.method() === 'GET' && new URL(r.url()).pathname === `/app/api/chat/canais/${id}`,
  );
  await page.goto(`/app/chat/canal/${id}`);
  const caixa = compositor(page);
  await caixa.click();
  await caixa.pressSequentially('rascunho que não pode sumir');
  // O menu da pessoa no topo redesenha o shell (o contexto das telas muda).
  const menuDaPessoa = page.locator('.portal-avatar').locator('xpath=..');
  for (let i = 0; i < 3; i++) {
    await menuDaPessoa.click();
    await menuDaPessoa.click();
  }
  await page.waitForTimeout(2500);
  await expect(compositor(page)).toHaveValue('rascunho que não pode sumir');
  expect(aberturas.vistos).toHaveLength(1);
  aberturas.parar();
  vigia.conferir();
  await contexto.close();
});

test('web1-03: Esc nas menções e na edição não fecha o painel; com o foco no painel, fecha', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const biaId = await idDe(banco.pool, 'chatBia');
  const id = await criarCanal(page, `e2e-esc-${sufixo()}`, { membros: [biaId] });
  await page.goto(`/app/chat/canal/${id}`);
  await enviar(page, 'mensagem para editar');
  await expect(mensagem(page, 'mensagem para editar')).not.toHaveClass(/message-pending/);

  await page.getByRole('button', { name: /^Membros/ }).click();
  const painel = page.locator('#chatPanel');
  await expect(painel).toBeVisible();

  // Menções abertas no compositor: o Esc fecha só a lista.
  const caixa = compositor(page);
  await caixa.click();
  await caixa.pressSequentially('@Bia');
  await expect(page.getByRole('option', { name: /Bia Conversa/ })).toBeVisible();
  await caixa.press('Escape');
  await expect(page.getByRole('option', { name: /Bia Conversa/ })).toHaveCount(0);
  await expect(painel).toBeVisible();
  await caixa.fill('');

  // A caixa de edição de uma mensagem: o Esc cancela a edição.
  const m = mensagem(page, 'mensagem para editar');
  await m.hover();
  await m.getByRole('button', { name: 'Editar', exact: true }).click();
  const edicao = page.getByRole('textbox', { name: 'Editar mensagem' });
  await expect(edicao).toBeFocused();
  await edicao.press('Escape');
  await expect(edicao).toHaveCount(0);
  await expect(painel).toBeVisible();

  // Esc com o foco fora do painel (o compositor, sem nada aberto): o painel fica.
  await caixa.click();
  await caixa.press('Escape');
  await expect(painel).toBeVisible();

  // Com o foco dentro do painel, o Esc fecha.
  await painel.locator('#panelTitle').focus();
  await page.keyboard.press('Escape');
  await expect(painel).toHaveCount(0);
  await contexto.close();
});

test('web1-04: a mesma pessoa manda duas mensagens — a região viva anuncia as duas', async ({ browser }) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const id = await criarCanal(ana.page, `e2e-anuncio-${sufixo()}`, {
    membros: [await idDe(banco.pool, 'chatBia')],
  });
  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(compositor(ana.page)).toBeVisible();
  // Cada texto não vazio que a região viva recebe (o que o leitor de tela anuncia).
  await ana.page.evaluate(() => {
    const regiao = document.querySelector('#chatMain > [aria-live="polite"]')!;
    const w = window as unknown as { anuncios: string[] };
    w.anuncios = [];
    new MutationObserver(() => {
      const t = regiao.textContent ?? '';
      if (t !== '') w.anuncios.push(t);
    }).observe(regiao, { childList: true, characterData: true, subtree: true });
  });
  await bia.page.goto(`/app/chat/canal/${id}`);
  await enviar(bia.page, 'primeira da Bia');
  await expect(mensagem(ana.page, 'primeira da Bia')).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => ana.page.evaluate(() => (window as unknown as { anuncios: string[] }).anuncios.length))
    .toBe(1);
  await enviar(bia.page, 'segunda da Bia');
  await expect(mensagem(ana.page, 'segunda da Bia')).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => ana.page.evaluate(() => (window as unknown as { anuncios: string[] }).anuncios))
    .toEqual(['Nova mensagem de Bia Conversa.', 'Nova mensagem de Bia Conversa.']);
  await ana.contexto.close();
  await bia.contexto.close();
});

test('web1-05 e web1-06: a gaveta devolve o foco a quem abriu; o compositor é um combobox', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna', { largura: 390, altura: 800 });
  const id = await criarCanal(page, `e2e-gaveta-${sufixo()}`);
  await page.goto(`/app/chat/canal/${id}`);
  await expect(page.getByRole('combobox', { name: /^Mensagem para #e2e-gaveta-/ })).toBeVisible();

  const abrir = page.locator('.channel-header').getByRole('button', { name: 'Abrir lista de conversas' });
  await abrir.click();
  await expect(page.locator('#chatSidebar')).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#chatSidebar')).not.toHaveClass(/open/);
  await expect(abrir).toBeFocused();
  await contexto.close();
});

/** Razão de contraste do WCAG entre duas cores rgb()/rgba() do getComputedStyle. */
function contraste(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

test('web1-07: títulos das seções, "nada aqui" e o placeholder do filtro com contraste de 4,5:1', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  await page.goto('/app/chat');
  const barra = page.locator('#chatSidebar');
  await expect(barra.locator('.section-title').first()).toBeVisible();
  const fundo = await barra.evaluate((e) => getComputedStyle(e).backgroundColor);
  for (const seletor of ['.section-title', '.sidebar-empty']) {
    const alvo = barra.locator(seletor).first();
    if ((await alvo.count()) === 0) continue;
    const cor = await alvo.evaluate((e) => getComputedStyle(e).color);
    expect(contraste(cor, fundo), `${seletor}: ${cor} em ${fundo}`).toBeGreaterThanOrEqual(4.5);
  }
  const filtro = barra.getByRole('textbox', { name: 'Filtrar conversas' });
  const [corDoPlaceholder, fundoDoCampo] = await filtro.evaluate((e) => [
    getComputedStyle(e, '::placeholder').color,
    getComputedStyle(e).backgroundColor,
  ]);
  expect(
    contraste(corDoPlaceholder, fundoDoCampo),
    `placeholder: ${corDoPlaceholder}`,
  ).toBeGreaterThanOrEqual(4.5);
  await contexto.close();
});

test('seg1-05: /chat/direta/:id vindo de fora pede confirmação antes de criar a conversa', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const moaId = await idDe(banco.pool, 'chatMod');
  const criacoes = contarPedidos(
    page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/app/api/chat/diretas',
  );
  // Uma navegação de fora (outro site, favorito, o endereço antigo traduzido).
  await page.goto(`/app/chat/direta/${moaId}`);
  await expect(page.getByRole('button', { name: 'Abrir conversa' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(criacoes.vistos).toHaveLength(0);
  const [diretas] = (await banco.pool.query(
    `SELECT COUNT(*) AS n FROM chat_channels c
      WHERE c.type = 'direct'
        AND EXISTS (SELECT 1 FROM chat_channel_members m WHERE m.channel_id = c.id AND m.user_id = ?)
        AND EXISTS (SELECT 1 FROM chat_channel_members m WHERE m.channel_id = c.id AND m.user_id = ?)`,
    [moaId, await idDe(banco.pool, 'chatAna')],
  )) as unknown as [{ n: number }[]];
  expect(Number(diretas[0]!.n)).toBe(0);
  // Confirmada, abre.
  await page.getByRole('button', { name: 'Abrir conversa' }).click();
  await expect(page).toHaveURL(/\/app\/chat\/canal\/\d+$/);
  expect(criacoes.vistos).toHaveLength(1);
  criacoes.parar();
  await contexto.close();
});

test('fid1-02: o link antigo da lista do chat (entrar=0) não entra no canal público', async ({ browser }) => {
  const bia = await abrirComo(browser, 'chatBia');
  const ana = await abrirComo(browser, 'chatAna');
  const id = await criarCanal(bia.page, `e2e-sem-entrar-${sufixo()}`, { tipo: 'public' });
  const anaId = await idDe(banco.pool, 'chatAna');
  const entradas = contarPedidos(
    ana.page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === `/app/api/chat/canais/${id}/entrar`,
  );
  // O tradutor leva index.php?m=chat&page=chat&channel_id=N a este endereço.
  await ana.page.goto(`/app/chat/canal/${id}?entrar=0`);
  await expect(ana.page).toHaveURL(/\/app\/chat$/);
  await expect(ana.page.getByText(Chat.MENSAGENS_CHAT.canalNaoEncontradoOuNaoParticipa)).toBeVisible();
  expect(entradas.vistos).toHaveLength(0);
  const [membro] = (await banco.pool.query(
    'SELECT COUNT(*) AS n FROM chat_channel_members WHERE channel_id = ? AND user_id = ?',
    [id, anaId],
  )) as unknown as [{ n: number }[]];
  expect(Number(membro[0]!.n)).toBe(0);
  // O action=channel (o "Abrir" do Explorar) continua entrando.
  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(ana.page.locator('.channel-title')).toContainText('e2e-sem-entrar-');
  entradas.parar();
  await bia.contexto.close();
  await ana.contexto.close();
});

test('carga1-03: não lidas acima do teto mostram 999+, e a lista não volta a cada foco na aba', async ({
  browser,
}) => {
  const bia = await abrirComo(browser, 'chatBia');
  const anaId = await idDe(banco.pool, 'chatAna');
  const biaId = await idDe(banco.pool, 'chatBia');
  const nome = `e2e-teto-${sufixo()}`;
  const id = await criarCanal(bia.page, nome, { membros: [anaId] });
  await banco.pool.query(
    `INSERT INTO chat_messages (channel_id, user_id, content) SELECT ?, ?, 'muitas' FROM seq_1_to_${Chat.TETO_NAO_LIDAS + 5}`,
    [id, biaId],
  );
  await bia.contexto.close();

  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const listas = contarPedidos(
    page,
    (r) => r.method() === 'GET' && new URL(r.url()).pathname === '/app/api/chat/canais',
  );
  await page.goto('/app/chat');
  const item = page.locator(`#chatSidebar .channel-item[data-channel-id="${id}"]`);
  await expect(item.locator('.badge-unread')).toContainText(`${Chat.TETO_NAO_LIDAS - 1}+`);
  await expect(item.locator('.badge-unread')).toContainText(`mais de ${Chat.TETO_NAO_LIDAS - 1} não lidas`);
  await expect.poll(() => listas.vistos.length).toBe(1);
  for (let i = 0; i < 3; i++) {
    await voltarAoFoco(page);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(1000);
  expect(listas.vistos).toHaveLength(1);
  listas.parar();
  await contexto.close();
});

test('carga1-06: a thread vem em páginas e carrega as respostas anteriores', async ({ browser }) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const anaId = await idDe(banco.pool, 'chatAna');
  const id = await criarCanal(page, `e2e-thread-${sufixo()}`);
  const total = Chat.RESPOSTAS_POR_PAGINA + 20;
  const [r] = (await banco.pool.query(
    "INSERT INTO chat_messages (channel_id, user_id, content, reply_count) VALUES (?, ?, 'pai da thread longa', ?)",
    [id, anaId, total],
  )) as unknown as [{ insertId: number }];
  await banco.pool.query(
    `INSERT INTO chat_messages (channel_id, user_id, parent_id, content)
     SELECT ?, ?, ?, CONCAT('resposta ', LPAD(seq, 3, '0')) FROM seq_1_to_${total}`,
    [id, anaId, r.insertId],
  );
  await page.goto(`/app/chat/canal/${id}`);
  const pai = mensagem(page, 'pai da thread longa');
  await pai.getByRole('button', { name: new RegExp(`${total} respostas`) }).click();
  const respostas = page.locator('#threadReplies .thread-msg');
  await expect(respostas).toHaveCount(Chat.RESPOSTAS_POR_PAGINA);
  await expect(respostas.last()).toContainText(`resposta ${String(total).padStart(3, '0')}`);
  await page.getByRole('button', { name: 'Carregar respostas anteriores' }).click();
  await expect(respostas).toHaveCount(total);
  await expect(respostas.first()).toContainText('resposta 001');
  await expect(page.getByRole('button', { name: 'Carregar respostas anteriores' })).toHaveCount(0);
  await contexto.close();
});
