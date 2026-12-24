/**
 * RH parte (a) — a ficha funcional com o mesmo gesto da pessoa
 * (docs/porte-rh.md §15): abas pelo teclado e pelo endereço (#tabX),
 * recarregar; o atestado com CID só para quem tem certificates.view (XR4),
 * inclusive na impressão; novo atestado e documento com arquivo, o arquivo
 * grande demais (XR5) e o de treinamento na aba Treinamentos (DR4); salário,
 * pontos e elogio com texto em várias linhas; anonimizar e excluir com
 * confirmação e o voltar para a ficha que não existe mais.
 */
import { expect, test, type Page } from '@playwright/test';
import { RH_E2E } from './apoio/rh';
import { chamarApi, entrar, impressoes, interceptarImpressao, unico, vigiar } from './apoio/telas';
import { comBanco, linha } from './apoio/telasManutencao';

const F = RH_E2E.funcionarios;
const A = RH_E2E.atestado;

const PDF = {
  name: 'atestado-e2e.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'),
};
const GRANDE = {
  name: 'grande-e2e.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 16, 0x20)]),
};

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
const br = (iso: string) => iso.split('-').reverse().join('/');

async function abrirFicha(page: Page, nome: string): Promise<number> {
  const f = await linha<{ id: number }>('SELECT id FROM rh_employees WHERE full_name = ?', [nome]);
  if (!f) throw new Error('funcionário do e2e não encontrado');
  await page.goto(`/app/rh/funcionarios/${f.id}`);
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
  return f.id;
}

function aba(page: Page, rotulo: string) {
  return page
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: new RegExp(`^${rotulo}`) });
}

test('ficha: abas pelo teclado, a aba no endereço, recarregar mantém a aba', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  const id = await abrirFicha(page, F.ana.nome);
  await expect(page.locator('main')).toContainText(F.ana.cpf);
  // Observações em várias linhas continuam em várias linhas (texto, não HTML).
  const obs = page.locator('.rh-texto-livre', { hasText: 'Primeira linha da observação.' });
  await expect(obs).toBeVisible();
  expect(await obs.innerText()).toContain('Primeira linha da observação.\nSegunda linha da observação.');
  const dados = aba(page, 'Dados');
  await expect(dados).toHaveAttribute('aria-selected', 'true');
  await dados.focus();
  await page.keyboard.press('ArrowRight');
  const salario = aba(page, 'Salário');
  await expect(salario).toHaveAttribute('aria-selected', 'true');
  await expect(salario).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${id}#tabSalario$`));
  await expect(page.getByRole('tabpanel')).toContainText('2.750,00');
  await page.keyboard.press('End');
  await expect(aba(page, 'Histórico')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(dados).toHaveAttribute('aria-selected', 'true');
  await expect(dados).toBeFocused();

  // O link antigo com a aba (#tabVencimentos) abre nela; recarregar mantém.
  await page.goto(`/app/rh/funcionarios/${id}#tabVencimentos`);
  await expect(aba(page, 'Vencimentos')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toContainText('ASO periódico (e2e)');
  await page.reload();
  await expect(aba(page, 'Vencimentos')).toHaveAttribute('aria-selected', 'true');
  vigia.conferir();
});

test('atestado: CID, médico e arquivo só para quem tem certificates.view, também na impressão (XR4)', async ({
  browser,
}) => {
  for (const [conta, ve] of [
    ['rhGestor', true],
    ['rhVisualizador', false],
  ] as const) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, conta);
    const id = await abrirFicha(page, F.ana.nome);
    // Nenhum dos dois edita nem anonimiza.
    await expect(page.getByRole('button', { name: 'Anonimizar (LGPD)' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Editar$/ })).toHaveCount(0);
    await aba(page, 'Atestados').click();
    const painel = page.getByRole('tabpanel');
    await expect(painel.getByRole('cell', { name: String(A.dias), exact: true })).toBeVisible();
    if (ve) {
      await expect(painel.getByRole('columnheader', { name: 'CID' })).toBeVisible();
      await expect(painel).toContainText(A.cid);
      await expect(painel).toContainText(A.medico);
    } else {
      await expect(painel.getByRole('columnheader', { name: 'CID' })).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(A.cid);
      await expect(page.locator('body')).not.toContainText(A.medico);
      const r = await chamarApi(page, 'GET', `/rh/funcionarios/${id}`);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.json)).not.toContain(A.cid);
    }
    await page.goto(`/app/rh/funcionarios/${id}/impressao`);
    await expect(page.getByRole('heading', { name: 'Atestados Médicos' })).toBeVisible();
    if (ve) await expect(page.locator('body')).toContainText(A.cid);
    else await expect(page.locator('body')).not.toContainText(A.cid);
    vigia.conferir();
    await ctx.close();
  }
});

