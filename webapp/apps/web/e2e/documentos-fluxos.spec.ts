/**
 * Documentos (parte 1) — fluxos da Qualidade pela tela (roteiro DOC-04 a
 * DOC-11, DOC-18, DOC-19; docs/porte-documentos.md, D36–D101): ver, criar
 * pelo editor e por arquivo, editar, versionar (com o R31: abrir e salvar sem
 * mexer não cria versão), baixar o arquivo e a versão, imprimir, PDF,
 * aprovar, enviar, devolver, marcar como revisado e remover. Em cada passo, o
 * aviso exato do PHP, nenhum erro de console e nenhuma recusa de CSP.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import {
  SEMEADOS,
  dataBr,
  hojeSP,
  idDoDocumento,
  idDoSetor,
  pdfDeTeste,
  somarMeses,
  txtDeTeste,
} from './apoio/documentos';
import { entrar, impressoes, interceptarImpressao, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento, literal } from './apoio/telasDocumentos';

const anoQueVem = Number(hojeSP().slice(0, 4)) + 1;

/** As linhas do quadro "Informações": rótulo → texto. */
async function informacoes(page: Page): Promise<Record<string, string>> {
  await page.locator('.doc-tabela-informacoes').waitFor();
  const linhas = page.locator('.doc-tabela-informacoes tr');
  const saida: Record<string, string> = {};
  for (const tr of await linhas.all()) {
    const k = (await tr.locator('th').innerText()).trim().toLowerCase();
    saida[k] = (await tr.locator('td').innerText()).replace(/\s+/g, ' ').trim();
  }
  return saida;
}

async function ids(titulos: { setor?: string; documento?: string }) {
  const banco = abrirBanco();
  try {
    return {
      setor: titulos.setor ? await idDoSetor(banco.pool, titulos.setor) : 0,
      documento: titulos.documento ? await idDoDocumento(banco.pool, titulos.documento) : 0,
    };
  } finally {
    await banco.encerrar();
  }
}

/** Atualizar no formulário de edição e esperar a visualização com o aviso. */
async function atualizar(page: Page, esperado: string): Promise<void> {
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(aviso(page, esperado)).toBeVisible();
  await expect(aviso(page, esperado)).toHaveText(esperado);
}

test('DOC-04: ver o POP — selos, Informações, pré-visualização, ciência, históricos e ações', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/controlados?busca=exemplo');
  await page.getByRole('link', { name: SEMEADOS.pop, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`POP-ENF-001 ${SEMEADOS.pop}`);
  await expect(page).toHaveTitle(new RegExp(`^${literal(SEMEADOS.pop)} — `));
  const selos = page.getByLabel('Situação do documento');
  await expect(selos.locator('.badge')).toHaveText([
    'Controlado',
    'Aprovado',
    /^Válido \(\d+ dias\)$/,
    'Interno',
    'Escrito no sistema',
  ]);
  const info = await informacoes(page);
  const validade = `${anoQueVem}-08-31`;
  expect(info['validade']).toBe(`${dataBr(validade)} (aviso 30 dias antes)`);
  expect(info['próxima revisão']).toBe(`${dataBr(somarMeses(validade, 6))} (a cada 6 meses)`);
  expect(info['layout / fonte']).toBe('Padrão A4 (retrato) · Arial 11pt');
  expect(info['aprovado por']).toMatch(/^Quézia Qualidade \(e2e\) em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  // O papel na pré-visualização (o iframe da API, com a CSP de nonce).
  const previa = page.frameLocator('iframe[title="Pré-visualização do documento"]');
  await expect(previa.getByText('Higienização das mãos').filter({ visible: true }).first()).toBeVisible();
  // Ciência (ciclo 1), com a leitura semeada.
  const ciencia = page.getByRole('region', { name: /Ciência do documento/ });
  await expect(ciencia).toContainText('ciclo 1');
  await expect(ciencia.locator('tbody')).toContainText('Bruno Fictício (e2e)');
  await expect(page.getByRole('region', { name: 'Histórico de modificações' })).toContainText(
    'Documento cadastrado',
  );
  await expect(page.getByRole('region', { name: 'Histórico de versões' })).toContainText(
    'Versão inicial (fictícia)',
  );
  const lateral = page.getByRole('region', { name: 'Documento', exact: true });
  await expect(lateral.getByRole('link', { name: 'Visualizar' })).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Imprimir / PDF' })).toHaveAttribute(
    'href',
    /\/papel\?imprimir=1$/,
  );
  const acoes = page.getByRole('region', { name: 'Ações', exact: true });
  await expect(acoes.getByRole('link', { name: 'Editar' })).toBeVisible();
  await expect(acoes.getByRole('button', { name: 'Remover' })).toBeVisible();
  vigia.conferir();
});

