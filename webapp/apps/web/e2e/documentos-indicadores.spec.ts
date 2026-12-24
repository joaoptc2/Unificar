/**
 * Documentos (parte 2) — o caminho de quem cuida dos indicadores, pela tela,
 * com os gestos de verdade (docs/porte-documentos-parte2.md; roteiro DOC-20 a
 * DOC-27): criar a partir de um modelo, a fórmula com "1.000" recusada no
 * testador e no servidor, lançar com ponto de milhar e divisão por zero,
 * importar CSV (e cancelar o envio), baixar o CSV, os planos de ação, remover
 * variável com valores (XI6) e remover o indicador.
 *
 * Conta própria (e2e_ind_gestor, apoio/contas.ts) e indicadores próprios
 * ("E2E ..." com sufixo único): com dois workers, nada aqui mexe no que os
 * outros arquivos leem.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { dataBr, hojeSP, somarDias } from './apoio/documentos';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso } from './apoio/telasDocumentos';

const M_MILHAR_TESTADOR =
  "Erro: O número '1.000' parece ter separador de milhar; escreva sem separador (ex.: 1000).";
const DICA =
  'Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale.';

async function consultar<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, args)) as unknown as [T[]];
    return linhas;
  } finally {
    await banco.encerrar();
  }
}

/** O id do indicador pela URL da visualização (/documentos/indicadores/:id). */
function idDaUrl(page: Page): number {
  const m = /\/documentos\/indicadores\/(\d+)$/.exec(new URL(page.url()).pathname);
  if (!m) throw new Error(`não estou na visualização: ${page.url()}`);
  return Number(m[1]);
}

/** Cria pela tela, a partir do modelo IPCS, um indicador com nome único; devolve id e nome. */
async function criarIpcs(page: Page): Promise<{ id: number; nome: string }> {
  const nome = unico('IPCS');
  await page.goto('/app/documentos/indicadores/novo?modelo=densidade_ipcs');
  await page.getByLabel('Nome', { exact: true }).fill(nome);
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, 'Indicador criado com sucesso!')).toBeVisible();
  return { id: idDaUrl(page), nome };
}

