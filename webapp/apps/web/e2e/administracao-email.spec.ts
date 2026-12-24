/**
 * Administração > E-mail (docs/porte-administracao.md AD66–AD92) contra o
 * build de produção, com o SMTP FALSO dos testes (apps/api/test/apoio/
 * smtpFalso.ts, em 127.0.0.1) e o IMAP de teste do repositório
 * (scripts/imap_falso.py, credenciais fictícias) — nunca um servidor real:
 *
 *  - Configuração: servidor, porta, segurança e remetente gravados pela tela,
 *    "envio ligado" no topo das abas, valores de volta ao reabrir;
 *  - Teste de entrega: o SMTP falso recebe a mensagem, a tela vai ao detalhe
 *    ("aceito pelo servidor") e o histórico lista o teste;
 *  - Fila: "Processar agora" entrega o que está pendente; "Reenfileirar
 *    falhas" devolve a falha à fila;
 *  - Diagnóstico: portas de saída só no servidor configurado;
 *  - Recebimento: caixa gravada (senha colada), teste que só conta o total
 *    (nada de remetente nem assunto, XA22) e "Esquecer a senha";
 *  - Layout: a pré-visualização acompanha o que se digita (quadro com a
 *    própria CSP, XA23), salvar e restaurar o padrão;
 *  - quem não é admin global não abre as abas; celular, console e CSP limpos.
 *
 * Os endereços terminam em ".e2e@example.com" (o preparar.ts apaga o resto).
 */
import { expect, test } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { Administracao } from '@unificar/shared';
import { SmtpFalso } from '../../api/test/apoio/smtpFalso';
import { CAIXA_IMAP, limparEmailDaAdministracao, subirImapFalso } from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const banco = abrirBanco();
// A porta do IMAP de teste é escolhida pelo sistema ao subir (rev3-11).
let PORTA_IMAP = 0;
let smtp: SmtpFalso;
let imap: ChildProcess | null = null;

test.describe.configure({ mode: 'serial' });
test.skip(EXTERNO, 'o SMTP e o IMAP de teste ficam em 127.0.0.1, ao lado da API do e2e');

test.beforeAll(async () => {
  smtp = await SmtpFalso.iniciar();
  const caixa = await subirImapFalso();
  imap = caixa.processo;
  PORTA_IMAP = caixa.porta;
});

test.afterAll(async () => {
  await smtp?.parar();
  imap?.kill();
  // Só o que este arquivo grava: os grupos e as contas da tela são de
  // testes de outros arquivos que podem estar rodando no outro worker.
  await limparEmailDaAdministracao(banco.pool);
  await banco.encerrar();
});

test('configuração: grava o servidor pela tela, liga o envio e mostra de volta ao reabrir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin');
  await page
    .getByRole('complementary', { name: 'Menu: Administração' })
    .getByRole('link', { name: 'E-mail' })
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/email$/);
  await expect(page.getByRole('heading', { level: 1, name: 'E-mail' })).toBeVisible();
  const abas = page.getByRole('navigation', { name: 'Abas do e-mail' });
  await expect(abas.getByRole('link')).toHaveText(Administracao.ABAS_EMAIL.map((a) => a.rotulo));

  await page.locator('#email-host').fill('127.0.0.1');
  await page.locator('#email-porta').fill(String(smtp.porta));
  await page.locator('#email-seguranca').selectOption('');
  await page.locator('#email-usuario').fill('');
  await page.locator('#email-de').fill('portal.e2e@example.com');
  await page.locator('#email-nome').fill('Portal (e2e)');
  await page.locator('#email-tempo').fill('5');
  await page.locator('#email-ligado').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.emailSalvo)).toBeVisible();
  await expect(page.locator('[data-teste="estado-do-envio"]')).toContainText('envio ligado');

  await page.reload();
  await expect(page.locator('#email-host')).toHaveValue('127.0.0.1');
  await expect(page.locator('#email-porta')).toHaveValue(String(smtp.porta));
  await expect(page.locator('#email-de')).toHaveValue('portal.e2e@example.com');
  await expect(page.locator('#email-ligado')).toBeChecked();
  vigia.conferir();
});