test('novo atestado e documento com arquivo; o arquivo grande demais volta como erro (XR5, DR4)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  const id = await abrirFicha(page, F.gil.nome);

  await page.getByRole('link', { name: /Novo Atestado/ }).click();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${id}/atestados/novo$`));
  const form = page.getByRole('form', { name: 'Novo Atestado' });
  await form.getByLabel('Data do Atestado').fill(hoje());
  await form.getByLabel('Dias de Afastamento').fill('2');
  await form.getByLabel('CID').fill('Z00.0');
  await form.getByLabel('Nome do Médico').pressSequentially('Dr. Inventado (e2e)');
  await form.getByLabel('Arquivo do Atestado').setInputFiles(GRANDE);
  await form.getByRole('button', { name: 'Cadastrar Atestado' }).click();
  await expect(page.getByText('Erro no upload: Arquivo muito grande. Máximo: 5MB.')).toBeVisible();
  await expect(page).toHaveURL(/\/atestados\/novo$/);
  // O que foi digitado continua lá.
  await expect(form.getByLabel('CID')).toHaveValue('Z00.0');
  await form.getByLabel('Arquivo do Atestado').setInputFiles(PDF);
  await form.getByRole('button', { name: 'Cadastrar Atestado' }).click();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${id}(#tab\\w+)?$`));
  await aba(page, 'Atestados').click();
  const painel = page.getByRole('tabpanel');
  await expect(painel).toContainText('Z00.0');
  const baixar = painel.getByRole('link', { name: `Baixar o atestado de ${br(hoje())}` });
  await expect(baixar).toBeVisible();
  const arquivo = await page.request.get((await baixar.getAttribute('href')) ?? '');
  expect(arquivo.status()).toBe(200);
  expect((await arquivo.body()).subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByRole('link', { name: /Enviar Documento/ }).click();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${id}/documentos/novo$`));
  const envio = page.getByRole('form', { name: 'Enviar Documento' });
  await envio.getByLabel('Tipo de Documento').selectOption('Treinamento');
  const titulo = unico('Certificado NR-32');
  await envio.getByLabel('Título / Descrição').fill(titulo);
  await envio.getByLabel('Arquivo', { exact: true }).setInputFiles(PDF);
  await envio.getByRole('button', { name: 'Enviar Documento' }).click();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${id}(#tab\\w+)?$`));
  await aba(page, 'Treinamentos').click();
  await expect(page.getByRole('tabpanel')).toContainText(titulo);
  vigia.conferir();
});

test('salário, pontos e elogio: lança, vê na aba e remove', async ({ page }) => {
  const vigia = vigiar(page);
  page.on('dialog', (d) => void d.accept());
  await entrar(page, 'rhCompleto');
  await abrirFicha(page, F.gil.nome);

  await aba(page, 'Salário').click();
  let painel = page.getByRole('tabpanel');
  await painel.getByLabel('Novo salário (R$)').fill('3100,50');
  await painel.getByLabel('Vigência a partir de').fill(hoje());
  await painel.getByLabel('Motivo').fill('Reajuste (e2e)');
  await painel.getByRole('button', { name: 'Lançar' }).click();
  await expect(painel).toContainText('3.100,50');
  await expect(painel).toContainText('Reajuste (e2e)');

  await aba(page, 'Pontuação').click();
  painel = page.getByRole('tabpanel');
  await painel.getByLabel('Pontos', { exact: true }).fill('10');
  await painel.getByLabel('Categoria (opcional)').fill('Pontualidade (e2e)');
  await painel.getByLabel('Motivo').fill('Chegou cedo (e2e)');
  await painel.getByRole('button', { name: 'Lançar' }).click();
  await expect(painel).toContainText('Chegou cedo (e2e)');
  await expect(painel).toContainText('+10');

  await aba(page, 'Elogios').click();
  painel = page.getByRole('tabpanel');
  await painel.getByLabel('De (opcional)').fill('Equipe da UTI (e2e)');
  await painel.getByLabel('Mensagem').fill('Primeira linha do elogio.\nSegunda linha do elogio.');
  await painel.getByRole('button', { name: 'Registrar' }).click();
  await expect(painel).toContainText('Primeira linha do elogio.');
  await expect(painel).toContainText('Equipe da UTI (e2e)');
  await painel.getByRole('button', { name: 'Remover elogio' }).first().click();
  await expect(painel).not.toContainText('Primeira linha do elogio.');
  vigia.conferir();
});

