/**
 * Busca Fonada da CCIH — os fluxos de quem faz a vigilância
 * (docs/porte-enfermagem.md §7.4; roteiro ENF-xx reescrito para o app), com o
 * mesmo GESTO da pessoa: digitar, escolher, clicar duas vezes, voltar,
 * recarregar, enviar arquivo, baixar. A conta é a da CCIH (todas as chaves)
 * salvo onde o caso pede outro perfil.
 *
 * Divergências provadas aqui: XE2 (janela de vigilância), XE3 (a busca nunca
 * na URL; a lista é um POST), XE4 (excluir pede EXCLUIR), XE5 (título sem o
 * nome), XE13 (o número do cartão é o da lista), XE19 (erro mantém o
 * digitado) e o envio único com duplo clique e rede cortada (§3.1).
 */
import { expect, test, type Page } from '@playwright/test';
import {
  MEDICO_E2E,
  PACIENTES,
  PREFIXO_ENF,
  PROCEDIMENTOS,
  abrirFicha,
  aviso,
  dia,
  diaBr,
  idDaCirurgia,
  mesDoLote,
  secao,
  selos,
} from './apoio/enfermagem';
import { dataBr, hojeSP, somarDias } from './apoio/documentos';
import { chamarApi, entrar, impressoes, interceptarImpressao, vigiar } from './apoio/telas';

const NOMES_MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

async function totalDaLista(page: Page): Promise<number> {
  const titulo = page.getByRole('heading', { level: 1, name: /Pacientes \(\d+\)/ });
  await expect(titulo).toBeVisible();
  // Enquanto a consulta nova não chega, a tela mantém a anterior (com o título
  // antigo) marcada como "atualizando": só lê o total com a consulta pronta.
  await expect(page.locator('.enf-atualizando, [aria-busy="true"]')).toHaveCount(0);
  return Number(/\((\d+)\)/.exec((await titulo.textContent()) ?? '')![1]);
}

test('ENF-01 painel: cartões que batem com a lista (XE13), janela (XE2), fila, alertas, retornos e título sem nome (XE5)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('link', { name: 'Enfermagem' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  await expect(page).toHaveTitle(/^Painel/);
  const menu = page.getByRole('complementary', { name: 'Menu: Enfermagem' });
  await expect(menu.getByRole('link', { name: 'Painel' })).toHaveClass(/active/);
  await expect(page.locator('[data-teste="nota-janela"]')).toContainText(`a partir de ${diaBr(-180)}`);

  const fila = secao(page, 'Ligações do dia (30 dias)');
  await expect(fila.getByRole('link', { name: PACIENTES.ligar })).toBeVisible();
  await expect(fila.getByRole('link', { name: PACIENTES.andamento })).toBeVisible();
  await expect(fila.getByRole('link', { name: PACIENTES.aguardando })).toHaveCount(0);
  // O botão de ligar abre o discador (tel:), sem completar a ligação aqui.
  const itemAna = fila.getByRole('listitem').filter({ hasText: PACIENTES.ligar });
  await expect(itemAna.getByRole('link', { name: 'Ligar', exact: true })).toHaveAttribute(
    'href',
    'tel:00999990001',
  );
  await expect(itemAna).toContainText(`Operada em ${diaBr(-35)} · ${PROCEDIMENTOS.semProtese}`);
  const vermelhos = secao(page, 'Avisar CCIH');
  await expect(vermelhos.getByRole('link', { name: PACIENTES.vermelho })).toBeVisible();
  const retornos = secao(page, 'Retornos 60/90 vencidos');
  const eva = retornos.getByRole('listitem').filter({ hasText: PACIENTES.protese });
  await expect(eva.locator('.badge')).toHaveText(['60d', '90d']);
  const lauro = retornos.getByRole('listitem').filter({ hasText: PACIENTES.retorno });
  await expect(lauro.locator('.badge')).toHaveText(['60d']);
  // Fora da janela de vigilância (400 dias): não está no painel.
  await expect(page.getByText(PACIENTES.antigo)).toHaveCount(0);

  // Cada cartão leva à lista com o mesmo filtro e a mesma janela: o mesmo número.
  for (const [titulo, filtro] of [
    ['Ligar (30 dias)', 'status=ligar'],
    ['Em andamento', 'status=em_andamento'],
    ['Avisar CCIH', 'alerta=vermelho'],
    ['Retornos vencidos', 'retorno=vencido'],
  ] as const) {
    // Os outros arquivos do e2e gravam ligações em paralelo (--workers=2): se uma
    // gravação cair entre o cartão e a lista, a leitura recomeça do painel.
    await expect(async () => {
      if (!page.url().endsWith('/app/enfermagem')) await page.goto('/app/enfermagem');
      const cartao = page.getByRole('link', {
        name: new RegExp(`^${titulo.replace(/[()]/g, '\\$&')}: \\d+$`),
      });
      const rotulo = (await cartao.getAttribute('aria-label')) ?? '';
      const numero = Number(rotulo.split(': ')[1]);
      await cartao.click();
      await expect(page).toHaveURL(new RegExp(`/app/enfermagem/pacientes\\?${filtro}$`));
      expect(await totalDaLista(page), titulo).toBe(numero);
    }).toPass({ timeout: 20_000 });
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  }

  // A ficha pelo nome: o título da aba não leva o nome do paciente (XE5).
  await fila.getByRole('link', { name: PACIENTES.ligar }).click();
  await expect(page.getByRole('heading', { level: 1, name: PACIENTES.ligar })).toBeVisible();
  await expect(page).toHaveTitle(/^Ficha da cirurgia/);
  expect(await page.title()).not.toContain('Ana');
  await expect(menu.getByRole('link', { name: 'Pacientes' })).toHaveClass(/active/);
  vigia.conferir();
});

