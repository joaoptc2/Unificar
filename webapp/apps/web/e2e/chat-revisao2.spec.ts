/**
 * Revisão, rodada 2 do chat (docs/porte-chat.md §17): um teste por achado
 * das telas — o histórico que não rolava (web2-01), o anúncio perdido da
 * mesma pessoa (web2-02), a troca de pessoa entre abas (web2-03), as ações
 * fora do alcance do teclado (web2-04), o rascunho apagado pelo `recarregar`
 * (web2-05), o reenvio sem as menções escolhidas (web2-06), o foco no <body>
 * ao fechar o painel e a edição (web2-07), o contraste fora da barra lateral
 * (web2-08) e o Tab atrás da gaveta no celular (web2-09). Mais um da rodada
 * final: a lista de menções que o fechar de uma saída anterior da caixa
 * levava (o web1-03 falhava de vez em quando por isso). E o da correção das
 * correções: os textos secundários seguem os tokens do portal num tema
 * escuro (vc-web-01).
 *
 * Canais "e2e-" e mensagens das contas do chat saem no fim (apoio/chat.ts).
 * Roda na faixa "chromium" (playwright.config.ts), que tem um worker: o
 * web2-06 dá por um instante o nome da Bia à conta da Moa (homônimos) e o
 * web2-03 sai e entra com as contas do chat — nenhum outro arquivo do chat
 * roda ao lado (o projeto "estado-global" do branch saiu na junção com o
 * principal, docs/porte-chat.md §19.9).
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { abrirComo, compositor, criarCanal, enviar, idDe, limparChat, mensagem, sufixo } from './apoio/chat';
import { CONTAS, SENHA } from './apoio/contas';
import { contraste, coresDe } from './apoio/contraste';
import { chamarApi } from './apoio/telas';

const banco = abrirBanco();

test.describe.configure({ timeout: 150_000 });

test.afterAll(async () => {
  await limparChat(banco.pool);
  await banco.encerrar();
});

/** Insere `n` raízes "linha 001".."linha n" da conta, a mais nova por último. */
async function semearRaizes(canal: number, autor: number, n: number): Promise<number[]> {
  await banco.pool.query(
    `INSERT INTO chat_messages (channel_id, user_id, content, created_at)
     SELECT ?, ?, CONCAT('linha ', LPAD(seq, 3, '0')), NOW() - INTERVAL (? - seq) MINUTE FROM seq_1_to_${n}`,
    [canal, autor, n + 5],
  );
  const [linhas] = (await banco.pool.query('SELECT id FROM chat_messages WHERE channel_id = ? ORDER BY id', [
    canal,
  ])) as unknown as [{ id: number }[]];
  return linhas.map((l) => Number(l.id));
}

/** A posição do topo de um elemento em relação ao topo da área que rola. */
async function topoNaLista(page: Page, texto: string): Promise<number> {
  return mensagem(page, texto)
    .first()
    .evaluate((el) => {
      const c = document.getElementById('messagesContainer')!;
      return el.getBoundingClientRect().top - c.getBoundingClientRect().top;
    });
}

