/**
 * Assistente e caixa de e-mail do Meu espaço (etapa 8; docs/porte-meu-espaco.md
 * §7): a Administração › Assistente (IA) entre "E-mail" e "Auditoria", só do
 * admin global; o menu da pessoa consulta a configuração (MS112); a prévia
 * de verdade (assinada pelo servidor), as marcas sensíveis e a confirmação.
 *
 * Nada sai da máquina: a chamada à API de IA (o envio e o "Testar a
 * conexão") é respondida no navegador (page.route), porque o destino da API
 * é fixo no servidor e só os testes de integração o trocam por um servidor
 * falso (meu-assistente.test.ts). A caixa de e-mail: o servidor de verdade
 * recusa o endereço interno (a trava de SSRF); a leitura da caixa usa
 * respostas simuladas no navegador (o IMAP de teste é 127.0.0.1, que a
 * própria trava recusa — meu-email.test.ts cobre o servidor).
 */
import { expect, test, type Page } from '@playwright/test';
import { Meu } from '@unificar/shared';
import { abrirBanco } from './apoio/banco';
import { limparMeu } from './apoio/meu';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
test.beforeAll(async () => limparMeu(banco.pool));
test.afterAll(async () => {
  await limparMeu(banco.pool);
  await banco.encerrar();
});

const CHAVE_FICTICIA = 'chave-ficticia-e2e-0001';

// As respostas simuladas (page.route) só valem para o que a página pede: com
// o service worker no controle, o pedido de /api sairia dele, por fora.
test.use({ serviceWorkers: 'block' });
const lateral = (page: Page) => page.getByRole('complementary', { name: 'Menu: Meu espaço' });

test('administração: o item entre E-mail e Auditoria, só do admin global; liga com chave e modelos fictícios', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin');
  const menu = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(menu.getByRole('link', { name: 'Assistente (IA)' })).toBeVisible();
  const itens = await menu.getByRole('link').allInnerTexts();
  const i = itens.map((t) => t.trim()).indexOf('Assistente (IA)');
  expect(itens[i - 1]?.trim()).toBe('E-mail');
  expect(itens[i + 1]?.trim()).toBe('Auditoria');
  await menu.getByRole('link', { name: 'Assistente (IA)' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/assistente$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Assistente (IA)' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Assistente (IA)' })).toHaveClass(/active/);
  // Sem lista de modelos, indisponível (DMS6).
  await expect(page.locator('[data-teste="sem-modelos"]')).toBeVisible();
  await page.getByLabel('Chave da API (Anthropic)').fill(CHAVE_FICTICIA);
  await page.getByLabel('Identificador do modelo 1').fill('modelo-teste-a');
  await page.getByLabel('Rótulo do modelo 1').fill('Modelo de teste A');
  await page.getByLabel('Preço de entrada do modelo 1').fill('300');
  await page.getByLabel('Preço de saída do modelo 1').fill('1500');
  await page.getByRole('button', { name: 'Mais um modelo' }).click();
  await page.getByLabel('Identificador do modelo 2').fill('modelo-teste-b');
  await page.getByLabel('Rótulo do modelo 2').fill('Modelo de teste B');
  await page.getByLabel('Preço de entrada do modelo 2').fill('100');
  await page.getByLabel('Preço de saída do modelo 2').fill('500');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Configuração do assistente salva.')).toBeVisible();
  await expect(page.locator('[data-teste="sem-modelos"]')).toHaveCount(0);
  await page.getByLabel('Assistente ligado').check();
  await page.getByLabel('Modelo', { exact: true }).selectOption('modelo-teste-a');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByLabel('Assistente ligado')).toBeChecked();
  // A chave nunca volta: o campo fica vazio, com o aviso de "guardada".
  await page.reload();
  await expect(page.getByLabel('Chave da API (Anthropic)')).toHaveValue('');
  await expect(page.getByLabel('Chave da API (Anthropic)')).toHaveAttribute('placeholder', /guardada/);
  const r = await chamarApi(page, 'GET', '/admin/assistente');
  expect(r.status).toBe(200);
  expect(JSON.stringify(r.json)).not.toContain(CHAVE_FICTICIA);
  // "Testar a conexão": a resposta da API de IA simulada no navegador.
  await page.route('**/app/api/admin/assistente/teste', (rota) =>
    rota.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        mensagem: 'Funcionou. A API respondeu: "ok" (10 tokens de entrada, 5 de saída, 12 ms).',
      }),
    }),
  );
  await page.getByRole('button', { name: 'Testar a conexão' }).click();
  await expect(page.getByText(/^Funcionou\. A API respondeu/)).toBeVisible();
  vigia.conferir();

  // Quem não é admin global: nem a tela nem a API.
  const contexto = await browser.newContext();
  const outra = await contexto.newPage();
  const vigia2 = vigiar(outra);
  vigia2.permitir(/status of 403/);
  await entrar(outra, 'meuAna');
  await outra.goto('/app/admin/assistente');
  await expect(outra.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  for (const [metodo, caminho] of [
    ['GET', '/admin/assistente'],
    ['PUT', '/admin/assistente'],
    ['POST', '/admin/assistente/teste'],
  ] as const) {
    expect((await chamarApi(outra, metodo, caminho, metodo === 'GET' ? undefined : {})).status, caminho).toBe(
      403,
    );
  }
  vigia2.conferir();
  await contexto.close();
});