test('DOC-20/21/22: modelo pela galeria, "1.000" recusado no testador e ao criar, os dados ficam; testador = servidor', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await entrar(page, 'indGestor');
  await page.goto('/app/documentos/indicadores');
  await page.getByRole('link', { name: 'Criar a partir de modelo' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores\/modelos$/);
  await expect(page).toHaveTitle(/^Templates de Indicadores — /);
  await page.getByLabel('Categoria').selectOption({ label: 'Controle de Infecção' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/categoria=Controle\+de\+Infec%C3%A7%C3%A3o|categoria=Controle%20de%20Infec/);
  await expect(page.getByRole('heading', { name: 'Gestão' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Usar este template: Densidade de Incidência de IPCS-CVC' }).click();

  // O formulário já preenchido pelo modelo (DI21), com o aviso do topo.
  await expect(page).toHaveURL(/\/indicadores\/novo\?modelo=densidade_ipcs$/);
  await expect(
    aviso(page, 'Template carregado: Densidade de Incidência de IPCS-CVC. Revise os campos e salve.'),
  ).toBeVisible();
  await expect(page.getByLabel('Código da variável 1')).toHaveValue('casos_ipcs');
  await expect(page.getByLabel('Código da variável 2')).toHaveValue('cvc_dia');
  const expressao = page.getByLabel('Expressão');
  await expect(expressao).toHaveValue('(casos_ipcs / cvc_dia) * 1000');
  await expect(page.getByLabel('Direção')).toHaveValue('lower_better');

  // DOC-20: "1.000" — o testador avisa; criar é recusado e nada se perde.
  const nome = unico('IPCS modelo');
  await page.getByLabel('Nome', { exact: true }).fill(nome);
  await expressao.fill('(casos_ipcs / cvc_dia) * 1.000');
  await page.getByLabel('casos_ipcs', { exact: true }).fill('3');
  await page.getByLabel('cvc_dia', { exact: true }).fill('850');
  const resultado = page.locator('fieldset').filter({ hasText: 'Testar fórmula' }).getByRole('status');
  await expect(resultado).toHaveText(M_MILHAR_TESTADOR);
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(
    aviso(
      page,
      "Fórmula inválida: O número '1.000' parece ter separador de milhar; escreva sem separador (ex.: 1000).",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/indicadores\/novo/);
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue(nome);
  await expect(expressao).toHaveValue('(casos_ipcs / cvc_dia) * 1.000');
  expect(await consultar('SELECT id FROM doc_indicators WHERE name = ?', [nome])).toEqual([]);

  // DOC-21: as fórmulas sem sentido, a mesma mensagem no testador e ao criar.
  const casos: [string, string][] = [
    ['sqrt casos_ipcs', 'Use parênteses depois de sqrt: sqrt(...).'],
    ['casos_ipcs cvc_dia +', 'Falta um operador entre dois valores.'],
    ['casos_ipcs × 100', "Caractere inválido na fórmula: '×'"],
  ];
  for (const [f, msg] of casos) {
    await expressao.fill(f);
    await expect(resultado).toHaveText(`Erro: ${msg}`);
    await page.getByRole('button', { name: 'Criar' }).click();
    await expect(aviso(page, `Fórmula inválida: ${msg}`)).toBeVisible();
  }

  // DOC-22: o testador faz a conta do servidor.
  await expressao.fill('casos_ipcs ^ 2');
  await page.getByLabel('casos_ipcs', { exact: true }).fill('5');
  await page.getByLabel('cvc_dia', { exact: true }).fill('1');
  await expect(resultado).toHaveText('Resultado: 25.0000');
  await expressao.fill('casos_ipcs / -cvc_dia * 100');
  await page.getByLabel('casos_ipcs', { exact: true }).fill('5');
  await page.getByLabel('cvc_dia', { exact: true }).fill('20');
  await expect(resultado).toHaveText('Resultado: -25.0000');

  // De volta à fórmula do modelo: aceita.
  await expressao.fill('(casos_ipcs / cvc_dia) * 1000');
  await page.getByLabel('casos_ipcs', { exact: true }).fill('3');
  await page.getByLabel('cvc_dia', { exact: true }).fill('850');
  await expect(resultado).toHaveText('Resultado: 3.5294');
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, 'Indicador criado com sucesso!')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: nome })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(`^${nome} — `));
  vigia.conferir();
});

test('DOC-23/24/25: lançar — prévia e selo, ponto de milhar recusado sem perder o digitado, a mesma data substitui, divisão por zero', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  vigia.permitir(/net::ERR_FAILED/);
  await entrar(page, 'indGestor');
  const { id, nome } = await criarIpcs(page);
  const inicioDoMes = `${hojeSP().slice(0, 7)}-01`;

  // Pela lista: o ícone "Lançar dados" da linha.
  await page.goto(`/app/documentos/indicadores?busca=${encodeURIComponent(nome)}`);
  await page.getByRole('link', { name: `Lançar dados: ${nome}` }).click();
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}/lancamento$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Lançar Dados' })).toBeVisible();
  const data = page.getByLabel('Data de referência');
  const casos = page.getByLabel(/^Casos de IPCS-CVC/);
  const cvc = page.getByLabel(/^CVC-dia/);
  const previa = page.locator('.card').filter({ hasText: 'Resultado calculado' }).getByRole('status');

  // DOC-23: a prévia e o selo da meta (meta 3, quanto menor melhor).
  await data.fill(inicioDoMes);
  await casos.fill('2');
  await cvc.fill('850');
  await expect(previa).toContainText('2.35');
  await expect(previa).toContainText('✓ Meta atingida');
  await page.getByLabel('Observações').fill('Lançamento do e2e.');
  // A rede cai no envio: o aviso diz o que houve e nada do que foi digitado se perde.
  await page.route(`**/app/api/documentos/indicadores/${id}/lancamentos`, (rota) => rota.abort(), {
    times: 1,
  });
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, 'Sem conexão com o servidor. Verifique a rede e tente novamente.')).toBeVisible();
  await expect(cvc).toHaveValue('850');
  await expect(page.getByLabel('Observações')).toHaveValue('Lançamento do e2e.');
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}$`));
  const historico = page.getByRole('table', { name: /Histórico/ });
  await expect(historico.locator('tbody tr')).toHaveCount(1);
  await expect(historico.locator('tbody tr').first()).toContainText(dataBr(inicioDoMes));

  // DOC-24: "12.500" — a prévia explica e o servidor recusa; o digitado continua.
  await page.getByRole('link', { name: 'Lançar Dados' }).click();
  await data.fill(inicioDoMes);
  await casos.fill('3');
  await cvc.fill('12.500');
  await expect(previa).toContainText('—');
  await expect(previa).toContainText(
    'Sem ponto de milhar: 1250 (ou 1,25 se for decimal; 1.250,5 também vale).',
  );
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, `Valor com ponto de milhar para: CVC-dia (12.500). ${DICA}`)).toBeVisible();
  await expect(cvc).toHaveValue('12.500');
  await expect(casos).toHaveValue('3');

  // "1.250,5" vale 1250,5; depois "12500" na mesma data substitui (um lançamento só).
  await cvc.fill('1.250,5');
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
  await page.getByRole('link', { name: 'Lançar Dados' }).click();
  await data.fill(inicioDoMes);
  await casos.fill('3');
  await cvc.fill('12500');
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
  await expect(historico.locator('tbody tr')).toHaveCount(1);
  const valores = await consultar<{ v: string }>(
    `SELECT dv.value AS v FROM doc_indicator_data_values dv JOIN doc_indicator_data d ON d.id = dv.data_id
     JOIN doc_indicator_variables vr ON vr.id = dv.variable_id
     WHERE d.indicator_id = ? AND d.deleted_at IS NULL AND vr.code = 'cvc_dia'`,
    [id],
  );
  expect(valores.map((x) => Number(x.v))).toEqual([12500]);

  // Editar o lançamento: reabre com os valores (12500 sem zeros, vírgula).
  await historico.getByRole('link', { name: `Editar o lançamento de ${dataBr(inicioDoMes)}` }).click();
  await expect(cvc).toHaveValue('12500');
  await expect(casos).toHaveValue('3');

  // DOC-25: divisão por zero — a prévia e o servidor dizem o motivo.
  await cvc.fill('0');
  await expect(previa).toContainText('Erro na fórmula: Divisão por zero.');
  await page.getByRole('button', { name: 'Salvar lançamento' }).click();
  await expect(aviso(page, 'Erro na fórmula: Divisão por zero.')).toBeVisible();
  await expect(cvc).toHaveValue('0');

  // Voltar do navegador e reabrir: o lançamento gravado continua o mesmo.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}$`));
  await expect(historico.locator('tbody tr')).toHaveCount(1);

  // Remover o lançamento (confirmação), e ele some do histórico.
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Remover este lançamento?');
    void d.accept();
  });
  await historico.getByRole('button', { name: `Remover o lançamento de ${dataBr(inicioDoMes)}` }).click();
  await expect(aviso(page, 'Lançamento removido.')).toBeVisible();
  await expect(page.getByText('Nenhum dado lançado.')).toBeVisible();
  vigia.conferir();
});