test('teste de entrega: o SMTP falso recebe, a tela abre o detalhe e o histórico lista', async ({ page }) => {
  const vigia = vigiar(page);
  smtp.limpar();
  await entrar(page, 'admin');
  await page.goto('/app/admin/email');
  await page
    .getByRole('navigation', { name: 'Abas do e-mail' })
    .getByRole('link', { name: 'Teste de entrega' })
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/email\/teste$/);
  await expect(page.locator('[data-teste="testes-restantes"]')).toHaveText(
    /^\d+ de 12 testes restantes nesta hora$/,
  );
  await page.getByLabel('Enviar para').fill('entrega.e2e@example.com');
  await page.getByLabel(Administracao.CAMINHOS_TESTE.smtp).check();
  await page.getByRole('button', { name: 'Enviar teste' }).click();

  await expect(page).toHaveURL(/\/app\/admin\/email\/historico\/\d+$/);
  const detalhe = page.locator('[data-teste="detalhe-teste"]');
  await expect(detalhe).toContainText('aceito pelo servidor');
  await expect(detalhe).toContainText('entrega.e2e@example.com');
  await expect.poll(() => smtp.mensagens.length).toBeGreaterThan(0);
  expect(smtp.mensagens.some((m) => m.para.includes('entrega.e2e@example.com'))).toBe(true);
  const id = /historico\/(\d+)$/.exec(page.url())![1]!;

  // Voltar ao histórico: o teste na lista, com o link para reabrir.
  await page
    .getByRole('navigation', { name: 'Abas do e-mail' })
    .getByRole('link', { name: 'Histórico de testes' })
    .click();
  const historico = page.locator('[data-teste="historico-testes"]');
  await expect(
    historico.getByRole('row').filter({ hasText: 'entrega.e2e@example.com' }).first(),
  ).toContainText('aceito');
  await historico.getByRole('link', { name: `Ver o teste ${id}` }).click();
  await expect(page.locator('[data-teste="detalhe-teste"]')).toContainText('aceito pelo servidor');

  // Endereço inválido: o erro na aba, sem ir ao detalhe.
  await page.goto('/app/admin/email/teste');
  await page.getByLabel('Enviar para').fill('nao-e-email');
  await page.getByLabel('Enviar para').evaluate((e) => e.removeAttribute('type'));
  await page.getByRole('button', { name: 'Enviar teste' }).click();
  await expect(page.getByText(M.enderecoDestinoInvalido)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/admin\/email\/teste$/);
  vigia.conferir();
});

test('fila: "Processar agora" entrega o pendente; "Reenfileirar falhas" devolve a falha à fila', async ({
  page,
}) => {
  const vigia = vigiar(page);
  smtp.limpar();
  const [pendente] = (await banco.pool.query(
    `INSERT INTO mail_queue (to_email, subject, body_html, status) VALUES ('fila.e2e@example.com', 'Aviso de teste (e2e)', '<p>Teste</p>', 'pending')`,
  )) as unknown as [{ insertId: number }];
  const [falha] = (await banco.pool.query(
    `INSERT INTO mail_queue (to_email, subject, body_html, status, attempts, last_error)
     VALUES ('falha.e2e@example.com', 'Aviso que falhou (e2e)', '<p>Teste</p>', 'failed', 5, 'recusado (e2e)')`,
  )) as unknown as [{ insertId: number }];
  await entrar(page, 'admin');
  await page.goto('/app/admin/email/fila');
  await expect(page.locator('[data-teste="numeros-fila"]')).toBeVisible();
  await expect(page.locator('[data-teste="linhas-fila"]')).toContainText('fila.e2e@example.com');

  await page.getByRole('button', { name: 'Processar agora' }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: /processad|enviad/i })
      .first(),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const [l] = (await banco.pool.query('SELECT status FROM mail_queue WHERE id = ?', [
        pendente.insertId,
      ])) as unknown as [{ status: string }[]];
      return l[0]?.status;
    })
    .toBe('sent');
  expect(smtp.mensagens.some((m) => m.para.includes('fila.e2e@example.com'))).toBe(true);

  await page.getByRole('button', { name: 'Reenfileirar falhas' }).click();
  await expect(page.getByText(/e-mail\(s\) reenfileirado\(s\)\./)).toBeVisible();
  const [l] = (await banco.pool.query('SELECT status, attempts FROM mail_queue WHERE id = ?', [
    falha.insertId,
  ])) as unknown as [{ status: string; attempts: number }[]];
  expect(l[0]).toMatchObject({ status: 'pending', attempts: 0 });
  vigia.conferir();
});

