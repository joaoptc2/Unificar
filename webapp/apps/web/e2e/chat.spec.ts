/**
 * Comunicação (chat) contra o build de produção (docs/porte-chat.md, §13):
 * os mesmos gestos da pessoa no chat/index.php — digitar, colar, enviar
 * arquivo, voltar, reabrir — com duas pessoas conversando ao mesmo tempo
 * (cada uma no seu contexto, cada uma vendo a outra pelo polling), e com
 * perfis diferentes:
 *
 *  - Ana e Bia (preset "Membro"): conversam, editam, excluem dentro do prazo,
 *    reagem, citam, respondem em thread, anexam, criam e gerem canais;
 *  - Moa (preset "Administrador"): fixa, arquiva e configura o módulo;
 *  - Leo (só chat.view): lê, sem compositor, sem explorar nem buscar;
 *  - Cora (só as consultas da configuração): as abas sem criar nem salvar;
 *  - Vânia (nenhuma chave do chat): o módulo fechado.
 *
 * Os canais levam o prefixo "e2e-"; o preparar.ts e o fim deste arquivo
 * apagam canais, conversas diretas e mensagens das contas do chat, as
 * categorias "E2E ", os emojis "e2e_" e a janela de exclusão (apoio/chat.ts).
 * Nenhum erro de console nem recusa de CSP em nenhuma tela.
 *
 * Contra o ensaio do VPS (E2E_URL), o que grava em uploads/chat/ fica de
 * fora — os testes de anexos e de emoji personalizado são pulados e o do
 * service worker manda a mensagem sem anexo: até o modo "sem PHP" do
 * permissoes.sh (etapa 11), essas pastas são do usuário do PHP e o Node não
 * grava nelas (docs/porte-chat.md, §14.5).
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import {
  abrirComo,
  acaoDaMensagem,
  avisoDoChat,
  compositor,
  criarCanal,
  enviar,
  idDe,
  imagemCarregada,
  limparChat,
  mensagem,
  PNG,
  sufixo,
} from './apoio/chat';
import { CONVIVENCIA } from './apoio/externo';
import { chamarApi, semRolagemHorizontal, vigiar } from './apoio/telas';

const banco = abrirBanco();

// Duas ou três pessoas por teste, cada uma esperando a outra pelo polling.
test.describe.configure({ timeout: 120_000 });

test.afterAll(async () => {
  await limparChat(banco.pool);
  await banco.encerrar();
});

const sino = (page: Page) => page.locator('[data-teste="sino"]');
const listaDoSino = (page: Page) => page.locator('[data-teste="lista-do-sino"] .dropdown-item');

/** Prende os requestAnimationFrame da página (a tela que ainda não desenhou o próximo quadro). */
interface QuadrosPresos {
  presos: Map<number, FrameRequestCallback>;
  pedir: typeof requestAnimationFrame;
  cancelar: typeof cancelAnimationFrame;
}
async function segurarQuadros(page: Page) {
  await page.evaluate(() => {
    const presos = new Map<number, FrameRequestCallback>();
    const w = window as unknown as { __quadrosPresos?: QuadrosPresos };
    w.__quadrosPresos = {
      presos,
      pedir: window.requestAnimationFrame.bind(window),
      cancelar: window.cancelAnimationFrame.bind(window),
    };
    let seq = 1e9;
    window.requestAnimationFrame = (cb) => {
      presos.set(++seq, cb);
      return seq;
    };
    window.cancelAnimationFrame = (id) => {
      if (!presos.delete(id)) w.__quadrosPresos?.cancelar(id);
    };
  });
}
/** Devolve os quadros e roda os que ficaram presos, na ordem em que foram pedidos. */
async function soltarQuadros(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __quadrosPresos?: QuadrosPresos };
    const q = w.__quadrosPresos;
    if (!q) return;
    window.requestAnimationFrame = q.pedir;
    window.cancelAnimationFrame = q.cancelar;
    delete w.__quadrosPresos;
    const agora = performance.now();
    for (const cb of q.presos.values()) cb(agora);
  });
}

