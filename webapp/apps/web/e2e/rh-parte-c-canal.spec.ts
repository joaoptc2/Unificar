/**
 * Canal de denúncias anônimo (RH8; docs/porte-rh-parte-c.md RHC10–RHC25,
 * XR201–XR209, DR201–DR204), com o mesmo gesto da pessoa: a funcionária
 * abre a denúncia com anexo (digitando e escolhendo o arquivo), recebe o
 * recibo uma vez, sai e volta (o recibo some); alguém sem login acompanha
 * pelo protocolo e pela chave (errando antes), responde; a comissão apura e
 * escreve; o denunciante lê a resposta "por volta das HH h". O RH (preset
 * "rh") recebe 403 na lista; quem só lê não apura; quem não tem a chave de
 * abrir recebe 403 no canal.
 *
 * Anonimato do lado da tela (XR201, XR202, XR205): os pedidos sem rastro saem
 * sem cookie, sem token CSRF e sem Referer; protocolo e chave nunca vão para
 * a URL, o histórico, o armazenamento do navegador nem o cache do service
 * worker. No banco: a linha sem usuário, com a hora cheia e o anexo
 * renomeado (RHC12–RHC14).
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrarC } from './apoio/rhParteC';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const ASSUNTO = `Assunto da denúncia e2e ${Date.now().toString(36)}`;
const RELATO = 'Relato fictício com mais de vinte caracteres para o teste do canal.';
const RESPOSTA = 'Complemento fictício enviado pelo denunciante.';
const MENSAGEM_COMISSAO = 'A comissão pede mais detalhes fictícios.';
const recibo = { protocolo: '', chave: '' };

/** Guarda os cabeçalhos com que saíram os pedidos ao contexto sem rastro. */
function vigiarSemRastro(page: Page): Promise<Record<string, string>>[] {
  const pedidos: Promise<Record<string, string>>[] = [];
  page.on('request', (r: Request) => {
    if (r.url().includes('/api/sem-rastro/')) pedidos.push(r.allHeaders());
  });
  return pedidos;
}

/** Nenhum pedido sem rastro levou cookie, token CSRF ou Referer; devolve quantos foram. */
async function conferirSemRastro(pedidos: Promise<Record<string, string>>[]): Promise<number> {
  const lista = await Promise.all(pedidos);
  for (const h of lista) {
    expect(h.cookie, 'cookie no pedido sem rastro').toBeUndefined();
    expect(h['x-csrf-token'], 'token CSRF no pedido sem rastro').toBeUndefined();
    expect(h.referer, 'Referer no pedido sem rastro').toBeUndefined();
  }
  return lista.length;
}

/** Nada do recibo no armazenamento do navegador nem no cache do service worker. */
async function conferirNadaGuardado(page: Page): Promise<void> {
  const guardado = await page.evaluate(async () => {
    const partes: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      partes.push(k, localStorage.getItem(k) ?? '');
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)!;
      partes.push(k, sessionStorage.getItem(k) ?? '');
    }
    const urls: string[] = [];
    if ('caches' in window) {
      for (const nome of await caches.keys()) {
        const c = await caches.open(nome);
        for (const r of await c.keys()) urls.push(r.url);
      }
    }
    return { texto: partes.join('\n'), urls, historico: history.length };
  });
  expect(guardado.texto).not.toContain(recibo.protocolo);
  expect(guardado.texto).not.toContain(recibo.chave);
  expect(guardado.urls.filter((u) => u.includes('/api/'))).toEqual([]);
  expect(guardado.urls.join('\n')).not.toContain(recibo.protocolo);
}