test('diagnóstico: os itens deste servidor e as portas de saída só no servidor configurado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin/email/diagnostico');
  await expect(page.getByRole('button', { name: 'Verificar SPF, DKIM e DMARC' })).toBeVisible();
  await page.getByRole('button', { name: 'Testar portas de saída' }).click();
  const resultado = page.locator('[data-teste="resultado-rede"]');
  // As quatro portas, no servidor configurado (o SMTP falso escuta noutra: recusadas na hora).
  for (const porta of ['25', '465', '587', '2525']) {
    await expect(resultado).toContainText(`Porta ${porta}`, { timeout: 20_000 });
  }
  vigia.conferir();
});

test('recebimento: caixa gravada com a senha colada, teste que só conta o total, esquecer a senha', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await entrar(page, 'admin');
  await page.goto('/app/admin/email/recebimento');
  await page.locator('#mi-proto').selectOption('imap');
  await page.locator('#mi-host').fill('127.0.0.1');
  await page.locator('#mi-sec').selectOption('none');
  await page.locator('#mi-porta').fill(String(PORTA_IMAP));
  await page.locator('#mi-tempo').fill('3');
  await page.locator('#mi-usuario').fill(CAIXA_IMAP.usuario);
  // A senha colada da área de transferência, como quem copia do gerenciador de senhas.
  await page.evaluate((s) => navigator.clipboard.writeText(s), CAIXA_IMAP.senha);
  await page.locator('#mi-senha').focus();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.locator('#mi-senha')).toHaveValue(CAIXA_IMAP.senha);
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText(M.caixaSalva)).toBeVisible();
  // A senha guardada não volta para a tela.
  await page.reload();
  await expect(page.locator('#mi-senha')).toHaveValue('');
  await expect(page.locator('#mi-host')).toHaveValue('127.0.0.1');

  await page.locator('#mi-ciclo').uncheck();
  await page.getByRole('button', { name: 'Testar recebimento' }).click();
  const resultado = page.locator('[data-teste="resultado-caixa"]');
  await expect(resultado).toContainText('Caixa acessada com sucesso', { timeout: 15_000 });
  await expect(resultado).not.toContainText(/From:|Subject:|senha-de-teste/);

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Esquecer a senha' }).click();
  await expect(page.getByText(M.senhaDaCaixaRemovida)).toBeVisible();
  vigia.conferir();
});

test('layout: a pré-visualização acompanha o que se digita; salvar e restaurar o padrão', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin/email/layout');
  const quadro = page.frameLocator('iframe[title="Pré-visualização do e-mail"]');
  await expect(quadro.locator('body')).toBeVisible();
  // seg1-04: o quadro manda o Referer da própria origem (a página do app é
  // no-referrer), a prova do pedido em navegador sem Sec-Fetch-Site.
  await expect(page.locator('iframe[title="Pré-visualização do e-mail"]')).toHaveAttribute(
    'referrerpolicy',
    'same-origin',
  );
  await page.locator('#ml-signature').fill('Equipe de testes do e2e');
  await expect(quadro.locator('body')).toContainText('Equipe de testes do e2e', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(page.getByText(/Layout dos e-mails salvo|Layout salvo/).first()).toBeVisible();
  await page.reload();
  await expect(page.locator('#ml-signature')).toHaveValue('Equipe de testes do e2e');
  // A pré-visualização vem do servidor com a própria CSP (sem script).
  const previa = await chamarApi(page, 'GET', '/admin/email/layout/previa');
  expect(previa.status).toBe(200);

  page.once('dialog', (d) => {
    expect(d.message()).toBe('Restaurar o layout padrão dos e-mails?');
    void d.accept();
  });
  await page.getByRole('button', { name: 'Restaurar padrão' }).click();
  await expect(page.getByText(M.layoutRestaurado)).toBeVisible();
  await expect(page.locator('#ml-signature')).not.toHaveValue('Equipe de testes do e2e');
  vigia.conferir();
});

test('sem ser admin global as abas não abrem; no celular, nenhuma aba rola de lado', async ({ browser }) => {
  const leitor = await browser.newContext();
  const pl = await leitor.newPage();
  await entrar(pl, 'leitor');
  await pl.goto('/app/admin/email/fila');
  await expect(pl.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  expect((await chamarApi(pl, 'POST', '/admin/email/fila/processar', {})).status).toBe(403);
  expect((await chamarApi(pl, 'GET', '/admin/email/layout/previa')).status).toBe(403);
  await leitor.close();

  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await entrar(page, 'admin');
  for (const aba of Administracao.ABAS_EMAIL) {
    await page.goto(`/app/admin/email/${aba.caminho}`);
    await expect(page.getByRole('heading', { level: 1, name: 'E-mail' })).toBeVisible();
    await semRolagemHorizontal(page);
  }
  vigia.conferir();
  await contexto.close();
});