test('conversa entre duas pessoas: digitando, Enter e Shift+Enter, colar, HTML literal, link sem imagem, menção com autocompletar e o sino', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const vigiaA = vigiar(ana.contexto);
  const vigiaB = vigiar(bia.contexto);
  const nome = `e2e-conversa-${sufixo()}`;
  const id = await criarCanal(ana.page, nome, { membros: [await idDe(banco.pool, 'chatBia')] });

  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(ana.page.locator('.channel-title')).toContainText(nome);
  await expect(ana.page).toHaveTitle(new RegExp(`^#${nome} — `));
  await expect(ana.page.locator('#messagesEmpty')).toContainText(`Bem-vindo ao #${nome}`);
  await bia.page.goto(`/app/chat/canal/${id}`);
  await expect(bia.page.locator('.channel-title')).toContainText(nome);

  // Digitando (CH30): a Ana vê enquanto a Bia escreve; Shift+Enter quebra a
  // linha, Enter envia e limpa a caixa.
  const caixa = compositor(bia.page);
  await caixa.click();
  await caixa.pressSequentially('linha 1');
  await expect(ana.page.locator('#typingText')).toHaveText('Bia Conversa está digitando...');
  await caixa.press('Shift+Enter');
  await caixa.pressSequentially('linha 2');
  await caixa.press('Enter');
  await expect(caixa).toHaveValue('');
  const duasLinhas = mensagem(ana.page, 'linha 1');
  await expect(duasLinhas).toBeVisible();
  expect(await duasLinhas.locator('.message-content').innerText()).toBe('linha 1\nlinha 2');
  await expect(duasLinhas.locator('.message-author')).toHaveText('Bia Conversa');
  await expect(ana.page.locator('#typingIndicator')).toHaveCount(0, { timeout: 10_000 });

  // Colar (Ctrl+V) um trecho com HTML: vira texto, nunca marcação (D3).
  await bia.contexto.grantPermissions(['clipboard-read', 'clipboard-write']);
  const colado = '<b>colado</b> <img src=x onerror=alert(1)>';
  await bia.page.evaluate((t) => navigator.clipboard.writeText(t), colado);
  await caixa.click();
  await caixa.press('ControlOrMeta+V');
  await expect(caixa).toHaveValue(colado);
  await caixa.press('Enter');
  const html = mensagem(ana.page, '<b>colado</b>');
  await expect(html.locator('.message-content')).toHaveText(colado);
  await expect(html.locator('.message-content b, .message-content img')).toHaveCount(0);

  // Link externo: link com noopener, nunca imagem embutida (padrão a confirmar).
  await enviar(bia.page, 'foto em https://example.com/foto.png ok');
  const comLink = mensagem(ana.page, 'foto em');
  const link = comLink.getByRole('link', { name: 'https://example.com/foto.png' });
  await expect(link).toHaveAttribute('href', 'https://example.com/foto.png');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(comLink.locator('img')).toHaveCount(0);

  // Menção com o autocompletar (CH25, XC1): @Ana lista a pessoa; escolhida,
  // vira @Ana.Conversa; a Ana vê a menção destacada e o aviso no sino.
  await ana.page.goto('/app/');
  await caixa.click();
  await caixa.pressSequentially('oi @Ana');
  const opcao = bia.page.getByRole('option', { name: /Ana Conversa/ });
  await expect(opcao).toBeVisible();
  await expect(caixa).toHaveAttribute('aria-expanded', 'true');
  // Quem continua digitando logo depois de escolher, antes do próximo quadro
  // da tela (aparelho lento), não embaralha a mensagem (rev6b-01): o cursor
  // da escolha não pode depender de requestAnimationFrame. Os quadros ficam
  // presos da escolha até o meio da digitação e só então rodam; com o cursor
  // posto num quadro, a mensagem chegava como "oi @Ana.Conversa o bem?tud".
  await segurarQuadros(bia.page);
  await opcao.click();
  await expect(caixa).toHaveValue('oi @Ana.Conversa ');
  await caixa.pressSequentially('tud');
  await soltarQuadros(bia.page);
  await caixa.pressSequentially('o bem?');
  await expect(caixa).toHaveValue('oi @Ana.Conversa tudo bem?');
  await caixa.press('Enter');
  await expect(mensagem(bia.page, 'tudo bem?')).toBeVisible();

  await expect(sino(ana.page)).toHaveAccessibleName(/1 não lida/, { timeout: 15_000 });
  await sino(ana.page).click();
  const aviso = listaDoSino(ana.page).filter({ hasText: 'Bia Conversa mencionou você' });
  await expect(aviso).toContainText(`#${nome}`);
  await aviso.click();
  // O link gravado é o do PHP (…&channel_id=N#msg-M): o tradutor leva o
  // fragmento e a tela destaca a mensagem da menção (porte-chat.md §15.3);
  // o `entrar=0` é o da lista do chat do PHP, que não entra em canal (XC35).
  await expect(ana.page).toHaveURL(new RegExp(`/app/chat/canal/${id}\\?entrar=0#msg-\\d+$`));
  await expect(mensagem(ana.page, 'tudo bem?')).toHaveClass(/message-highlight/);
  await expect(mensagem(ana.page, 'tudo bem?').locator('.mention-me')).toContainText('Ana.Conversa');

  // Reabrir: tudo continua lá, na ordem.
  await ana.page.reload();
  await expect(ana.page.locator('.message .message-content')).toHaveText([
    'linha 1linha 2',
    colado,
    'foto em https://example.com/foto.png ok',
    'oi @Ana.Conversa tudo bem?',
  ]);

  vigiaA.conferir();
  vigiaB.conferir();
  await ana.contexto.close();
  await bia.contexto.close();
});

test('PDC19: a mensagem de outra pessoa que chega entre o último polling e o meu envio não se perde', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const vigia = vigiar(ana.contexto);
  // O polling segurado e depois abortado de propósito: o único erro aceito.
  vigia.permitir(/ERR_FAILED|Failed to load resource/);
  const id = await criarCanal(ana.page, `e2e-cursor-${sufixo()}`, {
    membros: [await idDe(banco.pool, 'chatBia')],
  });
  await bia.page.goto(`/app/chat/canal/${id}`);
  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(ana.page.locator('#messagesEmpty')).toBeVisible();

  // Segura o próximo polling da Ana (o pedido nem chega ao servidor).
  let segurado: Route | null = null;
  let segurar = true;
  await ana.page.route(/\/api\/chat\/canais\/\d+\/mensagens\?/, async (rota) => {
    if (segurar && !segurado) {
      segurado = rota;
      return;
    }
    await rota.continue();
  });
  await expect.poll(() => segurado !== null, { timeout: 15_000 }).toBe(true);

  // A Bia escreve primeiro (id menor); a Ana envia depois, sem ter recebido.
  await enviar(bia.page, 'da Bia antes');
  await expect(mensagem(bia.page, 'da Bia antes')).toBeVisible();
  await enviar(ana.page, 'da Ana depois');
  await expect(mensagem(ana.page, 'da Ana depois')).not.toHaveClass(/message-pending/);

  // Solto: o polling seguinte parte do último id que veio do servidor, não
  // do id da minha mensagem — a da Bia aparece, antes da minha.
  segurar = false;
  await (segurado as Route | null)?.abort();
  await expect(mensagem(ana.page, 'da Bia antes')).toBeVisible({ timeout: 20_000 });
  await expect(ana.page.locator('.message .message-content')).toHaveText(['da Bia antes', 'da Ana depois']);

  vigia.conferir();
  await ana.contexto.close();
  await bia.contexto.close();
});