test('web2-01: a lista rola até o topo, "Carregar anteriores" mantém a posição e "Ir para" mostra a fixada', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna', { largura: 1280, altura: 720 });
  const anaId = await idDe(banco.pool, 'chatAna');
  const id = await criarCanal(page, `e2e-rolar-${sufixo()}`);
  const ids = await semearRaizes(id, anaId, 120);
  // A 80 (entre as 50 carregadas, ~40 acima do fim) fixada.
  await banco.pool.query(
    'UPDATE chat_messages SET is_pinned = 1, pinned_by = ?, pinned_at = NOW() WHERE id = ?',
    [anaId, ids[79]],
  );
  await page.goto(`/app/chat/canal/${id}`);
  await expect(mensagem(page, 'linha 120')).toBeVisible();
  const container = page.locator('#messagesContainer');
  const medidas = await container.evaluate((c) => ({ altura: c.scrollHeight, visivel: c.clientHeight }));
  // Antes: scrollHeight igual a clientHeight — o que passava sobrava para cima, fora da área que rola.
  expect(medidas.altura, JSON.stringify(medidas)).toBeGreaterThan(medidas.visivel + 200);

  // "Ir para a mensagem" (painel das fixadas) leva a 080 para dentro da área visível.
  await page.getByRole('button', { name: /^Mensagens fixadas/ }).click();
  await page
    .locator('#chatPanel')
    .getByRole('button', { name: /^Ir para a mensagem de Ana Conversa/ })
    .click();
  const fixada = page.locator(`#msg-${ids[79]}`);
  await expect(fixada).toBeInViewport();
  await page.getByRole('button', { name: 'Fechar painel' }).click();

  // Rola até o topo: o botão aparece e responde; a posição de leitura fica.
  await container.evaluate((c) => (c.scrollTop = 0));
  const botao = page.getByRole('button', { name: 'Carregar mensagens anteriores' });
  await expect(botao).toBeInViewport();
  const antes = await topoNaLista(page, 'linha 071');
  await botao.click();
  await expect(page.locator('#messagesList .message')).toHaveCount(100);
  await expect(mensagem(page, 'linha 021')).toBeAttached();
  const depois = await topoNaLista(page, 'linha 071');
  expect(Math.abs(depois - antes), `antes ${antes}, depois ${depois}`).toBeLessThan(40);
  await contexto.close();
});

test('web2-02: seis mensagens seguidas da mesma pessoa — a região viva anuncia as seis', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const id = await criarCanal(ana.page, `e2e-anuncio6-${sufixo()}`, {
    membros: [await idDe(banco.pool, 'chatBia')],
  });
  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(compositor(ana.page)).toBeVisible();
  await bia.page.goto('/app/');
  // Cada mudança da região viva com texto (o que o leitor de tela anuncia).
  await ana.page.evaluate(() => {
    const regiao = document.querySelector('#chatMain > [aria-live="polite"]')!;
    const w = window as unknown as { anuncios: string[] };
    w.anuncios = [];
    new MutationObserver(() => {
      const t = regiao.textContent ?? '';
      if (t !== '') w.anuncios.push(t);
    }).observe(regiao, { childList: true, characterData: true, subtree: true });
  });
  // Cada uma chega num polling separado (a próxima sai depois de a Ana ver a anterior).
  for (let i = 1; i <= 6; i++) {
    const r = await chamarApi(bia.page, 'POST', `/chat/canais/${id}/mensagens`, { conteudo: `seguida ${i}` });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    await expect(mensagem(ana.page, `seguida ${i}`)).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => ana.page.evaluate(() => (window as unknown as { anuncios: string[] }).anuncios.length), {
        timeout: 5_000,
      })
      .toBe(i);
  }
  expect(await ana.page.evaluate(() => (window as unknown as { anuncios: string[] }).anuncios)).toEqual(
    Array(6).fill('Nova mensagem de Bia Conversa.'),
  );
  await ana.contexto.close();
  await bia.contexto.close();
});