test('Assistente da pessoa: o menu segue a configuração; prévia, marcas, confirmação e resposta', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // O "Resumir" sem solicitações abertas: a prévia responde 422 (nada a enviar).
  vigia.permitir(/status of 422/);
  await entrar(page, 'meuAna');
  await page.goto('/app/meu');
  await expect(lateral(page).getByRole('link', { name: 'Assistente' })).toBeVisible();
  await lateral(page).getByRole('link', { name: 'Assistente' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Assistente' })).toBeVisible();
  await expect(page.getByText(/^Resta US\$ /)).toBeVisible();
  // Texto com marca de CPF e de contexto assistencial (fictícios): a prévia para antes.
  const texto = 'Paciente do leito 3 com CPF 000.000.001-91: pedir a troca do curativo.';
  await page.getByLabel('Sua anotação').fill(texto);
  await page.getByRole('button', { name: 'Revisar o que será enviado' }).click();
  await expect(page.getByLabel('O que será enviado')).toHaveText(texto);
  await expect(page.getByText('Parei antes de enviar.')).toBeVisible();
  let enviado: unknown = null;
  await page.route('**/app/api/meu/assistente/envio', async (rota) => {
    enviado = rota.request().postDataJSON();
    const corpo: Meu.EnvioResposta = {
      resposta: '- Trocar o curativo (fictício)',
      enviado: texto,
      saldoCentavos: 1990,
    };
    await rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) });
  });
  await page.getByLabel(Meu.MENSAGENS_MEU.confirmoSemPaciente).check();
  await page.getByRole('button', { name: 'Enviar mesmo assim' }).click();
  const resposta = page.locator('section[aria-live="polite"]');
  await expect(resposta).toContainText('Trocar o curativo (fictício)');
  await expect(page.getByText('Resta US$ 19,90 no mês')).toBeVisible();
  // O que foi enviado é exatamente o texto da prévia, com a assinatura do servidor e a confirmação.
  expect(enviado).toMatchObject({ funcao: 'organizar', texto, confirmo: '1' });
  expect(String((enviado as { assinatura: string }).assinatura)).not.toBe('');
  // Resumir sem solicitações abertas: nada a enviar.
  await page.getByRole('link', { name: 'Resumir minhas solicitações abertas' }).click();
  await expect(page.getByText('Você não tem solicitações abertas — nada a enviar.')).toBeVisible();
  // Nada do texto no localStorage nem no cache.
  expect(JSON.stringify(await page.evaluate(() => ({ ...localStorage })))).not.toContain('curativo');
  // Desligado na administração: o item some do menu e a página dá 404 (MS112).
  await banco.pool.query("UPDATE settings SET setting_value = '0' WHERE setting_key = 'ia.ativo'");
  vigia.permitir(/status of 404/);
  await page.goto('/app/meu');
  await expect(lateral(page).getByRole('link', { name: 'Hoje' })).toBeVisible();
  await expect(lateral(page).getByRole('link', { name: 'Assistente' })).toHaveCount(0);
  vigia.conferir();
});