test('mensagem própria: editar (Esc cancela, Enter salva) e excluir dentro do prazo; acabado o prazo o botão some e a API recusa', async ({
  browser,
}) => {
  await banco.pool.query(
    "REPLACE INTO settings (setting_key, setting_value) VALUES ('chat.delete_window_seconds', '6')",
  );
  try {
    const ana = await abrirComo(browser, 'chatAna');
    const bia = await abrirComo(browser, 'chatBia');
    const vigiaA = vigiar(ana.contexto);
    const vigiaB = vigiar(bia.contexto);
    const id = await criarCanal(ana.page, `e2e-edicao-${sufixo()}`, {
      membros: [await idDe(banco.pool, 'chatBia')],
    });
    await ana.page.goto(`/app/chat/canal/${id}`);
    await bia.page.goto(`/app/chat/canal/${id}`);

    await enviar(ana.page, 'texto original');
    await expect(mensagem(bia.page, 'texto original')).toBeVisible();

    // Esc cancela a edição.
    await acaoDaMensagem(ana.page, 'texto original', 'Editar');
    const edicao = ana.page.getByRole('textbox', { name: 'Editar mensagem' });
    await expect(edicao).toBeFocused();
    await expect(edicao).toHaveValue('texto original');
    await edicao.press('Escape');
    await expect(edicao).toHaveCount(0);

    // Enter salva; a Bia vê o texto novo e o "(editada)" pelo polling.
    await acaoDaMensagem(ana.page, 'texto original', 'Editar');
    await edicao.fill('texto corrigido');
    await edicao.press('Enter');
    const corrigida = mensagem(ana.page, 'texto corrigido');
    await expect(corrigida.locator('.message-edited')).toHaveText('(editada)');
    await expect(mensagem(bia.page, 'texto corrigido').locator('.message-edited')).toHaveText('(editada)');
    // A Bia não edita nem exclui a mensagem da Ana.
    await mensagem(bia.page, 'texto corrigido').hover();
    await expect(mensagem(bia.page, 'texto corrigido').getByRole('button', { name: 'Editar' })).toHaveCount(
      0,
    );
    await expect(mensagem(bia.page, 'texto corrigido').getByRole('button', { name: 'Excluir' })).toHaveCount(
      0,
    );

    // Excluir dentro do prazo (confirm aceito): some para as duas.
    await enviar(ana.page, 'para apagar');
    await expect(mensagem(bia.page, 'para apagar')).toBeVisible();
    await acaoDaMensagem(ana.page, 'para apagar', 'Excluir');
    await expect(avisoDoChat(ana.page)).toHaveText('Mensagem excluída.');
    await expect(mensagem(ana.page, 'para apagar')).toHaveCount(0);
    await expect(mensagem(bia.page, 'para apagar')).toHaveCount(0, { timeout: 15_000 });

    // Acabado o prazo (6 s), o botão some sozinho e a API recusa.
    await enviar(ana.page, 'fica no histórico');
    const historico = mensagem(ana.page, 'fica no histórico');
    await expect(historico).not.toHaveClass(/message-pending/);
    await historico.hover();
    await expect(historico.getByRole('button', { name: 'Excluir' })).toBeVisible();
    await expect(historico.getByRole('button', { name: 'Excluir' })).toHaveCount(0, { timeout: 15_000 });
    // O servidor conta segundos inteiros (TIMESTAMPDIFF): aceita até quase 1 s
    // depois do prazo que a tela usa para esconder o botão.
    await ana.page.waitForTimeout(1_500);
    const idMsg = await historico.getAttribute('data-message-id');
    const recusa = await chamarApi(ana.page, 'DELETE', `/chat/mensagens/${idMsg}`);
    expect(recusa.status).toBe(403);
    expect((recusa.json as { mensagem: string }).mensagem).toMatch(/^Só é possível excluir mensagens até /);

    // Reabrir: a edição ficou.
    await ana.page.reload();
    await expect(mensagem(ana.page, 'texto corrigido').locator('.message-edited')).toHaveText('(editada)');
    await expect(mensagem(ana.page, 'fica no histórico')).toBeVisible();

    vigiaA.conferir();
    vigiaB.conferir();
    await ana.contexto.close();
    await bia.contexto.close();
  } finally {
    await banco.pool.query("DELETE FROM settings WHERE setting_key = 'chat.delete_window_seconds'");
  }
});

test('reagir, citar, responder em thread, fixar (só a moderadora) e favoritar', async ({ browser }) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const moa = await abrirComo(browser, 'chatMod');
  const vigias = [vigiar(ana.contexto), vigiar(bia.contexto), vigiar(moa.contexto)];
  const nome = `e2e-reacoes-${sufixo()}`;
  const id = await criarCanal(ana.page, nome, { membros: [await idDe(banco.pool, 'chatBia')] });
  await ana.page.goto(`/app/chat/canal/${id}`);
  await bia.page.goto(`/app/chat/canal/${id}`);
  await enviar(ana.page, 'proposta de horário');
  await expect(mensagem(bia.page, 'proposta de horário')).toBeVisible();

  // Reagir: o seletor de emojis, a contagem e quem reagiu.
  await acaoDaMensagem(bia.page, 'proposta de horário', 'Reagir');
  const seletor = bia.page.getByRole('dialog', { name: 'Reagir com emoji' });
  await expect(seletor).toBeVisible();
  await seletor.getByRole('button', { name: /^👍/ }).click();
  await expect(seletor).toHaveCount(0);
  const naBia = mensagem(bia.page, 'proposta de horário').locator('.reaction-badge');
  await expect(naBia).toHaveAttribute('aria-pressed', 'true');
  await expect(naBia).toHaveAccessibleName('👍 1: Bia Conversa');
  const naAna = mensagem(ana.page, 'proposta de horário').locator('.reaction-badge');
  await expect(naAna).toHaveAccessibleName('👍 1: Bia Conversa', { timeout: 15_000 });
  await expect(naAna).toHaveAttribute('aria-pressed', 'false');
  await naAna.click();
  await expect(naAna).toHaveAttribute('aria-pressed', 'true');
  await expect(naAna).toContainText('2');
  await naAna.click();
  await expect(naAna).toHaveAttribute('aria-pressed', 'false');
  await expect(naAna).toContainText('1');

  // Citar: a primeira linha "> autor: trecho" e a resposta embaixo.
  await acaoDaMensagem(bia.page, 'proposta de horário', 'Citar');
  const caixa = compositor(bia.page);
  await expect(caixa).toBeFocused();
  await expect(caixa).toHaveValue('> Ana Conversa: proposta de horário\n');
  await caixa.pressSequentially('concordo');
  await caixa.press('Enter');
  const citacao = mensagem(ana.page, 'concordo');
  await expect(citacao.locator('.quote-line')).toContainText('Ana Conversa: proposta de horário');

  // Thread: a resposta no painel; a Ana vê "1 resposta" e o aviso no sino.
  await acaoDaMensagem(bia.page, 'proposta de horário', 'Responder em thread');
  const painel = bia.page.locator('#chatPanel');
  await expect(painel.getByRole('heading', { name: 'Thread' })).toBeFocused();
  await expect(painel).toContainText('Nenhuma resposta ainda.');
  const resposta = painel.getByRole('textbox', { name: 'Responder na thread' });
  await resposta.pressSequentially('resposta na thread');
  await resposta.press('Enter');
  await expect(bia.page.locator('#threadReplies')).toContainText('resposta na thread');
  await bia.page.keyboard.press('Escape');
  await expect(painel).toHaveCount(0);
  const link = mensagem(ana.page, 'proposta de horário').first().locator('.thread-link');
  await expect(link).toHaveText('1 resposta', { timeout: 15_000 });
  await link.click();
  await expect(ana.page.locator('#threadReplies')).toContainText('resposta na thread');
  await ana.page.getByRole('button', { name: 'Fechar painel' }).click();
  await expect(sino(ana.page)).toHaveAccessibleName(/1 não lida/, { timeout: 15_000 });
  await sino(ana.page).click();
  await expect(listaDoSino(ana.page).first()).toContainText(
    `Bia Conversa respondeu sua mensagem em #${nome}`,
  );
  await ana.page.keyboard.press('Escape');

  // Fixar: só quem modera vê o botão. A Moa entra pelo endereço (canal público).
  const original = (p: Page) => mensagem(p, 'proposta de horário').first();
  await original(ana.page).hover();
  await expect(original(ana.page).getByRole('button', { name: 'Fixar' })).toHaveCount(0);
  await moa.page.goto(`/app/chat/canal/${id}`);
  await expect(moa.page.locator('.channel-title')).toContainText(nome);
  await acaoDaMensagem(moa.page, 'proposta de horário', 'Fixar');
  await expect(avisoDoChat(moa.page)).toHaveText('Mensagem fixada.');
  await expect(original(moa.page).locator('.message-pin-flag')).toBeVisible();
  await expect(original(ana.page).locator('.message-pin-flag')).toBeVisible({
    timeout: 15_000,
  });
  await ana.page.reload();
  await ana.page.getByRole('button', { name: 'Mensagens fixadas (1)' }).click();
  const fixadas = ana.page.locator('#chatPanel');
  await expect(fixadas).toContainText('Fixada por Moa Moderadora');
  await fixadas.getByRole('button', { name: 'Ir para a mensagem de Ana Conversa' }).click();
  await expect(original(ana.page)).toHaveClass(/message-highlight/);

  // Favorito: a seção Favoritos aparece e fica depois de reabrir.
  const estrela = ana.page.getByRole('button', { name: 'Favorito' });
  await expect(estrela).toHaveAttribute('aria-pressed', 'false');
  await estrela.click();
  await expect(estrela).toHaveAttribute('aria-pressed', 'true');
  const favoritos = ana.page.locator('[data-section="favorites"]');
  await expect(favoritos.getByRole('link', { name: nome })).toBeVisible();
  await ana.page.reload();
  await expect(
    ana.page.locator('[data-section="favorites"]').getByRole('link', { name: nome }),
  ).toBeVisible();

  for (const v of vigias) v.conferir();
  for (const c of [ana, bia, moa]) await c.contexto.close();
});