test('web2-03: outra pessoa entra em outra aba — a conversa da anterior sai da tela', async ({ browser }) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  // A Ana parte do "online". O status escolhido fica 30 dias no Redis, e o
  // "Não perturbe" do chat.spec.ts (projeto chromium, que roda antes) passa
  // pelo limparChat: com "dnd", voltar à aba não grava o status, e a troca de
  // pessoa só aparece quando o /me é revisto (ao voltar à aba com ele velho,
  // 60 s) ou na primeira gravação — como nas outras telas do app.
  expect((await chamarApi(page, 'PUT', '/chat/status', { status: 'online' })).status).toBe(200);
  const biaId = await idDe(banco.pool, 'chatBia');
  const direta = await chamarApi(page, 'POST', '/chat/diretas', { usuarioId: biaId });
  expect(direta.status, JSON.stringify(direta.json)).toBe(200);
  const canal = (direta.json as { canalId: number }).canalId;
  await page.goto(`/app/chat/canal/${canal}`);
  await enviar(page, 'texto ficticio só da Ana');
  await expect(mensagem(page, 'texto ficticio só da Ana')).not.toHaveClass(/message-pending/);

  // Outra aba (mesmos cookies): sai e entra como a Moa.
  const outra = await contexto.newPage();
  await outra.goto('/app/');
  expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
  await outra.goto('/app/entrar');
  await outra.getByLabel('CPF, e-mail ou usuário').fill(CONTAS.chatMod.usuario);
  await outra.getByLabel('Senha').fill(SENHA);
  await outra.getByRole('button', { name: 'Entrar' }).click();
  await expect(outra).toHaveURL(/\/app\/?$/);
  await outra.close();

  // De volta à aba da Ana: a tela adota a Moa (o /me é revisto ao voltar o foco).
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect(page.locator('#chatSidebar .user-name')).toHaveText(CONTAS.chatMod.nome, { timeout: 40_000 });
  // Antes: a barra com o nome da Moa e, ao lado, a conversa direta da Ana com a Bia.
  await expect(page.getByText('texto ficticio só da Ana')).toHaveCount(0);
  await expect(page.locator('.channel-title')).not.toContainText(CONTAS.chatBia.nome);
  await contexto.close();
});

test('web2-04: só com o teclado — Tab até uma mensagem só de texto, Editar e salvar', async ({ browser }) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const id = await criarCanal(page, `e2e-teclado-${sufixo()}`);
  await page.goto(`/app/chat/canal/${id}`);
  await enviar(page, 'só texto, sem link');
  const m = mensagem(page, 'só texto, sem link');
  await expect(m).not.toHaveClass(/message-pending/);
  // Do compositor para trás, até o "Editar" da mensagem (sem mouse).
  await page.mouse.move(0, 0);
  await compositor(page).focus();
  let alcancou = false;
  for (let i = 0; i < 40 && !alcancou; i++) {
    await page.keyboard.press('Shift+Tab');
    alcancou = await page.evaluate(
      () =>
        document.activeElement?.closest('.message') !== null &&
        document.activeElement?.getAttribute('title') === 'Editar',
    );
  }
  expect(alcancou, 'o Tab não chegou ao "Editar" da mensagem').toBe(true);
  // Com o foco no botão, as ações aparecem.
  await expect(m.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  const edicao = page.getByRole('textbox', { name: 'Editar mensagem' });
  await expect(edicao).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' (editada pelo teclado)');
  await page.keyboard.press('Enter');
  await expect(mensagem(page, 'só texto, sem link (editada pelo teclado)')).toBeVisible();
  await contexto.close();
});

test('web2-05: o `recarregar` do polling não apaga o rascunho do compositor', async ({ browser }) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const id = await criarCanal(page, `e2e-recarga-${sufixo()}`);
  await page.goto(`/app/chat/canal/${id}`);
  await enviar(page, 'uma mensagem para o cursor');
  await expect(mensagem(page, 'uma mensagem para o cursor')).not.toHaveClass(/message-pending/);
  const caixa = compositor(page);
  await caixa.click();
  await caixa.pressSequentially('rascunho importante da Ana');
  // Um polling com o `desde` velho: o servidor responde recarregar:true.
  let reescritos = 0;
  await page.route(new RegExp(`/app/api/chat/canais/${id}/mensagens\\?`), async (rota) => {
    const url = new URL(rota.request().url());
    if (reescritos === 0 && Number(url.searchParams.get('depois')) > 0) {
      reescritos++;
      url.searchParams.set('desde', '2020-01-01 00:00:00');
      await rota.continue({ url: url.toString() });
      return;
    }
    await rota.continue();
  });
  const recarga = page.waitForResponse(
    async (r) =>
      r.url().includes(`/app/api/chat/canais/${id}/mensagens?`) &&
      ((await r.json().catch(() => null)) as { recarregar?: boolean } | null)?.recarregar === true,
  );
  const reabertura = page.waitForRequest(
    (r) => r.method() === 'GET' && new URL(r.url()).pathname === `/app/api/chat/canais/${id}`,
  );
  await recarga;
  await reabertura;
  await page.waitForTimeout(2500);
  expect(reescritos).toBe(1);
  await expect(caixa).toHaveValue('rascunho importante da Ana');
  await expect(mensagem(page, 'uma mensagem para o cursor')).toBeVisible();
  await contexto.close();
});