test('a funcionária abre a denúncia com anexo e vê o recibo uma vez; ao voltar, ele some', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const semRastro = vigiarSemRastro(page);
  await entrarC(page, 'func');
  await page.goto('/app/canal/denuncia');
  await expect(
    page
      .getByRole('heading', { name: /Canal de denúncias/ })
      .or(page.getByText('Abrir denúncia anônima').first()),
  ).toBeVisible();
  const form = page.getByRole('form', { name: 'Abrir denúncia anônima' });
  await form.getByLabel('Categoria').selectOption('fraude');
  await form.getByLabel('Assunto').fill(ASSUNTO);
  // Relato curto: o navegador barra o envio (minlength=20, como o campo do PHP) e nada sai.
  await form.getByLabel('Relato').fill('curto demais');
  await form.getByLabel('Li como o canal funciona e vou guardar o protocolo e a chave.').check();
  await form.getByRole('button', { name: 'Enviar denúncia' }).click();
  expect(await form.getByLabel('Relato').evaluate((el) => (el as HTMLTextAreaElement).checkValidity())).toBe(
    false,
  );
  await expect(page.getByText('Denúncia registrada')).toHaveCount(0);
  await form.getByLabel('Relato').fill(RELATO);
  await form.getByLabel('Local / setor').pressSequentially('Corredor fictício');
  await form.getByLabel('Anexo (opcional)').setInputFiles({
    name: 'meu-nome-no-arquivo.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  });
  await form.getByRole('button', { name: 'Enviar denúncia' }).click();

  await expect(page.getByText('Denúncia registrada')).toBeVisible();
  recibo.protocolo = await page.getByLabel('Protocolo').inputValue();
  recibo.chave = await page.getByLabel('Chave de acompanhamento').inputValue();
  expect(recibo.protocolo).toMatch(/^DEN-\d{4}-[2-9A-HJ-NP-Z]{6}$/);
  expect(recibo.chave).toMatch(/^[0-9a-f]{32}$/);
  // O recibo nunca vai para a URL (XR201).
  expect(page.url()).not.toContain(recibo.protocolo);
  expect(page.url()).not.toContain(recibo.chave);
  await conferirNadaGuardado(page);
  expect(await conferirSemRastro(semRastro)).toBe(1);

  // Sair e voltar: o recibo some (só existe no estado da tela).
  await page.goto('/app/');
  await page.goBack();
  await expect(page.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();
  await expect(page.getByText('Denúncia registrada')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();
  await conferirNadaGuardado(page);
  vigia.conferir();

  // No banco: sem quem abriu, com a hora cheia e o anexo renomeado (RHC12–RHC14).
  const banco = abrirBanco();
  try {
    const [l] = (await banco.pool.query(
      `SELECT category, attachment_name, attachment_path, MINUTE(created_at) AS mi, SECOND(created_at) AS se,
              created_at = updated_at AS iguais, status
         FROM rh_complaints WHERE protocol = ?`,
      [recibo.protocolo],
    )) as unknown as [
      {
        category: string;
        attachment_name: string;
        attachment_path: string;
        mi: number;
        se: number;
        iguais: number;
        status: string;
      }[],
    ];
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({
      category: 'fraude',
      attachment_name: 'anexo.pdf',
      mi: 0,
      se: 0,
      iguais: 1,
      status: 'nova',
    });
    expect(l[0]!.attachment_path).not.toContain('meu-nome');
    const [aud] = (await banco.pool.query(
      "SELECT COUNT(*) AS n FROM audit_log WHERE module = 'rh' AND entity = 'complaints' AND created_at > NOW() - INTERVAL 5 MINUTE AND action <> 'update'",
    )) as unknown as [{ n: number }[]];
    expect(Number(aud[0]!.n), 'auditoria de quem abriu').toBe(0);
  } finally {
    await banco.encerrar();
  }
});

test('sem login, o denunciante erra a chave, acerta e responde à comissão', async ({ page }) => {
  const vigia = vigiar(page);
  // A chave errada volta como recusa da consulta (o navegador a escreve no console).
  vigia.permitir(/status of 422 .*\/api\/sem-rastro\/rh\/denuncias\/consulta/);
  const semRastro = vigiarSemRastro(page);
  await page.goto('/app/canal/acompanhar');
  const form = page.getByRole('form', { name: 'Acompanhar denúncia' });
  await form.getByLabel('Protocolo').fill(recibo.protocolo.toLowerCase());
  await form.getByLabel('Chave').fill('0'.repeat(32));
  await form.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Protocolo ou chave não conferem.');
  // O protocolo em minúsculas e com espaços confere (RHC21), a chave colada também.
  await form.getByLabel('Chave').fill(` ${recibo.chave.toUpperCase()} `);
  await form.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByText(ASSUNTO)).toBeVisible();
  await expect(page.getByText('Ainda sem conclusão. Volte a consultar mais tarde.')).toBeVisible();
  await expect(page.getByText('Nenhuma mensagem.')).toBeVisible();
  expect(page.url()).not.toContain(recibo.protocolo);
  await page.getByLabel('Responder à comissão').fill(RESPOSTA);
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mensagem enviada à comissão.' })).toBeVisible();
  await expect(page.getByText(RESPOSTA)).toBeVisible();
  // A mensagem do denunciante aparece só com a data (seguranca-lgpd-06).
  await expect(page.getByText(/^Você · \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  expect(await conferirSemRastro(semRastro)).toBe(3);
  await conferirNadaGuardado(page);
  vigia.conferir();
});

test('a comissão vê o balão de mensagem aguardando, apura e escreve ao denunciante', async ({ page }) => {
  const vigia = vigiar(page);
  await entrarC(page, 'comissao');
  // O menu leva a comissão às denúncias (RHC3).
  await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await page.getByRole('link', { name: 'Denúncias', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/rh\/denuncias$/);
  const linha = page.locator('tr', { hasText: recibo.protocolo });
  await expect(linha).toContainText(ASSUNTO);
  await expect(linha.getByLabel('Com anexo')).toBeVisible();
  await expect(linha.getByTitle('Mensagem do denunciante aguardando resposta da comissão')).toBeVisible();
  await linha.getByRole('link', { name: `Abrir a denúncia ${recibo.protocolo}` }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Denúncia ${recibo.protocolo}`) })).toBeVisible();
  await expect(page.getByText(RELATO)).toBeVisible();
  await expect(page.getByText(RESPOSTA)).toBeVisible();
  await expect(page.getByText('Denunciante anônimo.')).toBeVisible();
  // O anexo baixa pela rota de download por tipo (RHC6), com o nome guardado.
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Baixar anexo' }).click(),
  ]);
  expect(baixado.suggestedFilename()).toBe('anexo.pdf');

  await page.getByLabel('Mensagem ao denunciante').or(page.locator('#den-msg')).fill(MENSAGEM_COMISSAO);
  await page.getByRole('button', { name: 'Enviar ao denunciante' }).click();
  await expect(
    page.getByText('Mensagem enviada. O denunciante a verá ao consultar o protocolo.'),
  ).toBeVisible();
  const apuracao = page.getByRole('form', { name: 'Apuração' });
  // A mensagem passou a denúncia para "Em apuração" (RHC20).
  await expect(apuracao.getByLabel('Status')).toHaveValue('em_apuracao');
  await apuracao.getByLabel('Notas internas (só a comissão vê)').fill('Nota interna fictícia.');
  await apuracao.getByRole('button', { name: 'Salvar apuração' }).click();
  await expect(page.getByText('Denúncia atualizada: Em apuração.')).toBeVisible();
  vigia.conferir();
});

test('o denunciante lê a mensagem da comissão "por volta das HH h"', async ({ page }) => {
  await page.goto('/app/canal/acompanhar');
  const form = page.getByRole('form', { name: 'Acompanhar denúncia' });
  await form.getByLabel('Protocolo').fill(recibo.protocolo);
  await form.getByLabel('Chave').fill(recibo.chave);
  await form.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByText(MENSAGEM_COMISSAO)).toBeVisible();
  await expect(page.getByText(/^Comissão · \d{2}\/\d{2}\/\d{4}, por volta das \d{2} h$/)).toBeVisible();
  await expect(page.getByText('Em apuração', { exact: true })).toBeVisible();
});

test('o RH (preset "rh") recebe 403 nas denúncias; quem só lê não apura; sem a chave de abrir, 403 no canal', async ({
  page,
}) => {
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/denuncias');
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Denúncias' })).toHaveCount(0);

  await page.context().clearCookies();
  await entrarC(page, 'leitor');
  await page.goto('/app/rh/denuncias');
  await page.getByRole('link', { name: `Abrir a denúncia ${recibo.protocolo}` }).click();
  await expect(page.getByText('Você pode ver, mas não apurar (permissão complaints.respond).')).toBeVisible();
  await expect(page.getByRole('form', { name: 'Apuração' }).getByLabel('Status')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Enviar ao denunciante' })).toHaveCount(0);

  await page.context().clearCookies();
  await entrarC(page, 'semCanal');
  await page.goto('/app/canal/denuncia');
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
});

test('o canal no celular (390 px) e pelo teclado, com o contraste da Aparência', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/canal/acompanhar');
  await expect(page.getByRole('form', { name: 'Acompanhar denúncia' })).toBeVisible();
  await semRolagemHorizontal(page);
  expect(abaixoDoMinimo(await medirContraste(page, 'main'))).toEqual([]);
  // Só o teclado: Tab até o protocolo, digita, Tab para a chave, Enter envia.
  await page.locator('body').click();
  await page.keyboard.press('Tab');
  let foco = '';
  for (let i = 0; i < 6 && foco !== 'den-c-protocolo'; i++) {
    foco = await page.evaluate(() => document.activeElement?.id ?? '');
    if (foco !== 'den-c-protocolo') await page.keyboard.press('Tab');
  }
  expect(foco).toBe('den-c-protocolo');
  await page.keyboard.type(recibo.protocolo);
  await page.keyboard.press('Tab');
  await page.keyboard.type(recibo.chave);
  await page.keyboard.press('Enter');
  await expect(page.getByText(ASSUNTO)).toBeVisible();
  await semRolagemHorizontal(page);

  await entrarC(page, 'func');
  await page.goto('/app/canal/denuncia');
  await expect(page.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();
  await semRolagemHorizontal(page);
  expect(abaixoDoMinimo(await medirContraste(page, 'main'))).toEqual([]);
});