test('anexos: imagem com prévia sob a CSP, arquivo com tamanho, só quem participa baixa', async ({
  browser,
}) => {
  test.skip(
    CONVIVENCIA,
    'grava em uploads/chat/attachments: no VPS, a pasta é do PHP até o modo sem PHP (etapa 11)',
  );
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const leo = await abrirComo(browser, 'chatLeitor');
  const vigiaA = vigiar(ana.contexto);
  const vigiaB = vigiar(bia.contexto);
  const id = await criarCanal(ana.page, `e2e-anexos-${sufixo()}`, {
    tipo: 'private',
    membros: [await idDe(banco.pool, 'chatBia')],
  });
  await ana.page.goto(`/app/chat/canal/${id}`);
  await bia.page.goto(`/app/chat/canal/${id}`);

  // Escolher, desistir, escolher de novo e enviar com texto.
  const campo = ana.page.locator('[data-teste="anexo-do-chat"]');
  await campo.setInputFiles({ name: 'foto-e2e.png', mimeType: 'image/png', buffer: PNG });
  await expect(ana.page.locator('.attach-item')).toContainText('foto-e2e.png');
  await ana.page.getByRole('button', { name: 'Remover anexo' }).click();
  await expect(ana.page.locator('.attach-item')).toHaveCount(0);
  await campo.setInputFiles({ name: 'foto-e2e.png', mimeType: 'image/png', buffer: PNG });
  await enviar(ana.page, 'segue a foto');
  const comFoto = mensagem(ana.page, 'segue a foto');
  const img = comFoto.locator('img.msg-image-preview');
  await expect(img).toHaveAttribute('src', /^\/app\/api\/chat\/anexos\/\d+$/);
  await imagemCarregada(img);
  await expect(ana.page.locator('.attach-item')).toHaveCount(0);
  await imagemCarregada(mensagem(bia.page, 'segue a foto').locator('img.msg-image-preview'));

  // Só o arquivo, sem texto: o cartão com nome e tamanho.
  const conteudo = 'Nota fictícia do e2e.\n';
  await campo.setInputFiles({ name: 'nota-e2e.txt', mimeType: 'text/plain', buffer: Buffer.from(conteudo) });
  await compositor(ana.page).press('Enter');
  const cartao = ana.page.locator('.attachment-card').filter({ hasText: 'nota-e2e.txt' });
  await expect(cartao.locator('.attachment-size')).toHaveText(`${Buffer.byteLength(conteudo)} B`);
  const href = await cartao.getAttribute('href');
  expect(href).toMatch(/^\/app\/api\/chat\/anexos\/\d+$/);

  // Quem participa baixa; quem não participa (Leo) recebe recusa, sem o arquivo.
  const baixado = await bia.page.request.get(href!);
  expect(baixado.status()).toBe(200);
  expect(await baixado.text()).toBe(conteudo);
  expect(baixado.headers()['content-disposition']).toMatch(/attachment/);
  const recusado = await leo.page.request.get(href!);
  expect([403, 404]).toContain(recusado.status());
  expect(await recusado.text()).not.toContain('Nota fictícia');

  vigiaA.conferir();
  vigiaB.conferir();
  for (const c of [ana, bia, leo]) await c.contexto.close();
});