test('web2-06: "Reenviar" leva as menções escolhidas no autocompletar (homônimos)', async ({ browser }) => {
  const anaId = await idDe(banco.pool, 'chatAna');
  const biaId = await idDe(banco.pool, 'chatBia');
  const moaId = await idDe(banco.pool, 'chatMod');
  // Homônimos: a Moa com o nome da Bia, só durante o teste.
  await banco.pool.query('UPDATE users SET name = ? WHERE id = ?', [CONTAS.chatBia.nome, moaId]);
  try {
    const { page, contexto } = await abrirComo(browser, 'chatAna');
    const id = await criarCanal(page, `e2e-reenvio-${sufixo()}`, { membros: [biaId, moaId] });
    await page.goto(`/app/chat/canal/${id}`);
    const corpos: { conteudo: string; mencoes: number[] }[] = [];
    let falhar = true;
    await page.route(new RegExp(`/app/api/chat/canais/${id}/mensagens$`), async (rota) => {
      if (rota.request().method() !== 'POST') return rota.continue();
      corpos.push(rota.request().postDataJSON() as { conteudo: string; mencoes: number[] });
      if (falhar) {
        falhar = false;
        await rota.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ erro: 'indisponivel', mensagem: 'Serviço indisponível.' }),
        });
        return;
      }
      await rota.continue();
    });
    const caixa = compositor(page);
    await caixa.click();
    await caixa.pressSequentially('aviso @Bia');
    await expect(page.getByRole('option', { name: /Bia Conversa/ })).toHaveCount(2);
    await caixa.press('Enter');
    await caixa.pressSequentially(' reenvio');
    await caixa.press('Enter');
    const pendente = mensagem(page, 'reenvio');
    await expect(pendente.getByRole('button', { name: /Reenviar/ })).toBeVisible();
    expect(corpos).toHaveLength(1);
    expect(corpos[0]!.mencoes).toHaveLength(1);
    await pendente.getByRole('button', { name: /Reenviar/ }).click();
    await expect.poll(() => corpos.length).toBe(2);
    // Antes: o reenvio ia com mencoes [] e o servidor não resolvia o nome repetido.
    expect(corpos[1]).toEqual(corpos[0]);
    await expect(mensagem(page, 'reenvio').first()).not.toHaveClass(/message-pending|message-failed/);
    const [mencoes] = (await banco.pool.query(
      `SELECT mm.user_id FROM chat_mentions mm JOIN chat_messages m ON m.id = mm.message_id
        WHERE m.channel_id = ? AND m.user_id = ?`,
      [id, anaId],
    )) as unknown as [{ user_id: number }[]];
    expect(mencoes.map((x) => Number(x.user_id))).toEqual(corpos[0]!.mencoes);
    await contexto.close();
  } finally {
    await banco.pool.query('UPDATE users SET name = ? WHERE id = ?', [CONTAS.chatMod.nome, moaId]);
  }
});

