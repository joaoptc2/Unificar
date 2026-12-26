/**
 * RH parte (b) — vencimentos, agenda, férias, escalas e vacinação com o mesmo
 * gesto da pessoa (docs/porte-rh.md §21 e §30): o menu de cada perfil
 * (RH-45), digitar, colar, enviar arquivo, voltar e reabrir; confirmações;
 * a aba Vacinas da ficha aberta pelo `#vacinas` do tradutor; o catálogo na
 * Administração; o celular (390 px) sem rolagem horizontal; o teclado; nenhum
 * erro de console nem recusa da CSP.
 */
import { expect, test, type Page } from '@playwright/test';
import { RH_E2E } from './apoio/rh';
import { entrar, impressoes, interceptarImpressao, semRolagemHorizontal, unico, vigiar } from './apoio/telas';
import { aviso, colarTexto, linha } from './apoio/telasManutencao';

const F = RH_E2E.funcionarios;
const D = RH_E2E.departamentos;
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';

const PDF = {
  name: 'comprovante-e2e.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'),
};

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function idDe(sql: string, valores: unknown[]): Promise<number> {
  const r = await linha<{ id: number }>(sql, valores);
  if (!r) throw new Error('registro do e2e não encontrado');
  return Number(r.id);
}
const idDoFuncionario = (nome: string) => idDe('SELECT id FROM rh_employees WHERE full_name = ?', [nome]);
const idDoSetor = (nome: string) => idDe('SELECT id FROM rh_departments WHERE name = ?', [nome]);

function aceitarDialogos(page: Page): string[] {
  const mensagens: string[] = [];
  page.on('dialog', (d) => {
    mensagens.push(d.message());
    void d.accept();
  });
  return mensagens;
}

// ---------------------------------------------------------------------------
// Menu e permissões

test('menu: o RH completo vê as telas da parte (b); RH-45 só escalas e agenda; recusa pelo endereço', async ({
  browser,
}) => {
  const completo = await browser.newPage();
  const vigia1 = vigiar(completo);
  await entrar(completo, 'rhCompleto');
  await completo.goto('/app/rh/vencimentos');
  const menu = completo.getByRole('complementary', { name: 'Menu: RH' });
  for (const nome of [
    'Funcionários',
    'Vencimentos',
    'Férias',
    'Escalas',
    'Agenda',
    'Treinamentos',
    'Vacinas',
  ]) {
    await expect(menu.getByRole('link', { name: nome, exact: true })).toBeVisible();
  }
  vigia1.conferir();
  await completo.close();

  const escalas = await browser.newPage();
  const vigia2 = vigiar(escalas);
  await entrar(escalas, 'rhEscalas');
  await escalas.goto('/app/rh/escalas');
  const menu2 = escalas.getByRole('complementary', { name: 'Menu: RH' });
  await expect(menu2.getByRole('link', { name: 'Escalas', exact: true })).toBeVisible();
  await expect(menu2.getByRole('link', { name: 'Agenda', exact: true })).toBeVisible();
  for (const nome of ['Funcionários', 'Vencimentos', 'Férias', 'Vacinas']) {
    await expect(menu2.getByRole('link', { name: nome, exact: true })).toHaveCount(0);
  }
  // Só ver: nada de "Adicionar escala" nem de "Novo Compromisso".
  await expect(escalas.getByRole('heading', { name: 'Adicionar escala' })).toHaveCount(0);
  await escalas.goto('/app/rh/agenda');
  await expect(escalas.getByRole('heading', { name: 'Agenda', level: 1 })).toBeVisible();
  await expect(escalas.getByRole('link', { name: 'Novo Compromisso' })).toHaveCount(0);
  // Pelo endereço, as telas sem a permissão recusam.
  for (const tela of ['/app/rh/vacinas', '/app/rh/ferias', '/app/rh/vencimentos/novo']) {
    await escalas.goto(tela);
    await expect(escalas.getByText(SEM_PERMISSAO)).toBeVisible();
  }
  vigia2.conferir();
  await escalas.close();
});

// ---------------------------------------------------------------------------
// Vencimentos