test('canais: explorar e entrar, sair, criar privado com membro, editar, somente leitura, membros, convidar e arquivar', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const moa = await abrirComo(browser, 'chatMod');
  const vigias = [vigiar(ana.contexto), vigiar(bia.contexto), vigiar(moa.contexto)];
  const publico = `e2e-publico-${sufixo()}`;
  const idPublico = await criarCanal(moa.page, publico, { descricao: 'Canal de avisos do e2e' });

  // Explorar: o cartão do canal e "Entrar".
  await ana.page.goto('/app/chat');
  await ana.page.getByRole('link', { name: 'Explorar canais' }).first().click();
  await expect(ana.page).toHaveURL(/\/app\/chat\/canais$/);
  await expect(ana.page.getByRole('heading', { level: 1 })).toContainText('Explorar canais');
  const card = ana.page.locator('.card').filter({ hasText: publico });
  await expect(card).toContainText('Canal de avisos do e2e');
  await card.getByRole('button', { name: 'Entrar' }).click();
  await expect(ana.page).toHaveURL(new RegExp(`/app/chat/canal/${idPublico}$`));
  await expect(ana.page.getByText(`Você entrou no canal #${publico}.`)).toBeVisible();
  await expect(ana.page.locator('.message-system')).toContainText('Ana Conversa entrou no canal.');

  // Sair (confirm aceito).
  await ana.page.getByRole('button', { name: 'Mais opções' }).click();
  await ana.page.getByRole('button', { name: 'Sair do canal' }).click();
  await expect(ana.page).toHaveURL(/\/app\/chat$/);
  await expect(ana.page.getByText(`Você saiu do canal #${publico}.`)).toBeVisible();
  await expect(ana.page.locator('#chatSidebar').getByRole('link', { name: publico })).toHaveCount(0);

  // Criar: privado, com a Bia.
  const criado = `e2e-criado-${sufixo()}`;
  await ana.page.getByRole('link', { name: 'Criar canal' }).first().click();
  await expect(ana.page).toHaveURL(/\/app\/chat\/canais\/novo$/);
  await ana.page.getByLabel('Nome do canal').fill(criado);
  await ana.page.getByLabel('Tipo').selectOption('private');
  await ana.page.getByLabel('Descrição').fill('Descrição do e2e');
  await ana.page.getByLabel('Adicionar membros').selectOption({ label: 'Bia Conversa' });
  await ana.page.getByRole('button', { name: 'Criar canal' }).click();
  await expect(ana.page).toHaveURL(/\/app\/chat\/canal\/\d+$/);
  await expect(ana.page.getByText('Canal criado com sucesso.')).toBeVisible();
  await expect(ana.page.locator('.channel-title')).toContainText(criado);
  await expect(ana.page.getByRole('button', { name: 'Membros (2)' })).toBeVisible();
  const idCriado = Number(/canal\/(\d+)$/.exec(ana.page.url())![1]);

  // Editar: o tópico aparece no cabeçalho.
  await ana.page.getByRole('button', { name: 'Mais opções' }).click();
  await ana.page.getByRole('link', { name: 'Editar canal' }).click();
  await expect(ana.page).toHaveURL(new RegExp(`/app/chat/canal/${idCriado}/editar$`));
  await expect(ana.page.getByLabel('Tipo')).toBeDisabled();
  await ana.page.getByLabel('Tópico').fill('Tópico do e2e');
  await ana.page.getByRole('button', { name: 'Salvar' }).click();
  await expect(ana.page.getByText('Canal atualizado com sucesso.')).toBeVisible();
  await expect(ana.page.locator('.channel-meta')).toHaveText('Tópico do e2e');

  // Somente leitura: ninguém sem "Moderar" envia.
  await ana.page.getByRole('button', { name: 'Mais opções' }).click();
  await ana.page.getByRole('link', { name: 'Configurações do canal' }).click();
  await ana.page.getByLabel('Modo somente leitura').selectOption('1');
  await ana.page.getByRole('button', { name: 'Salvar configurações' }).click();
  await expect(ana.page.getByText('Configurações do canal atualizadas.')).toBeVisible();
  await bia.page.goto(`/app/chat/canal/${idCriado}`);
  await expect(bia.page.locator('.readonly-notice')).toHaveText('Este canal está em modo somente leitura.');
  await expect(compositor(bia.page)).toHaveCount(0);

  // Membros: remover a Bia (confirm) e convidar de novo.
  await ana.page.goto(`/app/chat/canal/${idCriado}`);
  await ana.page.getByRole('button', { name: 'Membros (2)' }).click();
  const painel = ana.page.locator('#chatPanel');
  await expect(painel).toContainText('2 participantes');
  await painel.getByRole('button', { name: 'Remover Bia Conversa' }).click();
  await expect(avisoDoChat(ana.page)).toHaveText('Membro removido.');
  await expect(ana.page.getByRole('button', { name: 'Membros (1)' })).toBeVisible();
  await ana.page.getByRole('button', { name: 'Fechar painel' }).click();
  await ana.page.getByRole('button', { name: 'Mais opções' }).click();
  await ana.page.getByRole('button', { name: 'Convidar pessoas' }).click();
  const janela = ana.page.getByRole('dialog', { name: 'Convidar para o canal' });
  const busca = janela.getByRole('textbox', { name: 'Buscar pessoa por nome ou e-mail' });
  await busca.fill('B');
  await expect(janela).toContainText('Digite ao menos 2 letras.');
  await busca.fill('Bia Conv');
  await janela.getByRole('button', { name: 'Convidar Bia Conversa' }).click();
  await expect(janela.getByRole('button', { name: 'Bia Conversa adicionado' })).toBeDisabled();
  await ana.page.keyboard.press('Escape');
  await expect(ana.page.getByRole('button', { name: 'Membros (2)' })).toBeVisible({ timeout: 10_000 });
  // Adicionada pelo convite (não na criação, como o PHP): o sino da Bia avisa (CH11).
  await bia.page.goto('/app/');
  await expect(sino(bia.page)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await sino(bia.page).click();
  await expect(
    listaDoSino(bia.page).filter({ hasText: `Ana Conversa adicionou você ao canal #${criado}` }),
  ).toBeVisible();
  await bia.page.keyboard.press('Escape');

  // Arquivar (a Moa, que pode): o canal some do Explorar.
  await moa.page.goto(`/app/chat/canal/${idPublico}/configuracoes`);
  await moa.page.getByRole('button', { name: 'Arquivar' }).click();
  await expect(moa.page).toHaveURL(/\/app\/chat$/);
  await expect(moa.page.getByText('Canal arquivado com sucesso.')).toBeVisible();
  await ana.page.goto('/app/chat/canais');
  await expect(ana.page.getByRole('heading', { level: 1 })).toContainText('Explorar canais');
  await expect(ana.page.locator('.card').filter({ hasText: publico })).toHaveCount(0);

  for (const v of vigias) v.conferir();
  for (const c of [ana, bia, moa]) await c.contexto.close();
});

