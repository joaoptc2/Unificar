/**
 * Onboarding, aniversariantes (lista, cartaz A4, aba da Administração) e o
 * menu da parte (c) por permissão (RH10; docs/porte-rh-parte-c.md RHC3,
 * RHC7, RHC71–RHC86, XR221), com o gesto da pessoa:
 *
 * - o RH cria o template digitando os itens, atribui à funcionária (o
 *   desligado não aparece na lista, XR221), marca um item com o mouse e o
 *   outro pelo teclado, recarrega e o progresso fica; a ficha leva ao
 *   checklist;
 * - a lista do mês mostra a aniversariante do dia com a idade; o cartaz abre
 *   em outra aba com ela; na aba da Administração a prévia acompanha o que se
 *   digita, o layout é salvo, vira o modo avançado e volta ao visual;
 * - o menu do RH mostra só os itens que cada perfil alcança; quem não tem a
 *   permissão recebe 403.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrarC, idsRhC, RHC_E2E } from './apoio/rhParteC';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const sufixo = Date.now().toString(36);
const TEMPLATE = `E2E c Admissão ${sufixo}`;
const F = RHC_E2E.funcionarios;
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
let idFunc = 0;
let idDesligado = 0;

async function ids(): Promise<void> {
  const b = abrirBanco();
  try {
    const i = await idsRhC(b.pool);
    idFunc = i.funcionarios.func;
    idDesligado = i.funcionarios.desligado;
  } finally {
    await b.encerrar();
  }
}

async function abrirRh(page: Page, item: string): Promise<void> {
  await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await page.getByRole('link', { name: item, exact: true }).click();
}

test('o RH cria o template e atribui à funcionária; o desligado não aparece (XR221)', async ({ page }) => {
  await ids();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await abrirRh(page, 'Onboarding');
  await expect(page).toHaveURL(/\/app\/rh\/onboarding$/);
  await page.getByRole('link', { name: /Novo Template/ }).click();
  const form = page.getByRole('form', { name: 'Novo template' });
  await form.getByLabel(/^Nome do template/).pressSequentially(TEMPLATE);
  await form.getByLabel('Título do item 1').fill('Entregar crachá');
  await form.getByLabel('Descrição do item 1').fill('Retirar na portaria.');
  await form.getByRole('button', { name: /Adicionar item/ }).click();
  await form.getByLabel('Título do item 2').fill('Assinar contrato');
  await form.getByLabel('Responsável pelo item 2').selectOption({ label: 'Gestor' });
  // Um terceiro item vazio é ignorado ao gravar; remover tira a linha.
  await form.getByRole('button', { name: /Adicionar item/ }).click();
  await form.getByRole('button', { name: 'Remover o item 3' }).click();
  await expect(form.getByLabel('Título do item 3')).toHaveCount(0);
  await form.getByRole('button', { name: /Criar Template/ }).click();
  await expect(page.getByText('Template criado com 2 itens.')).toBeVisible();

  await page.goto('/app/rh/onboarding');
  await page.getByRole('link', { name: /Atribuir Checklist/ }).click();
  const atr = page.getByRole('form', { name: 'Atribuir checklist' });
  const funcionarios = atr.getByLabel(/^Funcionario/);
  // As opções chegam depois do formulário: espera a funcionária aparecer antes de ler a lista.
  await expect(funcionarios.locator('option', { hasText: F.func.nome })).toHaveCount(1);
  const opcoes = await funcionarios.locator('option').allTextContents();
  expect(
    opcoes.some((o) => o.includes(F.desligado.nome)),
    'desligado na lista',
  ).toBe(false);
  await funcionarios.selectOption(String(idFunc));
  await atr.getByLabel(/^Template/).selectOption({ label: `${TEMPLATE} (Onboarding)` });
  await atr.getByRole('button', { name: /Atribuir/ }).click();
  await expect(page.getByText('Checklist atribuido com 2 itens.')).toBeVisible();
  vigia.conferir();
  expect(idDesligado).toBeGreaterThan(0);
});

test('marca um item com o mouse e outro pelo teclado; o progresso fica ao recarregar', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  // Pela ficha do funcionário (RHC7).
  await page.goto(`/app/rh/funcionarios/${idFunc}`);
  await page.getByRole('link', { name: /Checklist de admissão\/desligamento/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/rh/onboarding/funcionarios/${idFunc}$`));
  await expect(page.getByRole('heading', { name: `Checklist: ${F.func.nome}` })).toBeVisible();
  const barra = page.getByRole('progressbar').first();
  await expect(barra).toHaveAttribute('aria-label', '0 de 2 itens concluídos');
  await page.getByRole('button', { name: 'Marcar "Entregar crachá"' }).click();
  await expect(page.getByRole('button', { name: 'Desmarcar "Entregar crachá"' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(barra).toHaveAttribute('aria-label', '1 de 2 itens concluídos');
  await page.getByRole('button', { name: 'Marcar "Assinar contrato"' }).focus();
  await page.keyboard.press('Space');
  await expect(barra).toHaveAttribute('aria-label', '2 de 2 itens concluídos');
  await page.reload();
  await expect(page.getByRole('progressbar').first()).toHaveAttribute(
    'aria-label',
    '2 de 2 itens concluídos',
  );
  // Desmarcar volta.
  await page.getByRole('button', { name: 'Desmarcar "Assinar contrato"' }).click();
  await expect(page.getByRole('progressbar').first()).toHaveAttribute(
    'aria-label',
    '1 de 2 itens concluídos',
  );
  // O painel mostra o andamento.
  await page.goto('/app/rh/onboarding');
  await expect(page.getByRole('link', { name: `Abrir o checklist de ${F.func.nome}` })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: '1 de 2 itens concluídos' }).first()).toBeVisible();
  vigia.conferir();
});

test('a lista do mês mostra a aniversariante com a idade; o cartaz abre em outra aba', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'rhCompleto');
  await abrirRh(page, 'Aniversariantes');
  await expect(page).toHaveURL(/\/app\/rh\/aniversariantes/);
  const hoje = new Date();
  const idade = hoje.getFullYear() - 1990;
  const cartao = page.getByRole('article', { name: F.aniversariante.nome });
  await expect(cartao).toBeVisible();
  const dia = String(hoje.getDate()).padStart(2, '0');
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  await expect(cartao.getByText(`${dia}/${mes} — ${idade} anos`)).toBeVisible();
  // Outro mês: ela some.
  const filtro = page.getByRole('form', { name: 'Filtrar aniversariantes' });
  const outroMes = ((hoje.getMonth() + 1) % 12) + 1;
  await filtro.getByLabel('Mês').selectOption(String(outroMes));
  await filtro.getByRole('button', { name: /Filtrar/ }).click();
  await expect(page.getByRole('article', { name: F.aniversariante.nome })).toHaveCount(0);
  await filtro.getByLabel('Mês').selectOption(String(hoje.getMonth() + 1));
  await filtro.getByRole('button', { name: /Filtrar/ }).click();
  await expect(page.getByRole('article', { name: F.aniversariante.nome })).toBeVisible();

  // O papel mede o conteúdo numa cópia escondida: conta só o nome visível.
  const nova = context.waitForEvent('page');
  await page.getByRole('link', { name: /Exportar A4/ }).click();
  const cartaz = await nova;
  await cartaz.waitForLoadState();
  await expect(cartaz).toHaveURL(/\/app\/rh\/aniversariantes\/cartaz\?/);
  await expect(
    cartaz.frameLocator('iframe').first().locator('.bd-name:visible', { hasText: F.aniversariante.nome }),
  ).toBeVisible();
  await expect(cartaz.getByRole('button', { name: 'Imprimir / Salvar em PDF' })).toBeVisible();
  await cartaz.close();
  vigia.conferir();
});

test('a aba da Administração: prévia ao digitar, salvar, modo avançado e volta ao visual', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/aniversariantes');
  await page.getByRole('link', { name: /Layout do A4/ }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/aniversariantes$/);
  const form = page.getByRole('form', { name: 'Layout do cartaz de aniversariantes' });
  const previa = page.frameLocator('iframe[title="Pré-visualização do cartaz"]');
  await expect(previa.locator('.bd-name:visible', { hasText: F.aniversariante.nome })).toBeVisible();
  const titulo = `E2E c Cartaz ${sufixo}`;
  await form.getByLabel('Título', { exact: true }).fill('');
  await form.getByLabel('Título', { exact: true }).pressSequentially(titulo);
  await expect(previa.locator(':visible', { hasText: titulo }).last()).toBeVisible();
  await form.getByRole('button', { name: /Salvar layout/ }).click();
  await expect(page.getByText('Layout do cartaz de aniversariantes salvo.')).toBeVisible();

  // Modo avançado: o HTML/CSS gerado do visual; o cartaz continua com a aniversariante.
  page.once('dialog', (d) => {
    expect(d.message()).toMatch(/^Gerar o HTML e o CSS a partir destas opções/);
    void d.accept();
  });
  await form.getByRole('button', { name: /Gerar HTML\/CSS e editar à mão/ }).click();
  await expect(
    page.getByText('HTML e CSS gerados a partir do visual. Agora o cartaz usa o modo avançado.'),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: /Avançado/ })).toHaveAttribute('aria-selected', 'true');
  await expect(form.getByLabel('Template HTML do corpo')).not.toHaveValue('');
  await expect(previa.locator('.bd-name:visible', { hasText: F.aniversariante.nome })).toBeVisible();

  // De volta ao visual, com os padrões.
  await page.getByRole('tab', { name: /Visual/ }).click();
  await form.getByRole('button', { name: /Restaurar padrão/ }).click();
  await expect(page.getByText('Opções visuais restauradas.')).toBeVisible();
  await form.getByRole('button', { name: /Salvar layout/ }).click();
  await expect(page.getByText('Layout do cartaz de aniversariantes salvo.')).toBeVisible();
  const b = abrirBanco();
  try {
    const [l] = (await b.pool.query(
      "SELECT setting_value AS v FROM settings WHERE setting_key = 'rh.birthdays.mode'",
    )) as unknown as [{ v: string }[]];
    expect(l[0]?.v).toBe('visual');
  } finally {
    await b.encerrar();
  }
  vigia.conferir();
});

test('o menu do RH por permissão e o 403 de quem não alcança', async ({ page }) => {
  const itens = [
    'Aniversariantes',
    'Processos Seletivos',
    'Banco de Talentos',
    'Comunicados',
    'Pesquisas',
    'Onboarding',
    'Denúncias',
  ];
  // O menu do módulo chega depois de entrar no RH: espera um item que o perfil tem.
  const menu = async (esperar: string) => {
    await page.getByRole('link', { name: 'RH', exact: true }).first().click();
    const nav = page
      .getByRole('navigation')
      .filter({ has: page.getByRole('link', { name: esperar, exact: true }) });
    await expect(nav.getByRole('link', { name: esperar, exact: true })).toBeVisible();
    const nomes: string[] = [];
    for (const i of itens) {
      if ((await nav.getByRole('link', { name: i, exact: true }).count()) > 0) nomes.push(i);
    }
    return nomes;
  };
  // O RH completo: tudo menos Denúncias (o canal é só da comissão).
  await entrar(page, 'rhCompleto');
  expect(await menu('Comunicados')).toEqual(itens.filter((i) => i !== 'Denúncias'));
  // O item da tela aberta fica marcado (o 'page' do PHP), também nas telas internas.
  for (const [caminho, item] of [
    ['/app/rh/comunicados', 'Comunicados'],
    ['/app/rh/pesquisas/nova', 'Pesquisas'],
    ['/app/rh/recrutamento/nova', 'Processos Seletivos'],
    ['/app/rh/banco-de-talentos', 'Banco de Talentos'],
    ['/app/rh/onboarding/atribuir', 'Onboarding'],
    ['/app/rh/aniversariantes', 'Aniversariantes'],
  ] as const) {
    await page.goto(caminho);
    await expect(page.getByRole('link', { name: item, exact: true })).toHaveClass(/\bactive\b/);
    // Nas telas internas o NavLink do Shell (comum a todos os módulos) não põe
    // aria-current; na lista do item, sim.
    if (!/\/(nova|atribuir)$/.test(caminho)) {
      await expect(page.getByRole('link', { name: item, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  }
  // A comissão vê Denúncias.
  await page.context().clearCookies();
  await entrarC(page, 'comissao');
  expect(await menu('Denúncias')).toContain('Denúncias');
  // Quem só tem o portal: nenhum item da parte (c) e 403 nas telas.
  await page.context().clearCookies();
  await entrarC(page, 'semCanal');
  for (const caminho of [
    '/app/rh/onboarding',
    '/app/rh/aniversariantes',
    '/app/rh/comunicados',
    '/app/rh/pesquisas',
  ]) {
    await page.goto(caminho);
    await expect(page.getByText(SEM_PERMISSAO), caminho).toBeVisible();
  }
});

test('as telas no celular (390 px) e o contraste da Aparência', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'rhCompleto');
  for (const caminho of [
    '/app/rh/onboarding',
    '/app/rh/onboarding/modelos/novo',
    '/app/rh/onboarding/atribuir',
    `/app/rh/onboarding/funcionarios/${idFunc}`,
    '/app/rh/aniversariantes',
    '/app/admin/rh/aniversariantes',
  ]) {
    await page.goto(caminho);
    await expect(page.locator('main h1').first()).toBeVisible();
    await semRolagemHorizontal(page);
    expect(abaixoDoMinimo(await medirContraste(page, 'main')), caminho).toEqual([]);
  }
});