/**
 * O layout padrão com fonte e tamanho padrão (Arial 11pt), como o ambiente de
 * testes configura (scripts/ambiente-testes.php): sem eles, o select fica na
 * 1ª opção da lista, como no PHP (fillSelect do doc-form.js). Devolve como
 * estava no fim.
 */
async function comPadraoDoLayout(fn: () => Promise<void>): Promise<void> {
  const banco = abrirBanco();
  const [linhas] = (await banco.pool.query(
    'SELECT id, default_font AS fonte, default_font_size AS tamanho FROM intra_layouts WHERE is_default = 1 AND active = 1 ORDER BY id LIMIT 1',
  )) as unknown as [{ id: number; fonte: string | null; tamanho: string | null }[]];
  const antes = linhas[0]!;
  try {
    await banco.pool.query(
      "UPDATE intra_layouts SET default_font = 'Arial', default_font_size = '11pt' WHERE id = ?",
      [antes.id],
    );
    await fn();
  } finally {
    await banco.pool.query('UPDATE intra_layouts SET default_font = ?, default_font_size = ? WHERE id = ?', [
      antes.fonte,
      antes.tamanho,
      antes.id,
    ]);
    await banco.encerrar();
  }
}

test('DOC-06 e DOC-11: novo pelo editor (layout, Arial 11pt), 29/02 → 28/02 e salvar sem mexer não cria versão', async ({
  page,
}) => {
  await comPadraoDoLayout(() => doc06(page));
});