test('ENF-02 lista: a busca nunca vai para a URL (XE3), voltar mantém e recarregar limpa; janela e "Todas as datas" (XE2); filtros e paginação', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/pacientes');
  await expect(page.locator('[data-teste="nota-janela"]')).toContainText(`a partir de ${diaBr(-180)}`);

  // O termo vai no corpo de um POST; a URL e o histórico não o veem.
  await page.getByLabel('Buscar').fill('ENF5E2E Fábio');
  const pedido = page.waitForRequest(
    (r) =>
      r.url().endsWith('/app/api/enfermagem/cirurgias/consulta') && (r.postData() ?? '').includes('Fábio'),
  );
  await page.getByRole('button', { name: 'Filtrar' }).click();
  expect((await pedido).method()).toBe('POST');
  await expect(page.getByText('Nenhuma cirurgia encontrada com esses filtros.')).toBeVisible();
  expect(page.url()).not.toMatch(/F%C3%A1bio|Fábio|ENF5E2E|busca|q=/);

  // Fora da janela: "Todas as datas" acha a cirurgia antiga.
  await page.getByRole('button', { name: 'Todas as datas' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes\?todas=1$/);
  await expect(page.getByRole('link', { name: PACIENTES.antigo })).toBeVisible();

  // Abrir a ficha e voltar: a busca continua (memória da tela, PE4).
  await page.getByRole('link', { name: PACIENTES.antigo }).click();
  await expect(page.getByRole('heading', { level: 1, name: PACIENTES.antigo })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Buscar')).toHaveValue('ENF5E2E Fábio');
  await expect(page.getByRole('link', { name: PACIENTES.antigo })).toBeVisible();
  // Recarregar: a busca some (nada no armazenamento do navegador).
  await page.reload();
  await expect(page.getByLabel('Buscar')).toHaveValue('');
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })),
  ).not.toContain('Fábio');

  // Sem caixa e sem acento (a collation do banco, EF84).
  await page.getByLabel('Buscar').fill('enf5e2e fabio');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('link', { name: PACIENTES.antigo })).toBeVisible();

  // Status calculado + busca.
  await page.getByRole('link', { name: 'Limpar' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes$/);
  await expect(page.getByLabel('Buscar')).toHaveValue('');
  await page.getByLabel('Buscar').fill(PREFIXO_ENF.trim());
  await page.getByLabel('Status').selectOption({ label: 'Aguardando 30 dias' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/status=aguardando/);
  await expect(page.getByRole('link', { name: PACIENTES.aguardando })).toBeVisible();
  await expect(page.getByRole('link', { name: PACIENTES.futuro })).toBeVisible();
  await expect(page.getByRole('link', { name: PACIENTES.ligar })).toHaveCount(0);

  // Mês da cirurgia: o lote de 26 em duas páginas de 25.
  const { mes, ano } = mesDoLote();
  await page.getByRole('link', { name: 'Limpar' }).click();
  // Espera a lista limpa, como no bloco de cima: escolher o mês antes de a
  // navegação do "Limpar" terminar perdia a escolha quando a tela se refazia.
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes$/);
  await expect(page.getByLabel('Buscar')).toHaveValue('');
  await page
    .getByRole('group', { name: 'Mês da cirurgia' })
    .getByLabel('Mês')
    .selectOption({
      label: NOMES_MESES[mes - 1]!,
    });
  await page.getByLabel('Ano').fill(String(ano));
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(new RegExp(`mes=${mes}&ano=${ano}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Pacientes (26)' })).toBeVisible();
  expect(await totalDaLista(page)).toBe(26);
  const paginas = page.getByRole('navigation', { name: 'Páginas da lista' });
  await expect(paginas).toContainText('1 / 2');
  await expect(paginas.locator('.page-item').first()).toHaveClass(/disabled/);
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await paginas.getByRole('link', { name: 'Próxima' }).click();
  await expect(page).toHaveURL(/p=2$/);
  await expect(paginas).toContainText('2 / 2');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  // A mais antiga por último (data da cirurgia decrescente).
  await expect(page.locator('tbody tr').first()).toContainText(`${PREFIXO_ENF}Lote 01`);
  vigia.conferir();
});

test('ENF-02 passo 5 (achado da etapa Integrar): o cartão do painel abre a lista SEM a busca guardada (XE13, PE4)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  // A busca do passo 4 do roteiro fica na memória da tela...
  await page.goto('/app/enfermagem/pacientes');
  await page.getByLabel('Buscar').fill(PACIENTES.ligar);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  expect(await totalDaLista(page)).toBe(1);
  // ...e o cartão do painel (passo 5) abre a lista do cartão, sem ela: o mesmo
  // número do cartão, como o link do PHP (page=pacientes&alerta=vermelho, sem q).
  await expect(async () => {
    await page.goto('/app/enfermagem');
    const cartao = page.getByRole('link', { name: /^Avisar CCIH: \d+$/ });
    const numero = Number(((await cartao.getAttribute('aria-label')) ?? '').split(': ')[1]);
    await cartao.click();
    await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes\?alerta=vermelho$/);
    await expect(page.getByLabel('Buscar')).toHaveValue('');
    expect(await totalDaLista(page)).toBe(numero);
  }).toPass({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: PACIENTES.vermelho })).toBeVisible();
  // Abrir a ficha e voltar continua mantendo o que se filtrou depois (PE4).
  await page.getByLabel('Buscar').fill(PACIENTES.vermelho);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByRole('link', { name: PACIENTES.vermelho }).click();
  await expect(page.getByRole('heading', { level: 1, name: PACIENTES.vermelho })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Buscar')).toHaveValue(PACIENTES.vermelho);
  vigia.conferir();
});

test('ENF-04 e ENF-06 cadastro e edição: prótese sugerida pelo procedimento, erro mantém o digitado (XE19), aviso e ficha', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A recusa da validação chega como 422 (o navegador a anota no console).
  vigia.permitir(/status of 422/);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem');
  await page.getByRole('link', { name: 'Nova cirurgia' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/cirurgias\/nova$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Nova cirurgia' })).toBeVisible();
  await expect(page).toHaveTitle(/^Nova cirurgia/);

  await page.getByLabel('Data da cirurgia *').fill(dia(-3));
  // Só espaços: passa no "required" do navegador e o servidor recusa (o trim do PHP).
  await page.getByLabel('Paciente *').fill('   ');
  await page.getByLabel('Médico *').fill(MEDICO_E2E);
  await page.getByLabel('Celular (com DDD)').fill('(00) 99999-1234');
  await page.getByLabel('E-mail').fill('paciente.ficticio@example.com');
  const protese = page.getByRole('switch', { name: /prótese\/implante/ });
  await expect(protese).not.toBeChecked();
  await page.getByLabel('Procedimento *').selectOption(PROCEDIMENTOS.comProtese);
  await expect(protese).toBeChecked();
  // Escolher um sem prótese não desmarca (EF62).
  await page.getByLabel('Procedimento *').selectOption(PROCEDIMENTOS.semProtese);
  await expect(protese).toBeChecked();
  await page.getByLabel('Procedimento *').selectOption(PROCEDIMENTOS.comProtese);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Informe o nome do paciente.')).toBeVisible();
  // XE19: o que foi digitado continua.
  await expect(page.getByLabel('Médico *')).toHaveValue(MEDICO_E2E);
  await expect(page.getByLabel('Celular (com DDD)')).toHaveValue('(00) 99999-1234');
  await expect(page.getByLabel('Procedimento *')).toHaveValue(PROCEDIMENTOS.comProtese);
  await expect(protese).toBeChecked();

  const nome = `${PREFIXO_ENF}Nova Cadastro`;
  await page.getByLabel('Paciente *').fill(nome);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/cirurgias\/\d+$/);
  await expect(aviso(page, 'Cirurgia cadastrada. Registre as ligações quando chegar o prazo.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: nome })).toBeVisible();
  await expect(page.getByText('Prótese · 90 dias')).toBeVisible();
  const identificacao = page.locator('dl');
  await expect(identificacao.getByRole('link', { name: '00999991234' })).toHaveAttribute(
    'href',
    'tel:00999991234',
  );
  await expect(identificacao).toContainText(`Ligar a partir de${dataBr(somarDias(dia(-3), 30))}`);
  await expect(identificacao).toContainText(`Vigiar até${dataBr(somarDias(dia(-3), 90))}`);
  await expect(secao(page, 'Retorno de 60 dias')).toBeVisible();

  // Edição: o formulário vem com o gravado.
  await page.getByRole('link', { name: 'Editar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Editar cirurgia' })).toBeVisible();
  await expect(page.getByLabel('Paciente *')).toHaveValue(nome);
  await expect(page.getByLabel('Celular (com DDD)')).toHaveValue('00999991234');
  await page.getByRole('switch', { name: /prótese\/implante/ }).uncheck();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Cirurgia atualizada.')).toBeVisible();
  await expect(page.getByText('Prótese · 90 dias')).toHaveCount(0);
  await expect(secao(page, 'Retorno de 60 dias')).toHaveCount(0);
  vigia.conferir();
});

test('ENF-03 e ENF-07 ficha: tentativa com duplo clique grava uma só; rede cortada não duplica e mantém o digitado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A falha de rede forçada aparece no console do navegador como recurso que não carregou.
  vigia.permitir(/Failed to load resource|ERR_FAILED/);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, PACIENTES.rede);
  const id = await idDaCirurgia(PACIENTES.rede);
  const tentativas = secao(page, 'Tentativas');
  await expect(tentativas.getByText('Nenhuma ligação registrada ainda.')).toBeVisible();
  // Só os resultados sem sucesso (quem falou usa o questionário, EF41).
  const opcoes = await tentativas.getByLabel('Resultado').locator('option').allInnerTexts();
  expect(opcoes).toEqual([
    'NÃO ATENDEU',
    'CAIXA POSTAL',
    'NÚMERO INCORRETO',
    'PACIENTE DESLIGOU',
    'PACIENTE RECUSOU',
    'PACIENTE DUPLICADO',
    'PACIENTE FALECEU',
  ]);

  await tentativas.getByLabel('Resultado').selectOption({ label: 'CAIXA POSTAL' });
  await tentativas.getByLabel('Observação (opcional)').fill('Observação fictícia');
  await tentativas.getByRole('button', { name: 'Registrar tentativa' }).dblclick();
  await expect(aviso(page, 'Tentativa registrada.')).toBeVisible();
  await expect(tentativas.locator('[data-teste="tentativas"] li')).toHaveCount(1);
  await expect(tentativas.locator('[data-teste="tentativas"]')).toContainText('CAIXA POSTAL');
  await expect(tentativas.locator('[data-teste="tentativas"]')).toContainText('Observação fictícia');
  // O status passou a "Em andamento" (1 tentativa depois do 30º dia).
  await expect(selos(page).first()).toHaveText('Em andamento');
  const ficha = await chamarApi(page, 'GET', `/enfermagem/cirurgias/${id}`);
  expect((ficha.json as { tentativas: unknown[] }).tentativas).toHaveLength(1);
  // O formulário recomeçou do zero.
  await expect(tentativas.getByLabel('Observação (opcional)')).toHaveValue('');

  // Rede cortada: o erro aparece, nada é repetido sozinho e o digitado fica.
  await page.route('**/app/api/enfermagem/cirurgias/*/tentativas', (r) => r.abort('failed'));
  await tentativas.getByLabel('Observação (opcional)').fill('Ligação que caiu');
  await tentativas.getByRole('button', { name: 'Registrar tentativa' }).click();
  await expect(aviso(page, 'Sem conexão com o servidor. Verifique a rede e tente novamente.')).toBeVisible();
  await expect(tentativas.getByLabel('Observação (opcional)')).toHaveValue('Ligação que caiu');
  await page.unroute('**/app/api/enfermagem/cirurgias/*/tentativas');
  await tentativas.getByRole('button', { name: 'Registrar tentativa' }).click();
  await expect(tentativas.locator('[data-teste="tentativas"] li')).toHaveCount(2);
  const depois = await chamarApi(page, 'GET', `/enfermagem/cirurgias/${id}`);
  expect((depois.json as { tentativas: unknown[] }).tentativas).toHaveLength(2);
  vigia.conferir();
});

test('ENF-10 e ENF-23 ficha: questionário com o alerta calculado; retorno de 60 dias; avaliação da CCIH', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, PACIENTES.questionario);
  const q = secao(page, 'Questionário de 30 dias');
  // Com EF9 ligado (o padrão), as sete respostas são obrigatórias no navegador também.
  for (const rotulo of ['1. Febre ≥ 37,8 °C', '4. Secreção (líquido)', '7. Voltou ao médico'])
    await expect(q.getByLabel(rotulo)).toHaveAttribute('required', '');
  await expect(q.getByLabel('Data do contato')).toHaveValue(hojeSP());
  await q.getByLabel('Como falou').selectOption({ label: 'WhatsApp / e-mail' });
  await q.getByLabel('1. Febre ≥ 37,8 °C').selectOption({ label: 'Não' });
  await q.getByLabel('2. Vermelhidão/calor/inchaço').selectOption({ label: 'Não' });
  await q.getByLabel('3. Dor piorando').selectOption({ label: 'Não' });
  await q
    .getByLabel('4. Secreção (líquido)')
    .selectOption({ label: 'SIM — COM PUS (grossa, esverdeada, cheiro ruim)' });
  await q.getByLabel('5. Ferida abriu').selectOption({ label: 'Não' });
  await q.getByLabel('6. Usou antibiótico').selectOption({ label: 'Não' });
  await q.getByLabel('7. Voltou ao médico').selectOption({ label: 'NÃO' });
  await q.getByLabel('Observações (nas palavras do paciente)').fill('Relato fictício.');
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(aviso(page, 'Questionário de 30 dias registrado. Confira o alerta.')).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Contato realizado');
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  await expect(q.getByText(`Contato em ${dataBr(hojeSP())}`)).toBeVisible();
  // As respostas gravadas voltam no formulário; a tentativa de sucesso entrou sozinha.
  await expect(q.getByLabel('4. Secreção (líquido)')).toHaveValue('pus');
  await expect(q.getByLabel('Como falou')).toHaveValue('whatsapp');
  await expect(secao(page, 'Tentativas').locator('[data-teste="tentativas"]')).toContainText(
    'RESPONDEU POR WHATSAPP/E-MAIL',
  );
  // Contato realizado: sem o formulário da tentativa.
  await expect(page.getByRole('button', { name: 'Registrar tentativa' })).toHaveCount(0);

  // Retorno de 60 dias (prótese há 70 dias).
  await abrirFicha(page, PACIENTES.retorno);
  const r60 = secao(page, 'Retorno de 60 dias');
  const r90 = secao(page, 'Retorno de 90 dias');
  await expect(r60.locator('.card-header .badge')).toHaveText('Vencido — ligar');
  await expect(r90.locator('.card-header .badge')).toHaveText('Aguardando');
  await expect(r60).toContainText(`Ligar a partir de ${diaBr(-10)}`);
  await expect(r60.getByLabel('Resultado')).toHaveValue('atendeu');
  await r60.getByLabel('Sinais de infecção relatados?').selectOption({ label: 'Não' });
  await r60.getByRole('button', { name: 'Salvar retorno de 60 dias' }).click();
  await expect(aviso(page, 'Retorno de 60 dias registrado.')).toBeVisible();
  await expect(r60.locator('.card-header .badge')).toHaveText('Realizado');
  await expect(r60.getByLabel('Sinais de infecção relatados?')).toHaveValue('0');

  // Avaliação da CCIH.
  const ccih = secao(page, 'Avaliação da CCIH');
  await ccih.getByLabel('Classificação (ANVISA)').selectOption({ label: 'ISC INCISIONAL SUPERFICIAL' });
  await ccih.getByLabel('Data do diagnóstico').fill(dia(-1));
  await ccih.getByLabel('Notificado?').selectOption({ label: 'SIM' });
  await ccih.getByLabel('Responsável na CCIH').fill('Responsável fictício');
  await ccih.getByRole('button', { name: 'Salvar avaliação' }).click();
  await expect(aviso(page, 'Avaliação da CCIH salva.')).toBeVisible();
  await page.reload();
  await expect(secao(page, 'Avaliação da CCIH').getByLabel('Classificação (ANVISA)')).toHaveValue(
    'isc_superficial',
  );
  await expect(secao(page, 'Avaliação da CCIH').getByLabel('Responsável na CCIH')).toHaveValue(
    'Responsável fictício',
  );
  vigia.conferir();
});

test('ENF-29 excluir pede EXCLUIR e diz quantas ligações saem (XE4); Esc fecha e o foco volta', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, PACIENTES.excluir);
  const botao = page.getByRole('button', { name: 'Excluir cirurgia' });
  await botao.click();
  const dialogo = page.getByRole('dialog', { name: 'Excluir cirurgia' });
  await expect(dialogo).toContainText(
    'Excluir esta cirurgia e todo o histórico de ligações? Não dá para desfazer.',
  );
  await expect(dialogo).toContainText('Saem juntas 2 ligações registradas.');
  // O foco vai para o campo; Esc fecha e devolve o foco ao botão.
  await expect(dialogo.getByLabel('Para excluir, digite EXCLUIR.')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialogo).toHaveCount(0);
  await expect(botao).toBeFocused();

  await botao.click();
  const confirmar = dialogo.getByRole('button', { name: 'Excluir cirurgia' });
  await expect(confirmar).toBeDisabled();
  await dialogo.getByLabel('Para excluir, digite EXCLUIR.').fill('excluir');
  await expect(confirmar).toBeDisabled();
  await dialogo.getByLabel('Para excluir, digite EXCLUIR.').fill('EXCLUIR');
  await confirmar.click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes$/);
  await expect(aviso(page, 'Cirurgia excluída.')).toBeVisible();
  await page.getByLabel('Buscar').fill(PACIENTES.excluir);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByText('Nenhuma cirurgia encontrada com esses filtros.')).toBeVisible();
  vigia.conferir();
});

test('ENF-25 relatório: mês e ano na URL, as sete seções, o rótulo de encerrado e a impressão sem topo nem menu', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  await interceptarImpressao(context);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/relatorio');
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório de indicadores' })).toBeVisible();
  const [ano, mes] = hojeSP().split('-').map(Number) as [number, number];
  await expect(page.getByText(`${NOMES_MESES[mes - 1]} de ${ano}`, { exact: true })).toBeVisible();
  const tabela = page.locator('[data-teste="tabela-indicadores"]');
  await expect(tabela.locator('tr.table-secondary')).toHaveCount(7);
  await expect(tabela).toContainText('Encerrado (faleceu / recusou / duplicado)');
  await expect(tabela).toContainText('% de vigilância pós-alta realizada (indicador ANVISA)');

  // O mês do lote: 26 cirurgias no mês, nenhuma com contato.
  const lote = mesDoLote();
  await page.getByLabel('Mês', { exact: true }).selectOption(String(lote.mes));
  await page.getByLabel('Ano', { exact: true }).fill(String(lote.ano));
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page).toHaveURL(new RegExp(`/relatorio\\?mes=${lote.mes}&ano=${lote.ano}$`));
  const cadastradas = tabela.locator('tr').filter({ hasText: 'Cirurgias cadastradas' });
  await expect(cadastradas.locator('td').nth(1)).toHaveText('26');
  await expect(tabela.locator('tr').filter({ hasText: '% de vigilância' }).locator('td').nth(1)).toHaveText(
    '0,0%',
  );

  // Mês e ano fora da faixa na URL: o mês atual (EF75).
  await page.goto('/app/enfermagem/relatorio?mes=13&ano=1999');
  await expect(page.getByText(`${NOMES_MESES[mes - 1]} de ${ano}`, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Imprimir' }).click();
  expect(await impressoes(page)).toHaveLength(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.portal-topbar')).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Menu: Enfermagem' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Atualizar' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeHidden();
  await expect(tabela).toBeVisible();
  vigia.conferir();
});

test('ENF-27 importar: o arquivo da planilha (BOM, ponto e vírgula), linhas puladas, reenviar sem duplicar, cancelar e baixar o modelo', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfImportador');
  await page.goto('/app/enfermagem/importar');
  await expect(page.getByRole('heading', { level: 1, name: 'Importar cirurgias' })).toBeVisible();
  const csv =
    '\uFEFFDATA DA CIRURGIA;MEDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PROTESE\r\n' +
    `15/01/2001;${PREFIXO_ENF}Dr. Importado;${PREFIXO_ENF}Import Um;(00) 98888-0001;;ABDOMINOPLASTIA;NAO\r\n` +
    `16/01/2001;${PREFIXO_ENF}Dr. Importado;${PREFIXO_ENF}Import Dois;;;MAMOPLASTIA DE AUMENTO (PRÓTESE);\r\n` +
    `31/02/2001;${PREFIXO_ENF}Dr. Importado;${PREFIXO_ENF}Import Três;;;ABDOMINOPLASTIA;\r\n` +
    `;;${PREFIXO_ENF}Import Quatro;;;;\r\n`;
  const arquivo = { name: 'planilha.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') };
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Importar' }).click();
  await expect(aviso(page, 'Importação concluída: 2 cadastrada(s), 2 pulada(s).')).toBeVisible();
  const resultado = page.locator('[data-teste="resultado-importacao"]');
  await expect(resultado).toHaveClass(/alert-success/);
  await expect(resultado).toContainText(
    '2 cirurgia(s) importada(s), 2 pulada(s) (duplicadas ou incompletas).',
  );
  await expect(resultado).toContainText('Linha 4: data da cirurgia inválida (31/02/2001)');
  await expect(resultado).toContainText(
    'Linha 5: faltam dados obrigatórios (data/paciente/médico/procedimento).',
  );

  // O mesmo arquivo de novo: as duas já gravadas são puladas (EF71).
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Importar' }).click();
  // Nada cadastrado: o aviso é de erro, como o Flash "danger" do PHP.
  await expect(aviso(page, 'Importação concluída: 0 cadastrada(s), 4 pulada(s).')).toHaveClass(
    /alert-danger/,
  );
  await expect(resultado).toHaveClass(/alert-warning/);

  // Cancelar o envio antes de terminar: nada de erro, o botão volta.
  await page.route('**/app/api/enfermagem/importacao', async (r) => {
    await new Promise((ok) => setTimeout(ok, 3000));
    await r.continue().catch(() => undefined);
  });
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Importar' }).click();
  await page.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(page.getByRole('button', { name: 'Importar' })).toBeEnabled();
  await expect(
    page
      .locator('.portal-avisos .alert')
      .filter({ hasText: /Sem conexão|Não foi possível importar|cancelado/ }),
  ).toHaveCount(0);
  await page.unroute('**/app/api/enfermagem/importacao');

  // O modelo baixa pela API (e o service worker nunca o guarda).
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar modelo' }).click();
  const baixado = await download;
  expect(baixado.suggestedFilename()).toBe('modelo_busca_fonada.csv');
  const conteudo = await (await baixado.createReadStream()).toArray();
  const texto = Buffer.concat(conteudo).toString('utf8');
  // Como o fputcsv do PHP: BOM, vírgula e aspas só nos campos com espaço.
  expect(texto.startsWith('\uFEFF"DATA DA CIRURGIA",MEDICO,PACIENTE')).toBe(true);
  expect(texto).toContain('maria@example.com');
  vigia.conferir();
});

test('ENF-28 listas: adicionar, ativar/inativar e remover procedimentos e médicos, com a confirmação do PHP', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfListas');
  await page.goto('/app/enfermagem/listas');
  await expect(page.getByRole('heading', { level: 1, name: 'Listas' })).toBeVisible();
  const procs = secao(page, 'Procedimentos');
  const nome = `${PREFIXO_ENF}PROC TESTE`;
  await procs.getByLabel('Novo procedimento').fill(nome);
  await procs.getByRole('switch', { name: 'Prótese (90d)' }).check();
  await procs.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Procedimento salvo.')).toBeVisible();
  const linha = procs.locator('tr').filter({ hasText: nome });
  await expect(linha.locator('.badge')).toHaveText(['90d']);
  await expect(procs.getByLabel('Novo procedimento')).toHaveValue('');
  await linha.getByRole('button', { name: `Inativar "${nome}"` }).click();
  await expect(linha.locator('.badge')).toHaveText(['90d', 'inativo']);
  page.once('dialog', (d) => {
    expect(d.message()).toBe(`Remover "${nome}"?`);
    void d.accept();
  });
  await linha.getByRole('button', { name: `Remover "${nome}"` }).click();
  await expect(aviso(page, 'Procedimento removido.')).toBeVisible();
  await expect(procs.locator('tr').filter({ hasText: nome })).toHaveCount(0);

  const meds = secao(page, 'Médicos');
  const medico = `${PREFIXO_ENF}Dra. Lista`;
  await meds.getByLabel('Novo médico').fill(medico);
  await meds.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Médico salvo.')).toBeVisible();
  const item = meds.getByRole('listitem').filter({ hasText: medico });
  await expect(item).toBeVisible();
  // Cancelar a confirmação não remove nada.
  page.once('dialog', (d) => void d.dismiss());
  await item.getByRole('button', { name: `Remover "${medico}"` }).click();
  await expect(item).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await item.getByRole('button', { name: `Remover "${medico}"` }).click();
  await expect(aviso(page, 'Médico removido.')).toBeVisible();
  await expect(meds.getByRole('listitem').filter({ hasText: medico })).toHaveCount(0);
  vigia.conferir();
});