test('DOC-26: importar CSV pela tela — formato, linha com ponto de milhar recusada, cancelar o envio; baixar o CSV', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'indGestor');
  const { id } = await criarIpcs(page);

  // "Importar CSV" na própria visualização (XI13; no PHP só pela URL).
  await page.getByRole('link', { name: 'Importar CSV' }).click();
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}/importar$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();
  await expect(
    page.getByText(
      'Números sem ponto de milhar: 1250 ou 1250,5 (1.250,5 também vale; 1.250 é recusado, porque pode ser 1250 ou 1,25).',
    ),
  ).toBeVisible();
  await expect(page.locator('pre.doc-exemplo-csv')).toContainText('data;casos_ipcs;cvc_dia;observacoes');

  const csv = 'data;casos_ipcs;cvc_dia;observacoes\n01/10/2026;1;900;teste\n01/11/2026;2;12.500;teste\n';
  await page.getByLabel('Arquivo CSV').setInputFiles({
    name: 'ipcs.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await page.getByRole('button', { name: 'Importar' }).click();
  const resultado = page.locator('.alert-warning').filter({ hasText: 'lançamentos importados' });
  await expect(resultado).toContainText('1 lançamentos importados de 2 linhas.');
  await expect(resultado).toContainText('1 erros:');
  await expect(resultado).toContainText(
    `Linha 3: valor com ponto de milhar para 'cvc_dia' (12.500). ${DICA}`,
  );
  // O foco vai para o resultado (o leitor de tela lê o que aconteceu).
  await expect(page.locator('.doc-foco-resultado')).toBeFocused();

  // O lançamento de outubro está no histórico.
  await page.getByRole('link', { name: 'Voltar' }).click();
  await expect(page.getByRole('table', { name: /Histórico/ }).locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('table', { name: /Histórico/ })).toContainText('01/10/2026');

  // Baixar o CSV (navegação comum; o service worker não guarda /api).
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'CSV', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const conteudo = (await download.createReadStream()) as NodeJS.ReadableStream;
  const pedacos: Buffer[] = [];
  for await (const p of conteudo) pedacos.push(Buffer.from(p as Buffer));
  const texto = Buffer.concat(pedacos).toString('utf8');
  expect(texto).toContain('01/10/2026');
  expect(
    await page.evaluate(async () => {
      const nomes = await caches.keys();
      const urls: string[] = [];
      for (const n of nomes) for (const r of await (await caches.open(n)).keys()) urls.push(r.url);
      return urls.filter((u) => u.includes('/api/'));
    }),
  ).toEqual([]);

  // Cancelar o envio: um arquivo grande a 50 KB/s; "Cancelar envio" para o pedido.
  await page.goto(`/app/documentos/indicadores/${id}/importar`);
  const linhas = ['data;casos_ipcs;cvc_dia;observacoes'];
  for (let i = 0; i < 4000; i++) linhas.push(`01/01/2020;1;900;linha de enchimento do e2e ${i}`);
  await page.getByLabel('Arquivo CSV').setInputFiles({
    name: 'grande.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(linhas.join('\n'), 'utf8'),
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: 50 * 1024,
  });
  await page.getByRole('button', { name: 'Importar' }).click();
  await expect(page.locator('progress')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(page.getByText(/^Envio cancelado\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importar' })).toBeEnabled();
  await page.waitForTimeout(1_000);
  // Nenhuma linha de enchimento chegou (o envio parou antes do fim do arquivo).
  const enchimento = await consultar<{ n: number }>(
    "SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ? AND reference_date = '2020-01-01'",
    [id],
  );
  expect(Number(enchimento[0]!.n)).toBe(0);
  vigia.conferir();
});

test('DOC-27: planos de ação — Nova Ação ligada ao indicador, erro mantém o digitado, Iniciar e Concluir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await entrar(page, 'indGestor');
  const { id, nome } = await criarIpcs(page);
  await page.goto(`/app/documentos/indicadores?busca=${encodeURIComponent(nome)}`);
  await page.getByRole('link', { name: `Planos de ação: ${nome}` }).click();
  await expect(page).toHaveURL(new RegExp(`/planos-de-acao\\?indicador=${id}$`));
  await expect(page.getByText('Nenhuma ação registrada.')).toBeVisible();

  const nova = page.getByRole('button', { name: 'Nova Ação' });
  await nova.click();
  const janela = page.getByRole('dialog', { name: 'Nova Ação' });
  await expect(janela).toBeVisible();
  await expect(janela.getByLabel('Indicador vinculado')).toHaveValue(nome);
  await expect(janela.getByLabel('Indicador vinculado')).toBeDisabled();
  // Esc fecha e o foco volta ao botão.
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  await expect(nova).toBeFocused();

  // Título só com espaços: o servidor recusa e a janela continua com o digitado.
  await nova.click();
  await janela.getByLabel('Título da ação').fill('   ');
  await janela.getByLabel('Responsável').fill('Qualidade (fictício)');
  await janela.getByRole('button', { name: 'Registrar' }).click();
  await expect(janela.getByText('Título da ação é obrigatório.')).toBeVisible();
  await expect(janela.getByLabel('Responsável')).toHaveValue('Qualidade (fictício)');

  const titulo = unico('Reforçar a higiene das mãos');
  await janela.getByLabel('Título da ação').fill(titulo);
  await janela.getByLabel('Tipo').selectOption({ label: 'Corretiva' });
  await janela.getByLabel('Prazo').fill(somarDias(hojeSP(), 15));
  await janela.getByRole('button', { name: 'Registrar' }).click();
  await expect(aviso(page, 'Ação registrada com sucesso.')).toBeVisible();
  await expect(janela).toBeHidden();
  const linha = page.locator('table.tabela-empilhada tbody tr').filter({ hasText: titulo });
  await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Pendente');
  await expect(linha.locator('td[data-rotulo="Tipo"]')).toHaveText('Corretiva');
  await expect(linha.locator('td[data-rotulo="Prazo"]')).toHaveText(dataBr(somarDias(hojeSP(), 15)));

  await linha.getByRole('button', { name: `Iniciar: ${titulo}` }).click();
  await expect(aviso(page, 'Status atualizado.')).toBeVisible();
  await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Em andamento');
  await linha.getByRole('button', { name: `Concluir: ${titulo}` }).click();
  await expect(aviso(page, 'Status atualizado.')).toBeVisible();
  await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Concluída');
  await expect(page.locator('.stat-card').filter({ hasText: 'Concluídas' })).toContainText('1');
  vigia.conferir();
});

test('XI6: remover variável com valores pede confirmação — "Cancelar" não muda nada; "OK" atualiza', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 409/);
  await entrar(page, 'indGestor');
  const { id } = await criarIpcs(page);
  // Um lançamento pela API (a mesma rota da tela).
  const r = await chamarApi(page, 'POST', `/documentos/indicadores/${id}/lancamentos`, {
    data: `${hojeSP().slice(0, 7)}-01`,
    valor: '',
    observacoes: '',
    valoresVariaveis: { casos_ipcs: '2', cvc_dia: '800' },
  });
  expect(r.status).toBe(200);

  await page.goto(`/app/documentos/indicadores/${id}/editar`);
  await expect(page.getByRole('heading', { level: 1, name: 'Editar Indicador' })).toBeVisible();
  await page.getByRole('button', { name: 'Remover a variável 2 (cvc_dia)' }).click();
  await page.getByLabel('Expressão').fill('casos_ipcs * 10');
  const mensagens: string[] = [];
  page.once('dialog', (d) => {
    mensagens.push(d.message());
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect.poll(() => mensagens.length).toBe(1);
  expect(mensagens[0]).toBe(
    'Remover a variável cvc_dia apaga os valores dela em 1 lançamentos.\n\nContinuar e atualizar o indicador?',
  );
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}/editar$`));
  expect(
    await consultar(
      'SELECT code FROM doc_indicator_variables WHERE indicator_id = ? ORDER BY display_order',
      [id],
    ),
  ).toEqual([{ code: 'casos_ipcs' }, { code: 'cvc_dia' }]);

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(aviso(page, 'Indicador atualizado com sucesso!')).toBeVisible();
  expect(
    await consultar(
      'SELECT code FROM doc_indicator_variables WHERE indicator_id = ? ORDER BY display_order',
      [id],
    ),
  ).toEqual([{ code: 'casos_ipcs' }]);
  vigia.conferir();
});

test('remover o indicador pela visualização: confirmação, aviso na lista e 404 depois', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 404/);
  await entrar(page, 'indGestor');
  const { id, nome } = await criarIpcs(page);
  let pergunta = '';
  page.once('dialog', (d) => {
    pergunta = d.message();
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Remover Indicador' }).click();
  await expect.poll(() => pergunta).toBe('Remover este indicador e TODOS os seus dados?');
  await expect(page).toHaveURL(new RegExp(`/indicadores/${id}$`));
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remover Indicador' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
  await expect(aviso(page, 'Indicador removido.')).toBeVisible();
  await page.goto(`/app/documentos/indicadores?busca=${encodeURIComponent(nome)}`);
  await expect(page.getByText('Nenhum indicador encontrado')).toBeVisible();
  // O endereço antigo: o aviso do PHP, na lista.
  await page.goto(`/app/documentos/indicadores/${id}`);
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
  await expect(aviso(page, 'Indicador não encontrado.')).toBeVisible();
  vigia.conferir();
});