test('web2-07: o foco volta a quem abriu o painel e ao "Editar" depois de salvar ou cancelar', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const id = await criarCanal(page, `e2e-foco-${sufixo()}`);
  await page.goto(`/app/chat/canal/${id}`);
  await enviar(page, 'mensagem do foco');
  const m = mensagem(page, 'mensagem do foco');
  await expect(m).not.toHaveClass(/message-pending/);

  // O painel pelo teclado: fechar pelo botão e com Esc devolve o foco ao botão do cabeçalho.
  const fixadas = page.getByRole('button', { name: /^Mensagens fixadas/ });
  await fixadas.focus();
  await page.keyboard.press('Enter');
  const painel = page.locator('#chatPanel');
  await expect(painel).toBeVisible();
  await painel.getByRole('button', { name: 'Fechar painel' }).focus();
  await page.keyboard.press('Enter');
  await expect(painel).toHaveCount(0);
  await expect(fixadas).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(painel).toBeVisible();
  await painel.locator('#panelTitle').focus();
  await page.keyboard.press('Escape');
  await expect(painel).toHaveCount(0);
  await expect(fixadas).toBeFocused();

  // A edição: cancelar com Esc e salvar com Enter devolvem o foco ao "Editar".
  const editar = m.getByRole('button', { name: 'Editar', exact: true });
  await m.hover();
  await editar.click();
  const edicao = page.getByRole('textbox', { name: 'Editar mensagem' });
  await expect(edicao).toBeFocused();
  await edicao.press('Escape');
  await expect(edicao).toHaveCount(0);
  await expect(editar).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(edicao).toBeFocused();
  await edicao.press('End');
  await edicao.pressSequentially(' de novo');
  await edicao.press('Enter');
  await expect(mensagem(page, 'mensagem do foco de novo')).toBeVisible();
  await expect(editar).toBeFocused();
  await contexto.close();
});

test('web2-08: hora da fixada, cartão das fixadas, Busca, "Voltar ao chat" e Explorar com 4,5:1', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const anaId = await idDe(banco.pool, 'chatAna');
  const id = await criarCanal(page, `e2e-contraste-${sufixo()}`);
  const [r] = (await banco.pool.query(
    "INSERT INTO chat_messages (channel_id, user_id, content, is_pinned, pinned_by, pinned_at) VALUES (?, ?, 'fixada do contraste', 1, ?, NOW())",
    [id, anaId, anaId],
  )) as unknown as [{ insertId: number }];
  await page.goto(`/app/chat/canal/${id}`);
  await page.mouse.move(0, 0);
  const medir = async (nome: string, seletor: string) => {
    const { cor, fundo } = await coresDe(page, seletor);
    expect(contraste(cor, fundo), `${nome}: ${cor} em ${fundo}`).toBeGreaterThanOrEqual(4.5);
  };
  await expect(page.locator(`#msg-${r.insertId}.message-pinned`)).toBeVisible();
  await medir('hora da fixada', `#msg-${r.insertId} .message-time`);
  await page.getByRole('button', { name: /^Mensagens fixadas/ }).click();
  await expect(page.locator('#chatPanel .pinned-message-card')).toBeVisible();
  await page.mouse.move(0, 0);
  await medir('hora no cartão das fixadas', '#chatPanel .pinned-message-card .text-muted');

  await page.goto('/app/chat/busca');
  await expect(page.locator('#busca-ajuda')).toBeVisible();
  await medir('ajuda da Busca', '#busca-ajuda');
  await medir(
    '"Voltar ao chat" da Busca',
    '.chat-mod a.btn-outline-secondary, .chat-mod button.btn-outline-secondary',
  );

  await page.goto('/app/chat/canais');
  await expect(page.locator('.chat-mod p.text-muted').first()).toBeVisible();
  await medir('texto do Explorar', '.chat-mod p.text-muted');
  await medir(
    '"Voltar ao chat" do Explorar',
    '.chat-mod a.btn-outline-secondary, .chat-mod button.btn-outline-secondary',
  );
  await contexto.close();
});

/**
 * vc-web-01: os tokens que o tema escuro da etapa 4 troca (tema.ts e
 * aparencia/tokens.ts de lá, com o fundo escuro padrão #0f172a), postos no
 * <html> como a marca os põe. Escrito quando o tema escuro ainda não existia
 * no ramo do chat; desde a junção com o principal (docs/porte-chat.md §19.9),
 * as telas do chat passam também pelo tema escuro de verdade nos laços do
 * aparencia-juncao.spec.ts. Este fica como prova de que os tons do chat
 * saem dos tokens do portal, qualquer que seja a paleta.
 */