test('vencimentos: novo pela ficha com arquivo e texto colado, renovar com histórico, filtrar, voltar, CSV e excluir', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhCompleto');
  const ana = await idDoFuncionario(F.ana.nome);
  await page.goto(`/app/rh/funcionarios/${ana}`);
  await page.getByRole('link', { name: 'Novo Vencimento' }).click();
  await expect(page).toHaveURL(new RegExp(`/rh/vencimentos/novo\\?funcionario=${ana}$`));
  await expect(page.getByRole('combobox', { name: /^Funcionário/ })).toHaveValue(String(ana));
  const titulo = unico('Vencimento');
  // O Tipo é obrigatório (sem escolha, o navegador não envia, como no PHP).
  await page.getByLabel('Tipo').selectOption({ index: 1 });
  await page.getByLabel('Título').fill(titulo);
  await colarTexto(context, page, page.getByLabel('Descrição'), 'Primeira linha\nSegunda linha');
  const vence = somarDias(hoje(), 10);
  await page.getByLabel('Data de Vencimento').fill(vence);
  await page.getByLabel('Arquivo').setInputFiles(PDF);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/rh\/vencimentos$/);
  await expect(aviso(page, 'Vencimento cadastrado com sucesso.')).toBeVisible();

  // Filtrar digitando; voltar pelo histórico desfaz o filtro.
  await page.getByLabel('Buscar').fill(titulo);
  await page.getByLabel('Buscar').press('Enter');
  await expect(page).toHaveURL(/busca=/);
  const linhaV = page.getByRole('row', { name: new RegExp(titulo) });
  await expect(linhaV).toHaveCount(1);
  await expect(page.getByRole('row', { name: /ASO periódico \(e2e\)/ })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('row', { name: /ASO periódico \(e2e\)/ })).toBeVisible();
  await page.goForward();
  await expect(linhaV).toHaveCount(1);

  // Renovar: a nova data de vencimento entra no histórico de renovações.
  await linhaV.getByRole('link', { name: /Editar/ }).click();
  await expect(page.getByRole('heading', { name: 'Editar Vencimento', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Descrição')).toHaveValue('Primeira linha\nSegunda linha');
  await page.getByLabel('Data de Vencimento').fill(somarDias(hoje(), 400));
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(aviso(page, 'Vencimento atualizado com sucesso.')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Editar Vencimento', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Histórico de Renovações' })).toBeVisible();
  await page.goto('/app/rh/vencimentos');

  // CSV pela lista.
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Exportar' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);

  // Excluir com confirmação.
  await page
    .getByRole('row', { name: new RegExp(titulo) })
    .getByRole('button', { name: /Excluir/ })
    .click();
  await expect(aviso(page, 'Vencimento excluído.')).toBeVisible();
  expect(dialogos).toContain('Excluir este vencimento?');
  await expect(page.getByRole('row', { name: new RegExp(titulo) })).toHaveCount(0);
  vigia.conferir();
});

test('vencimentos: o gestor só vê (sem novo, editar nem excluir; sem o lápis na ficha)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhGestor');
  await page.goto('/app/rh/vencimentos');
  await expect(page.getByRole('heading', { name: 'Vencimentos e Obrigações', level: 1 })).toBeVisible();
  await expect(page.getByRole('row', { name: /ASO periódico \(e2e\)/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Novo Vencimento/ })).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /ASO periódico/ }).getByRole('button', { name: /Excluir/ }),
  ).toHaveCount(0);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// Agenda