test('conversa direta: nova pela janela, aviso no sino de quem recebe, sem duplicar pelo endereço', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const bia = await abrirComo(browser, 'chatBia');
  const vigiaA = vigiar(ana.contexto);
  const vigiaB = vigiar(bia.contexto);
  const biaId = await idDe(banco.pool, 'chatBia');

  await ana.page.goto('/app/chat');
  await ana.page.getByRole('button', { name: 'Nova mensagem direta' }).click();
  const janela = ana.page.getByRole('dialog', { name: 'Nova mensagem direta' });
  await janela.getByRole('textbox', { name: 'Buscar pessoa por nome ou e-mail' }).fill('Bia Conv');
  await janela.getByRole('link', { name: /Bia Conversa/ }).click();
  await expect(ana.page).toHaveURL(/\/app\/chat\/canal\/\d+$/);
  const idDireta = Number(/canal\/(\d+)$/.exec(ana.page.url())![1]);
  await expect(ana.page.locator('.channel-title')).toContainText('Bia Conversa');
  await expect(ana.page.locator('#messagesEmpty')).toContainText('Início da conversa com Bia Conversa');
  await enviar(ana.page, 'oi Bia, tudo certo?');
  await expect(mensagem(ana.page, 'oi Bia, tudo certo?')).not.toHaveClass(/message-pending/);

  await bia.page.goto('/app/');
  await expect(sino(bia.page)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await sino(bia.page).click();
  await listaDoSino(bia.page).filter({ hasText: 'Ana Conversa enviou uma mensagem' }).click();
  await expect(bia.page).toHaveURL(new RegExp(`/app/chat/canal/${idDireta}\\?entrar=0$`));
  await expect(mensagem(bia.page, 'oi Bia, tudo certo?')).toBeVisible();

  // Pelo endereço antigo de "conversar com": a mesma conversa, sem outra —
  // depois de confirmar (de fora do app, a navegação não cria conversa, seg1-05).
  await ana.page.goto(`/app/chat/direta/${biaId}`);
  await ana.page.getByRole('button', { name: 'Abrir conversa' }).click();
  await expect(ana.page).toHaveURL(new RegExp(`/app/chat/canal/${idDireta}$`));
  await expect(
    ana.page
      .locator('#chatSidebar .nav-section')
      .filter({ hasText: 'Mensagens diretas' })
      .locator('.channel-item'),
  ).toHaveCount(1);

  vigiaA.conferir();
  vigiaB.conferir();
  await ana.contexto.close();
  await bia.contexto.close();
});

test('busca: foco no campo, destaque do termo, abre a mensagem destacada, voltar e nada encontrado', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna');
  const vigia = vigiar(ana.contexto);
  const termo = `palavra${sufixo()}`;
  const id = await criarCanal(ana.page, `e2e-busca-${sufixo()}`);
  await ana.page.goto(`/app/chat/canal/${id}`);
  await enviar(ana.page, `antes ${termo} depois`);
  await enviar(ana.page, 'outra mensagem');
  await expect(mensagem(ana.page, 'outra mensagem')).not.toHaveClass(/message-pending/);

  await ana.page.goto('/app/chat/busca');
  const campo = ana.page.getByRole('searchbox', { name: 'Buscar mensagens, pessoas ou canais' });
  await expect(campo).toBeFocused();
  await campo.fill(termo.toUpperCase());
  await campo.press('Enter');
  await expect(ana.page).toHaveURL(/\/app\/chat\/busca\?q=/);
  await expect(ana.page.getByRole('heading', { name: 'Mensagens (1)' })).toBeVisible();
  await expect(ana.page.locator('.search-result-item mark')).toHaveText(termo);
  await ana.page.locator('.search-result-item').first().click();
  await expect(ana.page).toHaveURL(new RegExp(`/app/chat/canal/${id}#msg-\\d+$`));
  await expect(mensagem(ana.page, termo)).toHaveClass(/message-highlight/);

  // Voltar: a busca continua lá.
  await ana.page.goBack();
  await expect(ana.page.getByRole('heading', { name: 'Mensagens (1)' })).toBeVisible();

  await campo.fill('inexistentezzz');
  await campo.press('Enter');
  await expect(ana.page.getByText('Nenhum resultado para "inexistentezzz".')).toBeVisible();

  vigia.conferir();
  await ana.contexto.close();
});