async function doc06(page: Page): Promise<void> {
  const vigia = vigiar(page);
  const titulo = unico('POP de teste do roteiro');
  const { setor } = await ids({ setor: 'Qualidade' });
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/controlados');
  await page.getByRole('link', { name: 'Novo documento' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/novo$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Novo documento Controlado');
  await expect(page.getByRole('link', { name: 'Controlado', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page).toHaveTitle(/^Novo documento controlado — /);
  await page.getByLabel('Código').fill('POP-QUA-900');
  await page.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await page.getByLabel('Categoria').selectOption('POPs');
  await page.getByLabel('Setor', { exact: true }).selectOption(String(setor));
  await page.getByLabel('Validade').fill('2028-02-29');
  await page.getByLabel('Revisão a cada').fill('12');
  await page.getByText('Escrever no sistema', { exact: true }).click();
  await expect(page.getByLabel('Layout de página (papel timbrado)').locator('option:checked')).toHaveText(
    'Padrão A4 (retrato) — A4 retrato',
  );
  await expect(page.getByLabel('Fonte do texto')).toHaveValue('Arial');
  await expect(page.getByLabel('Tamanho', { exact: true })).toHaveValue('11pt');
  const texto = page.getByRole('textbox', { name: 'Texto do documento' });
  await texto.click();
  await page.keyboard.type('Primeira linha inventada.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Segunda linha inventada.');
  await expect(page.getByRole('combobox', { name: 'Status inicial' })).toHaveValue('approved');
  await expect(page.getByText('Você pode publicar direto ou deixar para aprovação.')).toBeVisible();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/documentos\/\d+$/);
  const info = await informacoes(page);
  expect(info['validade']).toBe('29/02/2028 (aviso 30 dias antes)');
  expect(info['próxima revisão']).toBe('28/02/2029 (a cada 12 meses)');
  expect(info['layout / fonte']).toBe('Padrão A4 (retrato) · Arial 11pt');
  await expect(page.getByLabel('Situação do documento')).toContainText('Aprovado');
  await expect(page.getByRole('region', { name: 'Versão v1' })).toContainText(
    'Ao editar, a versão anterior é salva automaticamente.',
  );

  // DOC-11: abrir e salvar sem mexer, duas vezes — sem "Nova versão registrada." (R31).
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole('region', { name: 'Ações', exact: true })
      .getByRole('link', { name: 'Editar' })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar documento Controlado');
    await expect(page.getByRole('textbox', { name: 'Texto do documento' })).toContainText(
      'Segunda linha inventada.',
    );
    await atualizar(page, 'Documento atualizado com sucesso!');
  }
  await expect(page.getByRole('region', { name: 'Versão v1' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Histórico de versões' })).toHaveCount(0);
  vigia.conferir();
}

test('DOC-11: o Alvará semeado — Editar e Atualizar sem mexer, duas vezes, não grava versão', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const { documento } = await ids({ documento: SEMEADOS.alvara });
  for (let i = 0; i < 2; i++) {
    await page.goto(`/app/documentos/${documento}/editar`);
    await expect(page.getByRole('textbox', { name: 'Texto do documento' })).toContainText('Alvará sanitário');
    await atualizar(page, 'Documento atualizado com sucesso!');
  }
  await expect(page.getByRole('region', { name: 'Versão v1' })).toBeVisible();
  vigia.conferir();
});

test('DOC-05: editar a validade (dias 31) — próxima revisão 30/06 e fim de fevereiro, com versão nova', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('POP validade 31');
  const { setor } = await ids({ setor: 'Enfermagem' });
  await entrar(page, 'docQualidade');
  const id = await criarDocumento(page, {
    titulo,
    setorId: String(setor),
    validade: `${anoQueVem}-08-31`,
    revisaoMeses: '6',
  });
  await page.goto(`/app/documentos/${id}/editar`);
  await expect(page.getByText(/a versão anterior é guardada automaticamente \(v1 → v2\)/)).toBeVisible();
  await page.getByLabel('Validade').fill(`${anoQueVem}-05-31`);
  await page.getByLabel('Revisão a cada').fill('1');
  await page.getByLabel('Notas da alteração').fill('Renovação fictícia');
  await atualizar(page, 'Documento atualizado com sucesso! Nova versão registrada.');
  await expect
    .poll(async () => (await informacoes(page))['próxima revisão'])
    .toBe(`30/06/${anoQueVem} (a cada 1 meses)`);

  await page
    .getByRole('region', { name: 'Ações', exact: true })
    .getByRole('link', { name: 'Editar' })
    .click();
  await page.getByLabel('Validade').fill(`${anoQueVem}-08-31`);
  await page.getByLabel('Revisão a cada').fill('6');
  await atualizar(page, 'Documento atualizado com sucesso! Nova versão registrada.');
  await expect
    .poll(async () => (await informacoes(page))['próxima revisão'])
    .toBe(`${dataBr(somarMeses(`${anoQueVem}-08-31`, 6))} (a cada 6 meses)`);
  const versoes = page.getByRole('region', { name: 'Histórico de versões' });
  await expect(versoes).toContainText('2 versões anteriores');
  await expect(versoes.locator('tbody tr').first()).toContainText('v2');
  await expect(versoes.locator('tbody tr').nth(1)).toContainText('Renovação fictícia');
  const historico = page.getByRole('region', { name: 'Histórico de modificações' });
  await expect(historico).toContainText('Nova versão do documento (v2)');
  await expect(historico).toContainText('Documento editado: Validade, Intervalo de revisão');
  vigia.conferir();
});

test('DOC-07: não controlado com arquivo — cadastro, download igual ao enviado, versão nova com outro arquivo', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('Arquivo de teste do roteiro');
  const pdf = pdfDeTeste('doc07');
  const txt = txtDeTeste('doc07');
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/nao-controlados');
  await page.getByRole('link', { name: 'Novo documento' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/novo\?tipo=nao-controlado$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Novo documento Não controlado');
  await expect(page.getByText('Documento não controlado:')).toBeVisible();
  await expect(page.getByLabel('Validade')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Status inicial' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await page.getByLabel('Categoria').selectOption('Outros');
  await page.getByLabel('Setor', { exact: true }).selectOption({ label: 'Geral (GERAL)' });
  await expect(page.getByText('Máx: 50 MB — PDF, Word, Excel, imagens ou texto.')).toBeVisible();
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles(pdf);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  await expect(page.getByLabel('Situação do documento').locator('.badge')).toHaveText([
    'Não controlado',
    'Interno',
    'Arquivo enviado',
  ]);
  const arquivo = page.getByRole('region', { name: 'Arquivo', exact: true });
  await expect(arquivo).toContainText(pdf.name);
  await expect(arquivo).toContainText(`${pdf.buffer.length} B`);
  await expect(page.getByRole('region', { name: 'Ações', exact: true })).toContainText(
    'Documento não controlado: sem fluxo de aprovação, revisão ou ciência.',
  );
  await expect(page.getByRole('region', { name: /Ciência do documento/ })).toHaveCount(0);

  // Baixar: o mesmo conteúdo que foi enviado, com o nome original.
  let baixou = page.waitForEvent('download');
  await arquivo.getByRole('link', { name: 'Baixar', exact: true }).click();
  let d = await baixou;
  expect(d.suggestedFilename()).toBe(pdf.name);
  expect(Buffer.compare(await readFile(await d.path()), pdf.buffer)).toBe(0);

  // Editar trocando o arquivo: versão nova; a anterior continua para baixar.
  await page
    .getByRole('region', { name: 'Ações', exact: true })
    .getByRole('link', { name: 'Editar' })
    .click();
  await expect(page.getByText(`Atual: ${pdf.name}`)).toBeVisible();
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles(txt);
  await atualizar(page, 'Documento atualizado com sucesso! Nova versão registrada.');
  await expect(arquivo).toContainText(txt.name);
  baixou = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Baixar', exact: true }).first().click();
  d = await baixou;
  expect(Buffer.compare(await readFile(await d.path()), txt.buffer)).toBe(0);
  const versoes = page.getByRole('region', { name: 'Histórico de versões' });
  await expect(versoes.locator('tbody tr')).toHaveCount(1);
  await expect(versoes.locator('tbody tr')).toContainText(pdf.name);
  baixou = page.waitForEvent('download');
  await versoes.getByRole('link', { name: 'Baixar o arquivo da versão v1' }).click();
  d = await baixou;
  expect(d.suggestedFilename()).toBe(pdf.name);
  expect(Buffer.compare(await readFile(await d.path()), pdf.buffer)).toBe(0);

  // Na lista dos não controlados, com a extensão na coluna Origem e o download na linha.
  await page.goto(`/app/documentos/nao-controlados?busca=${encodeURIComponent(titulo)}`);
  const linha = page.locator('table.tabela-empilhada tbody tr').filter({ hasText: titulo });
  await expect(linha.locator('td[data-rotulo="Origem"]')).toHaveText('TXT');
  await expect(linha.getByRole('link', { name: `Baixar ${titulo}` })).toBeVisible();
  vigia.conferir();
});

test('erros de validação ficam na tela com o que foi preenchido (X9) e um arquivo proibido é recusado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('Validação');
  await entrar(page, 'docQualidade');
  // Não controlado sem arquivo e sem texto: a mensagem do PHP.
  await page.goto('/app/documentos/novo?tipo=nao-controlado');
  await page.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await page.getByLabel('Categoria').selectOption('Outros');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Envie um arquivo ou escreva o documento no sistema.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue(titulo);
  vigia.permitir(/status of 422/);
  // Pelo editor, sem texto: "Escreva o conteúdo do documento."
  await page.getByText('Escrever no sistema', { exact: true }).click();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Escreva o conteúdo do documento.')).toBeVisible();
  // Arquivo com extensão proibida: a mensagem de validate_upload.
  await page.getByText('Enviar arquivo', { exact: true }).click();
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles({
    name: 'planilha.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('a;b\n1;2\n'),
  });
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Tipo de arquivo não permitido (csv).')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue(titulo);
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query('SELECT COUNT(*) AS n FROM doc_documents WHERE title = ?', [
      titulo,
    ])) as unknown as [{ n: number }[]];
    expect(Number(linhas[0]?.n)).toBe(0);
  } finally {
    await banco.encerrar();
  }
  vigia.conferir();
});

test('DOC-08: aprovar, enviar para revisão e devolver — selos, botões e linha do tempo', async ({ page }) => {
  const vigia = vigiar(page);
  const { setor } = await ids({ setor: 'Qualidade' });
  await entrar(page, 'docQualidade');
  const emRevisao = await criarDocumento(page, {
    titulo: unico('Protocolo em revisão'),
    setorId: String(setor),
    validade: somarMeses(hojeSP(), 12),
    status: 'pending_review',
  });
  await page.goto(`/app/documentos/${emRevisao}`);
  const acoes = page.getByRole('region', { name: 'Ações', exact: true });
  await acoes.getByRole('button', { name: 'Aprovar' }).click();
  await expect(aviso(page, 'Documento aprovado.')).toBeVisible();
  await expect(page.getByLabel('Situação do documento')).toContainText('Aprovado');
  await expect
    .poll(async () => (await informacoes(page))['aprovado por'])
    .toMatch(/^Quézia Qualidade \(e2e\) em /);
  await expect(acoes.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);

  const rascunho = await criarDocumento(page, {
    titulo: unico('Rascunho de teste'),
    setorId: String(setor),
    validade: somarMeses(hojeSP(), 12),
    status: 'draft',
  });
  await page.goto(`/app/documentos/${rascunho}`);
  await expect(page.getByLabel('Situação do documento')).toContainText('Rascunho');
  await acoes.getByRole('button', { name: 'Enviar para revisão' }).click();
  await expect(aviso(page, 'Documento enviado para revisão.')).toBeVisible();
  await expect(page.getByLabel('Situação do documento')).toContainText('Em revisão');
  await expect(acoes.getByRole('button', { name: 'Aprovar' })).toBeVisible();
  await acoes.getByRole('button', { name: 'Devolver para rascunho' }).click();
  const devolvido = aviso(page, 'Documento devolvido para rascunho.');
  await expect(devolvido).toBeVisible();
  await expect(devolvido).toHaveClass(/alert-info/);
  await expect(page.getByLabel('Situação do documento')).toContainText('Rascunho');
  await expect(acoes.getByRole('button', { name: 'Enviar para revisão' })).toBeVisible();
  const historico = page.getByRole('region', { name: 'Histórico de modificações' });
  await expect(historico).toContainText('Status: Rascunho → Em revisão');
  await expect(historico).toContainText('Status: Em revisão → Rascunho');
  await expect(historico).toContainText(
    'Confirmações de leitura redefinidas — status alterado para Em revisão',
  );
  vigia.conferir();
});

test('DOC-09: revisão pendente — selo, "Marcar como revisado" e o filtro Revisão pendente', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('Revisão de teste');
  const { setor } = await ids({ setor: 'Qualidade' });
  await entrar(page, 'docQualidade');
  const id = await criarDocumento(page, {
    titulo,
    setorId: String(setor),
    validade: somarMeses(hojeSP(), -12),
    revisaoMeses: '6',
  });
  await page.goto(`/app/documentos/controlados?filtro=review_pending&busca=${encodeURIComponent(titulo)}`);
  await expect(page.locator('table.tabela-empilhada tbody tr')).toHaveCount(1);
  await page.goto(`/app/documentos/${id}`);
  await expect(page.getByLabel('Situação do documento')).toContainText('Revisão pendente');
  await expect(page.getByLabel('Situação do documento')).toContainText(/Vencido há \d+ dias/);
  await page
    .getByRole('region', { name: 'Ações', exact: true })
    .getByRole('button', { name: 'Marcar como revisado' })
    .click();
  await expect(aviso(page, 'Revisão registrada. Próxima em 6 meses.')).toBeVisible();
  await expect(page.getByLabel('Situação do documento')).not.toContainText('Revisão pendente');
  await expect
    .poll(async () => (await informacoes(page))['próxima revisão'])
    .toBe(`${dataBr(somarMeses(hojeSP(), 6))} (a cada 6 meses)`);
  await page.goto(`/app/documentos/controlados?filtro=review_pending&busca=${encodeURIComponent(titulo)}`);
  await expect(page.getByText('Nenhum documento controlado encontrado.')).toBeVisible();
  vigia.conferir();
});

test('DOC-10: validade com ano de 2 dígitos (0027) é aceita e aparece como vencida (DP-24)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('Ano 0027');
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/novo');
  await page.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await page.getByLabel('Categoria').selectOption('POPs');
  await page.getByLabel('Validade').fill('0027-03-15');
  await page.getByText('Escrever no sistema', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Texto do documento' }).click();
  await page.keyboard.type('Texto inventado.');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  expect((await informacoes(page))['validade']).toBe('15/03/0027 (aviso 30 dias antes)');
  await expect(page.getByLabel('Situação do documento')).toContainText(/Vencido há \d+ dias/);
  vigia.conferir();
});

test('DOC-18: visualizar, imprimir, baixar o PDF do servidor e abrir a versão 1 do histórico', async ({
  browser,
}) => {
  const contexto = await browser.newContext();
  await interceptarImpressao(contexto);
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  try {
    const titulo = unico('Papel e versões');
    const { setor } = await ids({ setor: 'Qualidade' });
    await entrar(page, 'docQualidade');
    const id = await criarDocumento(page, {
      titulo,
      setorId: String(setor),
      validade: `${anoQueVem}-03-10`,
      conteudoHtml: '<p>Primeira versão fictícia.</p>',
    });
    await page.goto(`/app/documentos/${id}/editar`);
    await page.getByLabel('Validade').fill(`${anoQueVem}-09-10`);
    await atualizar(page, 'Documento atualizado com sucesso! Nova versão registrada.');

    // Visualizar (nova aba): a barra do PHP e o papel no iframe, sem imprimir sozinho.
    const [papel] = await Promise.all([
      contexto.waitForEvent('page'),
      page
        .getByRole('region', { name: 'Documento', exact: true })
        .getByRole('link', { name: 'Visualizar' })
        .click(),
    ]);
    const barra = papel.getByRole('toolbar', { name: 'Ações do documento' });
    await expect(barra).toContainText(titulo);
    await expect(barra.locator('.intra-versao')).toHaveText('v2');
    await expect(
      papel
        .frameLocator('iframe.papel-quadro')
        .getByText('Primeira versão fictícia.')
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(papel).toHaveTitle(titulo);
    await papel.waitForTimeout(600);
    expect(await impressoes(papel)).toEqual([]);
    await barra.getByRole('button', { name: 'Imprimir / Salvar em PDF' }).click();
    expect(await impressoes(papel)).toHaveLength(1);
    const baixou = papel.waitForEvent('download');
    await barra.getByRole('button', { name: 'Baixar PDF' }).click();
    const pdf = await baixou;
    expect((await readFile(await pdf.path())).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    await barra.getByRole('link', { name: 'Voltar' }).click();
    await expect(papel).toHaveURL(new RegExp(`/app/documentos/${id}$`));

    // A v1 pelo histórico de versões: selo "versão do histórico" e "Versão atual".
    const [v1] = await Promise.all([
      contexto.waitForEvent('page'),
      papel.getByRole('link', { name: 'Visualizar / imprimir a versão v1' }).click(),
    ]);
    const barraV1 = v1.getByRole('toolbar', { name: 'Ações do documento' });
    await expect(barraV1.locator('.intra-versao')).toHaveText('v1');
    await expect(barraV1.getByText('versão do histórico')).toBeVisible();
    await barraV1.getByRole('link', { name: 'Versão atual' }).click();
    await expect(barraV1.locator('.intra-versao')).toHaveText('v2');
    await expect(barraV1.getByText('versão do histórico')).toHaveCount(0);

    // "Imprimir / PDF" do quadro Documento: imprime sozinho (o &pdf=1 do PHP).
    const [auto] = await Promise.all([
      contexto.waitForEvent('page'),
      page
        .getByRole('region', { name: 'Documento', exact: true })
        .getByRole('link', { name: 'Imprimir / PDF' })
        .click(),
    ]);
    await expect.poll(() => impressoes(auto), { timeout: 10_000 }).toHaveLength(1);

    // Documento de arquivo não tem papel: volta à visualização com o aviso info do PHP.
    const comArquivo = await criarDocumento(
      page,
      { titulo: unico('Só arquivo'), controlado: '0' },
      pdfDeTeste('papel'),
    );
    await page.goto(`/app/documentos/${comArquivo}/papel`);
    await expect(page).toHaveURL(new RegExp(`/app/documentos/${comArquivo}$`));
    await expect(aviso(page, 'Este documento é um arquivo enviado — use o download.')).toBeVisible();
    vigia.permitir(/status of 409/);
    vigia.conferir();
  } finally {
    await contexto.close();
  }
});

test('DOC-19: remover — "Remover este documento?", aviso e o documento sai da lista', async ({ page }) => {
  const vigia = vigiar(page);
  const titulo = unico('Para remover');
  const { setor } = await ids({ setor: 'Qualidade' });
  await entrar(page, 'docQualidade');
  const id = await criarDocumento(page, {
    titulo,
    setorId: String(setor),
    validade: somarMeses(hojeSP(), 12),
  });
  await page.goto(`/app/documentos/${id}`);
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Remover este documento?');
    void d.accept();
  });
  await page
    .getByRole('region', { name: 'Ações', exact: true })
    .getByRole('button', { name: 'Remover' })
    .click();
  await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
  await expect(aviso(page, 'Documento removido com sucesso.')).toBeVisible();
  await page.goto(`/app/documentos/controlados?busca=${encodeURIComponent(titulo)}`);
  await expect(page.getByText('Nenhum documento controlado encontrado.')).toBeVisible();
  // Endereço do documento removido: "Documento não encontrado." e volta à lista.
  await page.goto(`/app/documentos/${id}`);
  await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
  await expect(aviso(page, 'Documento não encontrado.')).toBeVisible();
  vigia.permitir(/status of 404/);
  vigia.conferir();
});