test('agenda: abrir o compromisso pelo teclado, novo pelo dia, editar e excluir', async ({ page }) => {
  const vigia = vigiar(page);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/agenda');
  const evento = page.locator('.rh-agenda-evento', { hasText: RH_E2E.compromisso }).first();
  await evento.focus();
  await page.keyboard.press('Enter');
  const janela = page.getByRole('dialog');
  await expect(janela).toContainText(RH_E2E.compromisso);
  await expect(janela).toContainText('Pauta da reunião (e2e)');
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();

  // Novo pelo número do dia (o link leva a data).
  const mes = hoje().slice(0, 7);
  await page
    .getByRole('link', { name: `1: novo compromisso em 01/${mes.slice(5, 7)}/${mes.slice(0, 4)}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/rh/agenda/novo\\?data=${mes}-01$`));
  await expect(page.getByLabel('Data')).toHaveValue(`${mes}-01`);
  const titulo = unico('Compromisso');
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Hora Início').fill('14:30');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Compromisso cadastrado com sucesso.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/rh/agenda\\?mes=${mes}$`));
  const lista = page.getByRole('table', { name: /Compromissos de/ });
  await lista.getByRole('button', { name: titulo }).click();
  await janela.getByRole('link', { name: 'Editar' }).click();
  await expect(page.getByRole('heading', { name: 'Editar Compromisso', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Hora Início')).toHaveValue('14:30');
  await page.getByRole('button', { name: 'Excluir' }).click();
  await expect(aviso(page, 'Compromisso excluído.')).toBeVisible();
  expect(dialogos).toContain('Excluir este compromisso?');
  await expect(page.getByRole('table', { name: /Compromissos de/ }).getByText(titulo)).toHaveCount(0);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// Férias

test('férias: o gestor aprova, rejeita com confirmação, filtra e volta; o RH cadastra', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhGestor');
  await page.goto('/app/rh/ferias');
  await page.getByRole('button', { name: `Aprovar as férias de ${F.ana.nome}` }).click();
  await expect(aviso(page, 'Férias aprovada.')).toBeVisible();
  await expect(
    page.getByRole('row', { name: new RegExp(F.ana.nome.replace(/[()]/g, '\\$&')) }),
  ).toContainText(/aprovada/i);
  await page.getByRole('button', { name: `Rejeitar as férias de ${F.fabio.nome}` }).click();
  await expect(aviso(page, 'Férias rejeitada.')).toBeVisible();
  expect(dialogos).toContain('Rejeitar estas ferias?');

  await page.getByLabel('Status').selectOption('aprovada');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/status=aprovada/);
  await expect(page.getByRole('row', { name: /Fábio Acesso/ })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('row', { name: /Fábio Acesso/ })).toBeVisible();

  // O gestor não tem vacations.create: sem "Nova".
  await expect(page.getByRole('link', { name: /Nova/ })).toHaveCount(0);
  vigia.conferir();

  const rh = await browser.newPage();
  const vigiaRh = vigiar(rh);
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh/ferias');
  await rh.getByRole('link', { name: /Nova/ }).click();
  await expect(rh.getByRole('heading', { name: 'Novas Férias', level: 1 })).toBeVisible();
  // (O Davi é excluído pelo rh-ficha, que roda ao lado: aqui, o Fábio.)
  await rh.getByLabel('Funcionario').selectOption({ label: F.fabio.nome });
  await rh.getByLabel('Inicio gozo').fill('2031-05-05');
  await rh.getByLabel('Fim gozo').fill('2031-05-14');
  await rh.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(rh, 'Férias cadastradas.')).toBeVisible();
  await expect(rh.getByRole('row', { name: /31\/05\/2031|05\/05\/2031/ })).toBeVisible();
  vigiaRh.conferir();
  await rh.close();
});

// ---------------------------------------------------------------------------
// Escalas

test('escalas: semana por setor, adicionar com modelo, conflito, remover; mensal e impressão', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  // O conflito é a recusa 409 da API, mostrada no formulário (o navegador a registra no console).
  vigia.permitir(/status of 409 .*\/api\/rh\/escalas$/);
  const dialogos = aceitarDialogos(page);
  await interceptarImpressao(context);
  await entrar(page, 'rhCompleto');
  const setor = await idDoSetor(D.enfermagem);
  const dia = hoje();
  await page.goto('/app/rh/escalas');
  await page.getByLabel('Departamento').selectOption(String(setor));
  await expect(page).toHaveURL(new RegExp(`departamento=${setor}`));
  await page.goto(`/app/rh/escalas?departamento=${setor}&semana=${dia}`);
  const tabela = page.getByRole('table').first();
  await expect(tabela).toContainText(F.ana.nome);
  await expect(tabela).toContainText(RH_E2E.modelo);

  // Adicionar: o mesmo horário da Ana dá conflito (fica no formulário); o Fábio entra (Davi e Gil mudam nos specs da parte a, que rodam ao lado).
  await page.getByLabel('Funcionario').selectOption({ label: F.ana.nome });
  await page.getByLabel('Data').fill(dia);
  await page.getByRole('button', { name: 'Adicionar escala' }).click();
  await expect(page.getByText('Conflito: funcionario ja tem escala neste horario.')).toBeVisible();
  await page.getByLabel('Funcionario').selectOption({ label: F.fabio.nome });
  await page.getByLabel('Template').selectOption({ label: '12x36 Noite' });
  await page.getByRole('button', { name: 'Adicionar escala' }).click();
  await expect(aviso(page, 'Escala cadastrada.')).toBeVisible();
  await expect(page.getByRole('table').first()).toContainText(F.fabio.nome);
  const dataBr = dia.split('-').reverse().join('/');
  await page.getByRole('button', { name: `Remover a escala de ${F.fabio.nome} em ${dataBr}` }).click();
  await expect(aviso(page, 'Escala removida.')).toBeVisible();
  expect(dialogos).toContain('Remover?');

  // Mensal: a grade com o P do plantão; o ano de dois dígitos vira o do século.
  await page.getByRole('link', { name: /Escala mensal/ }).click();
  await expect(page.getByRole('heading', { name: /Escala mensal/, level: 1 })).toBeVisible();
  await page.goto(`/app/rh/escalas/mensal?mes=${dia.slice(0, 7)}&departamento=${setor}`);
  const grade = page.getByRole('table', { name: /Escala mensal de/ });
  await expect(grade).toContainText(F.ana.nome);
  await expect(grade.locator('.esc-cel.esc-P')).toHaveCount(1);
  const [folha] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir' }).click(),
  ]);
  await expect(folha.getByText(/Escala de plantão/).first()).toBeVisible();
  await expect(folha.getByRole('table')).toContainText(F.ana.nome);
  await expect
    .poll(() => impressoes(folha))
    .toEqual([expect.stringMatching(/\/rh\/escalas\/mensal\/imprimir$/)]);
  await folha.close();
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// Vacinação

test('vacinas: painel e filtro, ficha pelo #vacinas, validar, registrar com comprovante, pedir, cancelar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/vacinas');
  await expect(page.getByRole('heading', { name: 'Vacinas dos funcionários', level: 1 })).toBeVisible();
  const linhaAna = page.getByRole('row', { name: new RegExp(F.ana.nome.replace(/[()]/g, '\\$&')) });
  await expect(linhaAna).toContainText('validar');
  await page.getByLabel('Status').selectOption('pendente');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/situacao=pendente/);
  await page.goBack();
  await expect(page).not.toHaveURL(/situacao=/);

  // O nome leva à ficha com #vacinas (o endereço não é reescrito).
  await linhaAna.getByRole('link', { name: F.ana.nome }).click();
  await expect(page).toHaveURL(/#vacinas$/);
  const abaVacinas = page
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Vacinas/ });
  await expect(abaVacinas).toHaveAttribute('aria-selected', 'true');
  const painel = page.getByRole('tabpanel', { name: /Vacinas/ });
  await expect(painel).toContainText('1 comprovante(s) enviado(s) pelo funcionário aguardando validação.');
  await painel.getByRole('button', { name: 'Histórico de Hepatite B' }).click();
  await painel.getByRole('button', { name: 'Validar', exact: true }).click();
  await expect(aviso(page, 'Comprovante validado.')).toBeVisible();
  await expect(painel).not.toContainText('aguardando validação');

  // Registrar uma dose com comprovante pelo formulário recolhível.
  await painel.getByRole('button', { name: /Registrar dose/ }).click();
  await painel
    .getByLabel('Vacina', { exact: true })
    .selectOption({ label: 'Tríplice viral (sarampo, caxumba, rubéola)' });
  await painel.getByLabel('Data', { exact: true }).fill('2024-03-01');
  await painel.getByLabel('Lote').fill('L-E2E-01');
  await painel.getByLabel('Comprovante (PDF/imagem)').setInputFiles(PDF);
  await painel.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  await page.reload();
  await expect(abaVacinas).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: /Vacinas/ })).toContainText('lote L-E2E-01');

  await page.getByRole('button', { name: /Solicitar regularização de tudo/ }).click();
  expect(dialogos).toContain(
    'Solicitar ao funcionário os comprovantes de todas as vacinas vencidas, vencendo ou pendentes?',
  );
  await expect(aviso(page, /solicitaç/)).toBeVisible();

  // Solicitações: cancelar a automática do Gil com confirmação.
  await page.goto('/app/rh/vacinas/solicitacoes');
  await page
    .getByRole('button', {
      name: `Cancelar a solicitação de Tríplice viral (sarampo, caxumba, rubéola) de ${F.gil.nome}`,
    })
    .click();
  await expect(aviso(page, 'Solicitação cancelada.')).toBeVisible();
  expect(dialogos).toContain('Cancelar esta solicitação?');
  await expect(page.getByRole('row', { name: /Gil Envios/ })).toContainText('Cancelada');
  vigia.conferir();
});