test('impressão: abre em outra aba com as seções do print.php e imprime', async ({ page, context }) => {
  const vigia = vigiar(context);
  await interceptarImpressao(context);
  await entrar(page, 'rhCompleto');
  const id = await abrirFicha(page, F.ana.nome);
  const [folha] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: /Imprimir \/ PDF/ }).click(),
  ]);
  await expect(folha).toHaveURL(new RegExp(`/app/rh/funcionarios/${id}/impressao$`));
  for (const h of ['Dados Pessoais', 'Dados Contratuais', 'Vencimentos e Obrigações', 'Atestados Médicos']) {
    await expect(folha.getByRole('heading', { name: h })).toBeVisible();
  }
  await expect(folha.locator('body')).toContainText(F.ana.nome);
  await expect(folha.locator('body')).toContainText(A.cid);
  // Página solta como o print.php: a barra fica no topo, sem o espaço da barra do portal.
  expect(await folha.evaluate(() => getComputedStyle(document.body).paddingTop)).toBe('0px');
  expect(await folha.locator('.rh-impressao .toolbar').evaluate((e) => e.getBoundingClientRect().top)).toBe(
    0,
  );
  // print.php: if ($employee['regional_council']) — sem conselho (NULL) não há a linha.
  await expect(folha.getByText('Conselho Regional', { exact: true })).toHaveCount(0);
  await folha.getByRole('button', { name: 'Imprimir / Salvar como PDF' }).click();
  await expect.poll(() => impressoes(folha)).toHaveLength(1);
  // 'N/A' (o que o formulário grava quando não há conselho) é verdadeiro no PHP: a linha aparece.
  await comBanco((pool) => pool.query("UPDATE rh_employees SET regional_council = 'N/A' WHERE id = ?", [id]));
  try {
    await folha.reload();
    const linhaConselho = folha.locator('tr', { hasText: 'Conselho Regional' });
    await expect(linhaConselho).toHaveCount(1);
    await expect(linhaConselho).toContainText('N/A');
  } finally {
    await comBanco((pool) =>
      pool.query('UPDATE rh_employees SET regional_council = NULL WHERE id = ?', [id]),
    );
  }
  vigia.conferir();
});

test('anonimizar (LGPD) e excluir pedem confirmação; voltar para a ficha apagada não quebra a tela', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/404|Not Found/);
  const confirmacoes: string[] = [];
  page.on('dialog', (d) => {
    confirmacoes.push(d.message());
    void d.accept();
  });
  await entrar(page, 'rhCompleto');
  const elisa = await abrirFicha(page, F.elisa.nome);
  await page.getByRole('button', { name: 'Anonimizar (LGPD)' }).click();
  await expect(page.getByText(/Registro anonimizado em/)).toBeVisible();
  await expect(page.locator('main')).not.toContainText(F.elisa.nome);
  await expect(page.locator('main')).not.toContainText(F.elisa.cpf);
  expect(confirmacoes.at(-1)).toContain('Anonimizar este funcionário (LGPD)?');
  const anonimo = await linha<{ full_name: string; cpf: string; email: string | null }>(
    'SELECT full_name, cpf, email FROM rh_employees WHERE id = ?',
    [elisa],
  );
  expect(anonimo?.full_name).not.toBe(F.elisa.nome);
  expect(anonimo?.cpf).toMatch(/^ANON/);
  expect(anonimo?.email ?? '').not.toContain('example.com');

  const davi = await abrirFicha(page, F.davi.nome);
  await page.getByRole('button', { name: /Excluir Funcionário/ }).click();
  expect(confirmacoes.at(-1)).toContain('Tem certeza que deseja excluir este funcionário?');
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios$/);
  await expect(page.getByRole('table')).not.toContainText(F.davi.nome);
  expect(await linha('SELECT id FROM rh_employees WHERE id = ?', [davi])).toBeUndefined();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/funcionarios/${davi}$`));
  await expect(page.getByText(/não encontrad/i).first()).toBeVisible();
  vigia.conferir();
});