const TEMA_ESCURO: Readonly<Record<string, string>> = {
  '--portal-body-bg': '#0f172a',
  '--portal-surface': '#272e3f',
  '--portal-surface-2': '#3a4050',
  '--portal-text': '#e5e7eb',
  '--portal-muted': '#9aa4b2',
  '--portal-border': 'rgba(255, 255, 255, 0.14)',
  '--portal-warning-soft': 'rgba(255, 193, 7, 0.18)',
  '--bs-body-bg': '#0f172a',
  '--bs-body-color': '#e5e7eb',
  '--bs-secondary-color': 'rgba(229, 231, 235, 0.75)',
  '--bs-tertiary-bg': '#272e3f',
};

test('vc-web-01: num tema escuro, os textos secundários do chat seguem os tokens do portal (4,5:1)', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  // As variáveis da marca entram no <html> por CSSOM depois do /me (marca.ts),
  // como as do tema: o observador repõe as do tema escuro a cada troca. O
  // script roda antes de o <html> existir; espera por ele.
  await page.addInitScript((tokens) => {
    const ligar = (raiz: HTMLElement) => {
      const aplicar = () => {
        for (const [nome, valor] of Object.entries(tokens)) {
          if (raiz.style.getPropertyValue(nome).trim() !== valor) raiz.style.setProperty(nome, valor);
        }
      };
      aplicar();
      new MutationObserver(aplicar).observe(raiz, { attributes: true, attributeFilter: ['style'] });
    };
    if (document.documentElement) ligar(document.documentElement);
    else
      new MutationObserver((_, observador) => {
        if (!document.documentElement) return;
        observador.disconnect();
        ligar(document.documentElement);
      }).observe(document, { childList: true });
  }, TEMA_ESCURO);
  const anaId = await idDe(banco.pool, 'chatAna');
  const id = await criarCanal(page, `e2e-escuro-${sufixo()}`);
  const [r] = (await banco.pool.query(
    "INSERT INTO chat_messages (channel_id, user_id, content, is_pinned, pinned_by, pinned_at) VALUES (?, ?, 'fixada no escuro', 1, ?, NOW())",
    [id, anaId, anaId],
  )) as unknown as [{ insertId: number }];
  const medidas: string[] = [];
  const medir = async (nome: string, seletor: string) => {
    const { cor, fundo } = await coresDe(page, seletor);
    const razao = contraste(cor, fundo);
    medidas.push(`${nome}: ${cor} em ${fundo} = ${razao.toFixed(2)}`);
    expect(razao, `${nome}: ${cor} em ${fundo}`).toBeGreaterThanOrEqual(4.5);
  };
  await page.goto(`/app/chat/canal/${id}`);
  await page.mouse.move(0, 0);
  // O tema chegou: o fundo da página é o escuro.
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .toBe('rgb(15, 23, 42)');
  await expect(page.locator(`#msg-${r.insertId}.message-pinned`)).toBeVisible();
  await medir('título da seção da barra', '#chatSidebar .section-title');
  await medir('hora da fixada', `#msg-${r.insertId} .message-time`);
  const filtro = page.locator('#chatSidebar').getByRole('textbox', { name: 'Filtrar conversas' });
  const [corDoPlaceholder, fundoDoCampo] = await filtro.evaluate((e) => [
    getComputedStyle(e, '::placeholder').color,
    getComputedStyle(e).backgroundColor,
  ]);
  expect(
    contraste(corDoPlaceholder, fundoDoCampo),
    `placeholder: ${corDoPlaceholder} em ${fundoDoCampo}`,
  ).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: /^Mensagens fixadas/ }).click();
  await expect(page.locator('#chatPanel .pinned-message-card')).toBeVisible();
  await page.mouse.move(0, 0);
  await medir('hora no cartão das fixadas', '#chatPanel .pinned-message-card .text-muted');

  await page.goto('/app/chat/busca');
  await expect(page.locator('#busca-ajuda')).toBeVisible();
  await medir('ajuda da Busca', '#busca-ajuda');
  await medir(
    '"Voltar ao chat" da Busca',
    '.chat-mod a.btn-outline-secondary, .chat-mod button.btn-outline-secondary',
  );

  await page.goto('/app/chat/canais');
  await expect(page.locator('.chat-mod p.text-muted').first()).toBeVisible();
  await medir('texto do Explorar', '.chat-mod p.text-muted');
  await medir(
    '"Voltar ao chat" do Explorar',
    '.chat-mod a.btn-outline-secondary, .chat-mod button.btn-outline-secondary',
  );
  test.info().annotations.push({ type: 'contraste', description: medidas.join(' | ') });
  await contexto.close();
});