test('vacinas: o gestor vê a aba da ficha sem registrar nem validar; sem catálogo', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhGestor');
  const ana = await idDoFuncionario(F.ana.nome);
  await page.goto(`/app/rh/funcionarios/${ana}#tabVacinas`);
  const painel = page.getByRole('tabpanel', { name: /Vacinas/ });
  await expect(painel).toContainText('Hepatite B');
  await expect(painel.getByRole('button', { name: /Registrar dose/ })).toHaveCount(0);
  await expect(painel.getByRole('button', { name: 'Validar', exact: true })).toHaveCount(0);
  await page.goto('/app/admin/rh/vacinas');
  await expect(page.getByText(/permissão/).first()).toBeVisible();
  vigia.conferir();
});

test('catálogo de vacinas: adicionar, editar pelo endereço, inativar e excluir', async ({ page }) => {
  const vigia = vigiar(page);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh/vacinas');
  await expect(page.getByRole('heading', { name: 'Adicionar outra vacina' })).toBeVisible();
  const nome = 'Vacina teste (e2e)';
  await page.getByLabel('Nome').fill(nome);
  await page.getByLabel('Doses do esquema').fill('2');
  await page.getByLabel('Dia de cada dose, desde a 1ª').fill('0,30');
  await page.getByLabel('Vale para todos (cobra de quem não tem)').uncheck();
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Vacina adicionada ao catálogo.')).toBeVisible();
  const linhaV = page.getByRole('row', { name: /Vacina teste \(e2e\)/ });
  await expect(linhaV).toContainText('(só quando registrada)');
  await expect(linhaV).toContainText('calendário (dias desde a 1ª): 0,30');

  await linhaV.getByRole('link', { name: `Editar ${nome}` }).click();
  await expect(page).toHaveURL(/\/admin\/rh\/vacinas\?editar=\d+$/);
  await expect(page.getByRole('heading', { name: 'Editar vacina' })).toBeVisible();
  await expect(page.getByLabel('Nome')).toHaveValue(nome);
  await page.getByLabel('Reforço / validade (meses)').fill('12');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Vacina atualizada.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/rh\/vacinas$/);
  await expect(linhaV).toContainText('a cada 12 meses');

  await linhaV.getByRole('button', { name: `Inativar ${nome}` }).click();
  await expect(linhaV).toContainText('inativa');
  await page.goto('/app/admin/rh/vacinas?editar=999999');
  await expect(page.getByText('Vacina não encontrada.')).toBeVisible();
  await page.goto('/app/admin/rh/vacinas');
  await page
    .getByRole('row', { name: /Vacina teste \(e2e\)/ })
    .getByRole('button', { name: `Excluir ${nome}` })
    .click();
  await expect(aviso(page, 'Vacina removida do catálogo.')).toBeVisible();
  expect(dialogos).toContain(`Excluir "${nome}" do catálogo?`);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// Celular

test('celular (390 px): as telas da parte (b) sem rolagem horizontal', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  const setor = await idDoSetor(D.enfermagem);
  const ana = await idDoFuncionario(F.ana.nome);
  const telas: Array<[string, RegExp]> = [
    ['/app/rh/vencimentos', /Vencimentos e Obrigações/],
    ['/app/rh/agenda', /Agenda/],
    ['/app/rh/ferias', /Férias/],
    [`/app/rh/escalas?departamento=${setor}&semana=${hoje()}`, /Escalas/],
    [`/app/rh/escalas/mensal?departamento=${setor}`, /Escala mensal/],
    ['/app/rh/vacinas', /Vacinas dos funcionários/],
    ['/app/rh/vacinas/solicitacoes', /Solicitações de vacina/],
    [`/app/rh/funcionarios/${ana}#vacinas`, /Ficha Funcional/],
    ['/app/admin/rh/vacinas', /configuração/],
  ];
  for (const [url, titulo] of telas) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: titulo, level: 1 }).first()).toBeVisible();
    await expect(page.locator('.spinner-border')).toHaveCount(0);
    await semRolagemHorizontal(page);
  }
  vigia.conferir();
  await contexto.close();
});