test('permissões: o leitor só lê, a consulta só vê a configuração, sem chave o módulo fecha — e a API recusa', async ({
  browser,
}) => {
  // Leo: chat.view.
  const leo = await abrirComo(browser, 'chatLeitor');
  const vigiaL = vigiar(leo.contexto);
  await leo.page.goto('/app/chat');
  await expect(leo.page.locator('.channel-title')).toContainText('Geral');
  await expect(leo.page.locator('.readonly-notice')).toHaveText(
    'Você não tem permissão para enviar mensagens.',
  );
  await expect(compositor(leo.page)).toHaveCount(0);
  await expect(leo.page.getByRole('link', { name: 'Explorar canais' })).toHaveCount(0);
  await expect(leo.page.getByRole('link', { name: 'Criar canal' })).toHaveCount(0);
  const menu = leo.page.getByRole('complementary', { name: 'Menu: Comunicação' });
  await expect(menu.getByRole('link')).toHaveText(['Chat']);
  await leo.page.goto('/app/chat/canais');
  await expect(leo.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await leo.page.goto('/app/chat/busca');
  await expect(leo.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await leo.page.goto('/app/admin/chat');
  await expect(leo.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  const [geral] = (await banco.pool.query(
    'SELECT id FROM chat_channels WHERE is_general = 1 LIMIT 1',
  )) as unknown as [{ id: number }[]];
  const envio = await chamarApi(leo.page, 'POST', `/chat/canais/${geral[0]!.id}/mensagens`, {
    conteudo: 'x',
  });
  expect(envio.status).toBe(403);
  expect((await chamarApi(leo.page, 'GET', '/chat/busca?q=abc')).status).toBe(403);
  expect((await chamarApi(leo.page, 'POST', '/chat/canais', { nome: 'e2e-nao' })).status).toBe(403);
  vigiaL.conferir();
  await leo.contexto.close();

  // Cora: só as consultas da configuração.
  const cora = await abrirComo(browser, 'chatConsulta');
  const vigiaC = vigiar(cora.contexto);
  await cora.page.goto('/app/chat');
  await expect(cora.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await cora.page.goto('/app/admin/chat');
  await expect(cora.page).toHaveURL(/\/app\/admin\/chat\/categorias$/);
  await expect(cora.page.getByRole('heading', { name: 'Categorias de canais' })).toBeVisible();
  await expect(cora.page.getByRole('heading', { name: 'Nova categoria' })).toHaveCount(0);
  await cora.page.getByRole('link', { name: 'Emojis personalizados' }).click();
  await expect(cora.page.getByRole('heading', { name: 'Emojis personalizados' })).toBeVisible();
  await expect(cora.page.getByRole('heading', { name: 'Novo emoji' })).toHaveCount(0);
  await cora.page.getByRole('link', { name: 'Mensagens', exact: true }).click();
  await expect(cora.page.getByLabel('Prazo para excluir a própria mensagem')).toBeDisabled();
  await expect(cora.page.getByRole('button', { name: 'Salvar' })).toHaveCount(0);
  const salvar = await chamarApi(cora.page, 'PUT', '/chat/configuracao/mensagens', {
    janelaSegundos: 300,
    excecaoModerador: false,
  });
  expect(salvar.status).toBe(403);
  vigiaC.conferir();
  await cora.contexto.close();

  // Vânia: nenhuma chave do chat.
  const vania = await abrirComo(browser, 'nucleoVazio');
  const vigiaV = vigiar(vania.contexto);
  await vania.page.goto('/app/chat');
  await expect(vania.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(
    vania.page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
  ).toBeVisible();
  expect((await chamarApi(vania.page, 'GET', '/chat/canais')).status).toBe(403);
  vigiaV.conferir();
  await vania.contexto.close();
});

test('configuração do módulo: categorias na lista do chat e prazo de exclusão', async ({ browser }) => {
  const moa = await abrirComo(browser, 'chatMod');
  const vigia = vigiar(moa.contexto);
  const s = sufixo();
  const canal = `e2e-categoria-${s}`;
  const idCanal = await criarCanal(moa.page, canal);
  try {
    // Categorias: criar com o canal, ver na lista do chat, renomear e remover.
    await moa.page.goto('/app/admin/chat');
    await expect(moa.page).toHaveURL(/\/app\/admin\/chat\/categorias$/);
    const nova = moa.page.locator('section').filter({ hasText: 'Nova categoria' });
    await nova.getByLabel('Nome').fill(`E2E Projetos ${s}`);
    await nova.getByLabel('Ordem').fill('1');
    await nova.getByLabel('Canais desta categoria').selectOption({ label: `#${canal}` });
    await nova.getByRole('button', { name: 'Criar categoria' }).click();
    await expect(moa.page.getByText('Categoria salva.')).toBeVisible();
    await expect(moa.page.locator('tbody tr').filter({ hasText: `E2E Projetos ${s}` })).toBeVisible();
    await moa.page.goto(`/app/chat/canal/${idCanal}`);
    const grupo = moa.page.locator('#chatSidebar').getByRole('group', { name: `E2E Projetos ${s}` });
    await expect(grupo.locator('.category-header')).toHaveText(`E2E Projetos ${s}`);
    await expect(grupo.getByRole('link', { name: canal })).toBeVisible();
    await moa.page.goto('/app/admin/chat/categorias');
    await moa.page.getByRole('button', { name: `Editar a categoria E2E Projetos ${s}` }).click();
    const linha = moa.page.locator('form').filter({ has: moa.page.getByRole('button', { name: 'Salvar' }) });
    await linha.getByLabel('Nome').fill(`E2E Renomeada ${s}`);
    await linha.getByRole('button', { name: 'Salvar' }).click();
    await expect(moa.page.locator('tbody tr').filter({ hasText: `E2E Renomeada ${s}` })).toBeVisible();
    await moa.page.getByRole('button', { name: `Remover a categoria E2E Renomeada ${s}` }).click();
    await expect(moa.page.getByText('Categoria removida.')).toBeVisible();
    await expect(moa.page.locator('tbody tr').filter({ hasText: `E2E Renomeada ${s}` })).toHaveCount(0);

    // Mensagens: o prazo de exclusão fica salvo.
    await moa.page.getByRole('link', { name: 'Mensagens', exact: true }).click();
    const prazo = moa.page.getByLabel('Prazo para excluir a própria mensagem');
    await prazo.selectOption('300');
    await moa.page.getByLabel('Moderadores podem excluir a qualquer momento').check();
    await moa.page.getByRole('button', { name: 'Salvar' }).click();
    await expect(moa.page.getByText('Configurações salvas.')).toBeVisible();
    await moa.page.reload();
    await expect(prazo).toHaveValue('300');
    await expect(moa.page.getByLabel('Moderadores podem excluir a qualquer momento')).toBeChecked();
    vigia.conferir();
  } finally {
    await banco.pool.query(
      "DELETE FROM settings WHERE setting_key IN ('chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')",
    );
    await moa.contexto.close();
  }
});

test('configuração do módulo: emoji personalizado (com o teto) no seletor e na mensagem', async ({
  browser,
}) => {
  test.skip(
    CONVIVENCIA,
    'grava em uploads/chat/emojis: no VPS, a pasta é do PHP até o modo sem PHP (etapa 11)',
  );
  const moa = await abrirComo(browser, 'chatMod');
  const vigia = vigiar(moa.contexto);
  // O emoji grande demais é recusado (413 ou 422, conforme o corpo chega): o erro de rede esperado.
  vigia.permitir(/status of 4(13|22) .*\/api\/chat\/configuracao\/emojis/);
  const s = sufixo();
  const idCanal = await criarCanal(moa.page, `e2e-emoji-${s}`);
  try {
    // Emojis: o teto de 256 KB, depois um emoji de verdade.
    await moa.page.goto('/app/admin/chat');
    await moa.page.getByRole('link', { name: 'Emojis personalizados' }).click();
    await expect(moa.page.getByText('PNG, GIF, JPG ou WebP, até 256 KB.', { exact: false })).toBeVisible();
    await moa.page.getByLabel('Nome').fill(`e2e_grande_${s}`);
    const grande = Buffer.concat([PNG, Buffer.alloc(300 * 1024)]);
    await moa.page
      .getByLabel('Imagem')
      .setInputFiles({ name: 'grande.png', mimeType: 'image/png', buffer: grande });
    await moa.page.getByRole('button', { name: 'Adicionar emoji' }).click();
    await expect(moa.page.getByText('Arquivo muito grande (máximo 256 KB).')).toBeVisible();
    const emoji = `e2e_ok_${s}`;
    await moa.page.getByLabel('Nome').fill(emoji);
    await moa.page.getByLabel('Imagem').setInputFiles({ name: 'ok.png', mimeType: 'image/png', buffer: PNG });
    await moa.page.getByRole('button', { name: 'Adicionar emoji' }).click();
    await expect(moa.page.getByText(`Emoji :${emoji}: adicionado.`)).toBeVisible();
    await imagemCarregada(moa.page.locator('tbody tr').filter({ hasText: emoji }).locator('img'));

    // No chat: o seletor mostra o emoji; na mensagem, a imagem.
    await moa.page.goto(`/app/chat/canal/${idCanal}`);
    await moa.page.getByRole('button', { name: 'Emoji', exact: true }).click();
    const seletor = moa.page.getByRole('dialog', { name: 'Inserir emoji' });
    await seletor.getByRole('textbox', { name: 'Buscar emoji' }).fill(emoji);
    await seletor.getByRole('button', { name: `:${emoji}:` }).click();
    await expect(compositor(moa.page)).toHaveValue(`:${emoji}: `);
    // O seletor devolve o foco ao botão ao fechar; a caixa o retoma (rev6b-01).
    await expect(compositor(moa.page)).toBeFocused();
    await compositor(moa.page).pressSequentially('combinado');
    await compositor(moa.page).press('Enter');
    const comEmoji = mensagem(moa.page, 'combinado');
    await imagemCarregada(comEmoji.getByRole('img', { name: `:${emoji}:` }));

    await moa.page.goto('/app/admin/chat/emojis');
    await moa.page.getByRole('button', { name: `Excluir o emoji :${emoji}:` }).click();
    await expect(moa.page.getByText('Emoji removido.')).toBeVisible();
    await expect(moa.page.locator('tbody tr').filter({ hasText: emoji })).toHaveCount(0);
    vigia.conferir();
  } finally {
    await moa.contexto.close();
  }
});

test('celular (390 px): sem rolagem lateral, lista de conversas na gaveta (Esc fecha), texto longo não alarga a tela', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna', { largura: 390, altura: 844 });
  const vigia = vigiar(ana.contexto);
  const nome = `e2e-celular-${sufixo()}`;
  const id = await criarCanal(ana.page, nome);
  await ana.page.goto(`/app/chat/canal/${id}`);
  await expect(ana.page.locator('.channel-title')).toContainText(nome);
  await semRolagemHorizontal(ana.page);
  const lista = ana.page.locator('#chatSidebar');
  await expect(lista).toBeHidden();

  const abrir = ana.page.locator('.channel-header').getByRole('button', { name: 'Abrir lista de conversas' });
  await abrir.click();
  await expect(lista).toBeVisible();
  await expect(lista.getByRole('button', { name: 'Fechar lista' })).toBeFocused();
  await ana.page.keyboard.press('Escape');
  await expect(lista).toBeHidden();
  await abrir.click();
  await lista.getByRole('link', { name: 'Geral' }).click();
  await expect(lista).toBeHidden();
  await expect(ana.page.locator('.channel-title')).toContainText('Geral');

  await ana.page.goto(`/app/chat/canal/${id}`);
  await enviar(ana.page, `${'a'.repeat(300)} https://example.com/${'b'.repeat(200)}`);
  await expect(ana.page.locator('.message')).toHaveCount(1);
  await semRolagemHorizontal(ana.page);
  await ana.page.goto('/app/chat/canais');
  await semRolagemHorizontal(ana.page);
  await ana.page.goto('/app/chat/busca?q=aaaa');
  await expect(ana.page.getByRole('heading', { name: /^Mensagens/ })).toBeVisible();
  await semRolagemHorizontal(ana.page);

  vigia.conferir();
  await ana.contexto.close();
});

test('status "Não perturbe" fica depois de reabrir; teclado no seletor e no menu; o service worker não guarda a API nem anexos', async ({
  browser,
}) => {
  const ana = await abrirComo(browser, 'chatAna', { serviceWorker: true });
  const vigia = vigiar(ana.contexto);
  const id = await criarCanal(ana.page, `e2e-status-${sufixo()}`);
  await ana.page.goto('/app/chat');
  await ana.page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Daqui em diante, navegações e pedidos com o service worker no controle.
  await ana.page.reload();
  await ana.page.goto(`/app/chat/canal/${id}`);

  const status = ana.page.getByRole('combobox', { name: 'Meu status' });
  await status.selectOption('dnd');
  await expect(avisoDoChat(ana.page)).toHaveText('Status atualizado.');
  await ana.page.reload();
  await expect(status).toHaveValue('dnd');
  await expect(ana.page.locator('.sidebar-user .user-avatar-sm')).toHaveClass(/dnd/);

  // Teclado: Esc fecha o seletor e o menu, e o foco volta ao botão.
  const botaoEmoji = ana.page.getByRole('button', { name: 'Emoji', exact: true });
  await botaoEmoji.click();
  await expect(ana.page.getByRole('dialog', { name: 'Inserir emoji' })).toBeVisible();
  await ana.page.keyboard.press('Escape');
  await expect(ana.page.getByRole('dialog', { name: 'Inserir emoji' })).toHaveCount(0);
  await expect(botaoEmoji).toBeFocused();
  const mais = ana.page.getByRole('button', { name: 'Mais opções' });
  await mais.click();
  await expect(mais).toHaveAttribute('aria-expanded', 'true');
  await expect(ana.page.getByRole('link', { name: 'Editar canal' })).toBeFocused();
  await ana.page.keyboard.press('Escape');
  await expect(mais).toHaveAttribute('aria-expanded', 'false');
  await expect(mais).toBeFocused();

  // Uma mensagem com anexo, baixado, e o cache do service worker sem /app/api.
  // Contra o ensaio do VPS com o PHP, sem o anexo (uploads/chat/ é do PHP até o
  // modo sem PHP da etapa 11); no modo sem PHP, com o anexo, como no e2e local.
  const texto = CONVIVENCIA ? 'sem anexo' : 'com anexo';
  if (!CONVIVENCIA) {
    await ana.page.locator('[data-teste="anexo-do-chat"]').setInputFiles({
      name: 'cache-e2e.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Texto fictício.\n'),
    });
  }
  await enviar(ana.page, texto);
  if (!CONVIVENCIA) {
    const cartao = ana.page.locator('.attachment-card').filter({ hasText: 'cache-e2e.txt' });
    const baixou = ana.page.waitForEvent('download');
    await cartao.click();
    await baixou;
  }
  await ana.page.reload();
  await expect(mensagem(ana.page, texto)).toBeVisible();
  const emCache = await ana.page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.length).toBeGreaterThan(0);
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);

  vigia.conferir();
  await ana.contexto.close();
});