test('web2-09: no celular, com a gaveta aberta, o Tab não vai para o que ela cobre', async ({ browser }) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna', { largura: 390, altura: 844 });
  const id = await criarCanal(page, `e2e-gaveta2-${sufixo()}`);
  await page.goto(`/app/chat/canal/${id}`);
  await expect(compositor(page)).toBeVisible();
  await page.locator('.channel-header').getByRole('button', { name: 'Abrir lista de conversas' }).click();
  await expect(page.locator('#chatSidebar')).toHaveClass(/open/);
  const cobertos: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const coberto = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const gaveta = document.getElementById('chatSidebar')!;
      if (gaveta.contains(el)) return null;
      const r = el.getBoundingClientRect();
      const noPonto = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const atras = noPonto !== null && gaveta.contains(noPonto);
      const naConversa = el.closest('#chatMain') !== null;
      return atras || naConversa
        ? `${el.tagName}:${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''}`
        : null;
    });
    if (coberto) cobertos.push(coberto);
  }
  expect(cobertos, 'focados atrás da gaveta').toEqual([]);
  await expect(page.locator('#chatMain')).toHaveAttribute('inert', '');
  // Fechada, a conversa volta à ordem do Tab.
  await page.keyboard.press('Escape');
  await expect(page.locator('#chatSidebar')).not.toHaveClass(/open/);
  await expect(page.locator('#chatMain')).not.toHaveAttribute('inert', '');
  await contexto.close();
});

test('rodada final: a lista de menções aberta logo depois de voltar à caixa não some com o fechar da saída anterior', async ({
  browser,
}) => {
  const { page, contexto } = await abrirComo(browser, 'chatAna');
  const biaId = await idDe(banco.pool, 'chatBia');
  const id = await criarCanal(page, `e2e-mencao-volta-${sufixo()}`, { membros: [biaId] });
  // O relógio da página: o fechar da lista espera 150 ms depois de sair da
  // caixa; parado, a ordem é a da corrida (a lista abre antes de ele vencer).
  await page.clock.install();
  await page.goto(`/app/chat/canal/${id}`);
  const caixa = compositor(page);
  await expect(caixa).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await caixa.focus();
  // Sai da caixa (o Tab leva ao botão do emoji) e volta logo.
  await caixa.press('Tab');
  await expect(caixa).not.toBeFocused();
  await caixa.focus();
  await caixa.pressSequentially('@Bia');
  const opcao = page.getByRole('option', { name: /Bia Conversa/ });
  await expect(opcao).toBeVisible();
  // Vence o fechar da saída de antes: com o foco na caixa, a lista fica.
  await page.clock.runFor(1000);
  // Antes: a lista sumia (o mesmo que o web1-03 via de vez em quando).
  await expect(opcao).toBeVisible();
  // Sair de verdade continua fechando a lista.
  await caixa.press('Escape');
  await expect(opcao).toHaveCount(0);
  await caixa.fill('');
  await caixa.pressSequentially('@Bia');
  await expect(opcao).toBeVisible();
  await page.getByRole('button', { name: 'Emoji', exact: true }).focus();
  await page.clock.runFor(1000);
  await expect(opcao).toHaveCount(0);
  await page.clock.resume();
  await contexto.close();
});