test('caixa de e-mail: endereço interno recusado pelo servidor; abrir, ler, responder e trancar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await entrar(page, 'meuAna');
  await page.goto('/app/meu/email');
  await expect(page.getByRole('heading', { level: 1, name: 'Minha caixa de e-mail' })).toBeVisible();
  // O endereço do cadastro já vem sugerido (email.php:239).
  await expect(page.getByLabel('Seu endereço de e-mail')).toHaveValue('e2e_meu_ana@example.com');
  await page.getByLabel('Servidor de leitura (IMAP)').fill('127.0.0.1');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(/Servidor de e-mail inválido: informe um endereço público/)).toBeVisible();

  // A caixa configurada e a leitura com respostas simuladas no navegador.
  let aberta = false;
  const conta = (): Meu.ContaResposta => ({
    configurada: true,
    host: 'imap.example.com',
    porta: 993,
    seguranca: 'ssl',
    usuario: 'e2e_meu_ana@example.com',
    caixa: 'INBOX',
    smtpHost: 'smtp.example.com',
    smtpPorta: 465,
    smtpSeg: 'ssl',
    ultimoOk: null,
    aberta,
    conexaoSegura: true,
  });
  let senhaRecebida = '';
  await page.route('**/app/api/meu/email', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(conta()) }),
  );
  await page.route('**/app/api/meu/email/abrir', async (r) => {
    senhaRecebida = String((r.request().postDataJSON() as { senha?: string }).senha ?? '');
    aberta = true;
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ mensagem: 'Caixa aberta.' }),
    });
  });
  await page.route('**/app/api/meu/email/mensagens', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        mensagens: [
          {
            uid: 7,
            de: { nome: 'Carla Fictícia', email: 'carla@example.com' },
            assunto: 'Escala de janeiro (e2e)',
            data: '2026-12-25 10:00:00',
            lida: false,
          },
        ],
        erro: null,
        trancou: false,
      }),
    }),
  );
  await page.route('**/app/api/meu/email/mensagens/7', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        uid: 7,
        de: { nome: 'Carla Fictícia', email: 'carla@example.com' },
        para: 'e2e_meu_ana@example.com',
        assunto: 'Escala de janeiro (e2e)',
        data: '2026-12-25 10:00:00',
        html: '<p>Segue a escala.</p>',
        texto: 'Segue a escala.',
        anexos: [],
        truncada: false,
        imagensBloqueadas: true,
        htmlGrandeDemais: false,
        assuntoResposta: 'Re: Escala de janeiro (e2e)',
        citacao: '> Segue a escala.',
      }),
    }),
  );
  await page.reload();
  const senha = page.getByLabel('Senha de aplicativo');
  await expect(senha).toBeFocused();
  await senha.pressSequentially('senha-ficticia-123');
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  expect(senhaRecebida).toBe('senha-ficticia-123');
  const lista = page.getByRole('region', { name: 'Mensagens' });
  await expect(lista).toContainText('Escala de janeiro (e2e)');
  await lista.getByRole('link', { name: /Escala de janeiro \(e2e\)/ }).click();
  await expect(page.getByText(Meu.NOVAS_MENSAGENS_MEU.imagensBloqueadas)).toBeVisible();
  await expect(page.getByText('Segue a escala.').first()).toBeVisible();
  const responder = page.getByRole('form', { name: 'Responder' });
  await expect(responder.getByLabel('Assunto')).toHaveValue('Re: Escala de janeiro (e2e)');
  await expect(responder.getByLabel('Para')).toHaveValue('carla@example.com');
  // A senha nunca fica no navegador.
  expect(JSON.stringify(await page.evaluate(() => ({ ...localStorage, ...sessionStorage })))).not.toContain(
    'senha-ficticia-123',
  );
  vigia.conferir();
});
