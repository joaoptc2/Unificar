/**
 * Recrutamento, candidatura pública e banco de talentos (RH10; docs/porte-rh-parte-c.md
 * RHC53–RHC71, XR212, XR215–XR219), com o gesto da pessoa:
 *
 * - o RH cria a vaga (as cinco etapas padrão aparecem no kanban) e copia o
 *   link público;
 * - a candidata abre o link sem entrar, preenche, anexa o currículo, espera
 *   (o formulário recusa o envio feito em menos de 3 s) e recebe o código;
 *   copia o código, cola na página de acompanhamento e vê a situação; nenhuma
 *   página pública pede nada fora do domínio;
 * - o RH arrasta o cartão com o mouse para "Triagem", move pelo teclado
 *   ("Mover para"), aprova; reprova outro candidato (confirmando no diálogo)
 *   e ele vai para o banco de talentos; o CSV do banco neutraliza fórmula;
 * - a candidata exclui a candidatura pelo código (LGPD) e o código deixa de
 *   valer;
 * - a vaga gravada com um setor desativado continua com esse setor ao editar
 *   (XR212); quem não tem recruitment.view recebe 403.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page, type Request } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrarC, idsRhC, RHC_E2E } from './apoio/rhParteC';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const sufixo = Date.now().toString(36);
const VAGA = `E2E c Vaga Técnico(a) ${sufixo}`;
const D = RHC_E2E.departamentos;
const ETAPAS = ['Triagem', 'Entrevista RH', 'Teste Prático', 'Entrevista Final', 'Contratação'];
const CANDIDATA = { nome: 'Clara Candidata (e2e c)', email: `e2e.c.clara.${sufixo}@example.com` };
/** O nome começa com "=": no CSV a célula sai com o apóstrofo (XR218). */
const FORMULA = { nome: '=SOMA(1;2) Fórmula (e2e c)', email: `e2e.c.formula.${sufixo}@example.com` };
let idVaga = 0;
let linkPublico = '';
let tokenClara = '';

async function candidatoPorEmail(email: string) {
  const b = abrirBanco();
  try {
    const [l] = (await b.pool.query(
      `SELECT c.id, c.status, c.current_step_id AS etapa, s.name AS etapaNome, c.in_talent_pool AS banco,
              c.resume_path AS curriculo, c.cpf
         FROM rh_candidates c LEFT JOIN rh_recruitment_steps s ON s.id = c.current_step_id
        WHERE c.email = ?`,
      [email],
    )) as unknown as [
      {
        id: number;
        status: string;
        etapa: number | null;
        etapaNome: string | null;
        banco: number;
        curriculo: string | null;
        cpf: string | null;
      }[],
    ];
    return l[0] ?? null;
  } finally {
    await b.encerrar();
  }
}

/** Abre um contexto anônimo (sem sessão) que só aceita pedidos à própria origem. */
async function contextoPublico(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
  const fora: string[] = [];
  const origem = new URL(baseURL).origin;
  ctx.on('request', (r: Request) => {
    const u = r.url();
    if (!u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origem) fora.push(u);
  });
  return { ctx, fora };
}

async function candidatar(
  page: Page,
  dados: { nome: string; email: string; cpf?: string; curriculo?: boolean },
): Promise<string> {
  const form = page.getByRole('form', { name: 'Formulário de inscrição' });
  await expect(form).toBeVisible();
  const aberto = Date.now();
  await form.getByLabel(/^Nome Completo/).pressSequentially(dados.nome);
  await form.getByLabel(/^E-mail/).fill(dados.email);
  await form.getByLabel('Telefone').fill('(11) 90000-0000');
  if (dados.cpf) await form.getByLabel('CPF').pressSequentially(dados.cpf);
  await form.getByLabel('Área de Atuação').fill('Enfermagem');
  await form.getByLabel('Experiência Profissional').fill('Experiência fictícia em hospital de testes.');
  if (dados.curriculo) {
    await form.getByLabel('Currículo').setInputFiles({
      name: 'meu-curriculo.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
    });
  }
  await form.getByLabel(/Li e concordo com a/).check();
  // O servidor recusa o formulário enviado em menos de 3 s (PublicRecruitmentController::submit).
  const falta = 3200 - (Date.now() - aberto);
  if (falta > 0) await page.waitForTimeout(falta);
  await form.getByRole('button', { name: 'Enviar Candidatura' }).click();
  await expect(page.getByText('Inscrição realizada com sucesso!')).toBeVisible();
  return page.getByLabel('Seu código de acompanhamento:').inputValue();
}

test('o RH cria a vaga com as cinco etapas e o link público', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await page.getByRole('link', { name: 'Processos Seletivos', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/rh\/recrutamento$/);
  await page.getByRole('link', { name: /Nova Vaga/ }).click();
  const form = page.getByRole('form', { name: 'Nova vaga' });
  // Sem título o navegador não deixa enviar.
  await form.getByRole('button', { name: 'Criar Vaga' }).click();
  expect(await form.getByLabel(/^Título da Vaga/).evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(
    false,
  );
  await form.getByLabel(/^Título da Vaga/).pressSequentially(VAGA);
  await form.getByLabel('Departamento', { exact: true }).selectOption({ label: D.comunicacao });
  await form.getByLabel('Descrição', { exact: true }).fill('Plantão diurno.\nEquipe de testes.');
  await form.getByLabel('Requisitos', { exact: true }).fill('Registro no conselho (fictício).');
  await form.getByRole('button', { name: 'Criar Vaga' }).click();
  await expect(page.getByText('Vaga criada com sucesso.')).toBeVisible();
  await expect(page.getByRole('heading', { name: VAGA })).toBeVisible();
  idVaga = Number(/\/rh\/recrutamento\/(\d+)$/.exec(page.url())?.[1] ?? 0);
  expect(idVaga).toBeGreaterThan(0);
  const kanban = page.getByRole('region', { name: 'Etapas do processo' });
  await expect(kanban.getByRole('heading', { level: 2 })).toHaveText(['Inscritos', ...ETAPAS]);
  linkPublico = await page.locator('#publicJobUrl').inputValue();
  expect(linkPublico).toMatch(new RegExp(`/app/publico/rh/vagas/${idVaga}$`));
  vigia.conferir();
});

test('a candidata se inscreve pelo link público, cola o código e acompanha', async ({ browser, baseURL }) => {
  const { ctx, fora } = await contextoPublico(browser, baseURL!);
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  // A lista pública mostra a vaga aberta; "Candidatar-se" abre o formulário.
  await page.goto('/app/publico/rh/vagas');
  await expect(page.getByRole('heading', { name: 'Vagas Disponíveis' })).toBeVisible();
  const cartao = page.getByRole('article', { name: VAGA });
  await expect(cartao.getByText(D.comunicacao)).toBeVisible();
  await cartao.getByRole('link', { name: /Candidatar-se/ }).click();
  await expect(page).toHaveURL(new RegExp(`/publico/rh/vagas/${idVaga}$`));
  await expect(page.getByRole('heading', { name: VAGA })).toBeVisible();
  tokenClara = await candidatar(page, { ...CANDIDATA, cpf: '000.000.024-88', curriculo: true });
  expect(tokenClara).toMatch(/^[0-9a-f]{32,}$/);
  await expect(
    page.getByText('Guarde este código: ele é a única forma de acompanhar ou excluir a sua candidatura.', {
      exact: false,
    }),
  ).toBeVisible();
  // Copiar e colar o código na página de acompanhamento, como a pessoa faria.
  await page.getByRole('button', { name: /Copiar/ }).click();
  await page.getByRole('link', { name: /Acompanhar Candidatura/ }).click();
  const busca = page.getByRole('search', { name: 'Acompanhar candidatura' });
  await busca.getByLabel('Código de acompanhamento').focus();
  await page.keyboard.press('Control+V');
  await expect(busca.getByLabel('Código de acompanhamento')).toHaveValue(tokenClara);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('heading', { name: CANDIDATA.nome })).toBeVisible();
  await expect(page.getByText(`Vaga: ${VAGA}`)).toBeVisible();
  await expect(page.getByText('Inscrito', { exact: true })).toBeVisible();

  // O segundo candidato (o do nome com fórmula), sem currículo.
  await page.goto(linkPublico.replace(/^https?:\/\/[^/]+/, ''));
  await candidatar(page, FORMULA);
  // A mesma pessoa de novo na mesma vaga: recusado.
  await page.goto(linkPublico.replace(/^https?:\/\/[^/]+/, ''));
  vigia.permitir(/status of 409/);
  const form = page.getByRole('form', { name: 'Formulário de inscrição' });
  await form.getByLabel(/^Nome Completo/).fill(FORMULA.nome);
  await form.getByLabel(/^E-mail/).fill(FORMULA.email);
  await form.getByLabel(/Li e concordo com a/).check();
  await page.waitForTimeout(3200);
  await form.getByRole('button', { name: 'Enviar Candidatura' }).click();
  await expect(page.getByRole('alert')).toHaveText('Você já se candidatou a esta vaga com este e-mail.');

  expect(fora, 'pedidos fora do domínio nas páginas públicas').toEqual([]);
  vigia.conferir();
  await ctx.close();

  const c = await candidatoPorEmail(CANDIDATA.email);
  expect(c).toMatchObject({ status: 'inscrito', etapa: null, banco: 0, cpf: '00000002488' });
  expect(c!.curriculo).toBeTruthy();
});

test('o RH arrasta o cartão, move pelo teclado, aprova e reprova (com confirmação)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/recrutamento/${idVaga}`);
  const kanban = page.getByRole('region', { name: 'Etapas do processo' });
  const coluna = (nome: string) => kanban.getByRole('region', { name: nome, exact: true });
  const clara = kanban.getByRole('article', { name: CANDIDATA.nome });
  await expect(coluna('Inscritos').getByRole('article')).toHaveCount(2);
  // O currículo baixa pelo link do cartão.
  const baixando = page.waitForEvent('popup');
  await clara.getByRole('link', { name: /Currículo/ }).click();
  const aba = await baixando;
  await aba.close();

  // Arrastar com o mouse para "Triagem".
  await clara.dragTo(coluna('Triagem').locator('.rh-kanban-lista'));
  await expect(coluna('Triagem').getByRole('article', { name: CANDIDATA.nome })).toBeVisible();
  await expect.poll(async () => (await candidatoPorEmail(CANDIDATA.email))?.etapaNome).toBe('Triagem');

  // Pelo teclado: abrir "Mover para" e escolher "Entrevista RH".
  const cartao = coluna('Triagem').getByRole('article', { name: CANDIDATA.nome });
  await cartao.getByText('Mover para').focus();
  await page.keyboard.press('Enter');
  const grupo = cartao.getByRole('group', { name: `Mover ${CANDIDATA.nome} para` });
  await grupo.getByRole('button', { name: 'Entrevista RH' }).focus();
  await page.keyboard.press('Enter');
  await expect(coluna('Entrevista RH').getByRole('article', { name: CANDIDATA.nome })).toBeVisible();
  // Revisão 1 (web1-05): o foco vai para o cartão na coluna nova e a região viva anuncia a etapa.
  await expect(coluna('Entrevista RH').getByRole('article', { name: CANDIDATA.nome })).toBeFocused();
  await expect(
    page.getByRole('status').filter({ hasText: 'Candidato movido para Entrevista RH' }),
  ).toBeAttached();
  await expect.poll(async () => (await candidatoPorEmail(CANDIDATA.email))?.etapaNome).toBe('Entrevista RH');

  // Aprovar na etapa.
  await coluna('Entrevista RH')
    .getByRole('button', { name: `Aprovar ${CANDIDATA.nome}` })
    .click();
  await expect(page.getByText('Candidato avaliado com sucesso.')).toBeVisible();

  // O outro vai para "Triagem" e é reprovado: cancelar o diálogo não muda nada.
  await kanban
    .getByRole('article', { name: FORMULA.nome })
    .dragTo(coluna('Triagem').locator('.rh-kanban-lista'));
  await expect(coluna('Triagem').getByRole('article', { name: FORMULA.nome })).toBeVisible();
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Reprovar candidato?');
    void d.dismiss();
  });
  await coluna('Triagem')
    .getByRole('button', { name: `Reprovar ${FORMULA.nome}` })
    .click();
  expect((await candidatoPorEmail(FORMULA.email))?.status).not.toBe('reprovado');
  page.once('dialog', (d) => void d.accept());
  await coluna('Triagem')
    .getByRole('button', { name: `Reprovar ${FORMULA.nome}` })
    .click();
  await expect(page.getByText('Candidato avaliado com sucesso.')).toBeVisible();
  await expect.poll(async () => (await candidatoPorEmail(FORMULA.email))?.banco).toBe(1);
  expect((await candidatoPorEmail(FORMULA.email))?.status).toBe('reprovado');
  vigia.conferir();
});

test('o reprovado aparece no banco de talentos e o CSV neutraliza a fórmula', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await page.getByRole('link', { name: 'Banco de Talentos', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/rh\/banco-de-talentos$/);
  const filtro = page.getByRole('search', { name: 'Filtrar o banco de talentos' });
  await filtro.getByLabel('Buscar').fill('Fórmula (e2e c)');
  await filtro.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('link', { name: `Ver ${FORMULA.nome}` })).toBeVisible();
  await expect(page.getByText(CANDIDATA.nome)).toHaveCount(0);
  const baixar = page.waitForEvent('download');
  await page.getByRole('button', { name: /Exportar/ }).click();
  const arquivo = await baixar;
  const csv = readFileSync(await arquivo.path(), 'utf8');
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv.split('\n')[0]).toBe('\uFEFFNome;E-mail;Telefone;Área;"Vaga Original";Status;Data');
  const linha = csv.split('\n').find((l) => l.includes(FORMULA.email));
  expect(linha, 'linha do candidato no CSV').toBeTruthy();
  expect(linha!.startsWith(`"'=SOMA(1;2) Fórmula (e2e c)"`)).toBe(true);
  vigia.conferir();
});

test('a candidata exclui a candidatura pelo código e o código deixa de valer', async ({
  browser,
  baseURL,
}) => {
  const { ctx, fora } = await contextoPublico(browser, baseURL!);
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await page.goto('/app/publico/rh/vagas/acompanhar');
  const busca = page.getByRole('search', { name: 'Acompanhar candidatura' });
  // Código errado: aviso, nada aparece.
  vigia.permitir(/status of (404|422)/);
  await busca.getByLabel('Código de acompanhamento').fill('0'.repeat(32));
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Candidatura não encontrada. Verifique o código.');
  // O código certo, com espaços e maiúsculas, vale (o PHP também apara e baixa).
  await busca.getByLabel('Código de acompanhamento').fill(`  ${tokenClara.toUpperCase()} `);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('heading', { name: CANDIDATA.nome })).toBeVisible();
  await expect(page.getByText('Aprovado', { exact: true }).first()).toBeVisible();
  await page.getByText('Direito ao esquecimento (LGPD)').click();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /Excluir minha candidatura/ }).click();
  await expect(
    page.getByText('Sua candidatura e dados pessoais foram removidos do nosso sistema.'),
  ).toBeVisible();
  await busca.getByLabel('Código de acompanhamento').fill(tokenClara);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Candidatura não encontrada. Verifique o código.');
  expect(fora).toEqual([]);
  vigia.conferir();
  await ctx.close();
  expect(await candidatoPorEmail(CANDIDATA.email)).toBeNull();
});

test('a vaga gravada com setor desativado continua com esse setor ao editar (XR212)', async ({ page }) => {
  const b = abrirBanco();
  let id: number;
  let desativado: number;
  try {
    const [l] = (await b.pool.query('SELECT id FROM rh_recruitment_jobs WHERE title = ?', [
      RHC_E2E.comSetorDesativado.vaga,
    ])) as unknown as [{ id: number }[]];
    id = l[0]!.id;
    desativado = (await idsRhC(b.pool)).departamentos.desativado;
  } finally {
    await b.encerrar();
  }
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/recrutamento/${id}/editar`);
  const form = page.getByRole('form', { name: 'Editar vaga' });
  const setor = form.getByLabel('Departamento', { exact: true });
  await expect(setor.locator('option:checked')).toHaveText(`${D.desativado} (inativo)`);
  await form.getByLabel('Requisitos', { exact: true }).fill('Requisito atualizado (e2e c).');
  await form.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page.getByText('Vaga atualizada.')).toBeVisible();
  const b2 = abrirBanco();
  try {
    const [l] = (await b2.pool.query('SELECT department_id AS dep FROM rh_recruitment_jobs WHERE id = ?', [
      id,
    ])) as unknown as [{ dep: number | null }[]];
    expect(l[0]!.dep).toBe(desativado);
  } finally {
    await b2.encerrar();
  }
  vigia.conferir();
});

test('quem não tem recruitment.view recebe 403; celular e contraste', async ({ page, browser, baseURL }) => {
  await entrarC(page, 'func');
  await page.goto('/app/rh/recrutamento');
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
  await page.goto('/app/rh/banco-de-talentos');
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();

  await page.context().clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'rhCompleto');
  for (const caminho of [
    '/app/rh/recrutamento',
    `/app/rh/recrutamento/${idVaga}`,
    '/app/rh/banco-de-talentos',
  ]) {
    await page.goto(caminho);
    await expect(page.locator('main h1').first()).toBeVisible();
    await semRolagemHorizontal(page);
    expect(abaixoDoMinimo(await medirContraste(page, 'main')), caminho).toEqual([]);
  }

  const { ctx } = await contextoPublico(browser, baseURL!);
  const pub = await ctx.newPage();
  await pub.setViewportSize({ width: 390, height: 844 });
  for (const caminho of [
    '/app/publico/rh/vagas',
    `/app/publico/rh/vagas/${idVaga}`,
    '/app/publico/rh/vagas/acompanhar',
    '/app/publico/rh/privacidade',
  ]) {
    await pub.goto(caminho);
    await expect(pub.locator('h1').first()).toBeVisible();
    await semRolagemHorizontal(pub);
    expect(abaixoDoMinimo(await medirContraste(pub, 'body')), caminho).toEqual([]);
  }
  await ctx.close();
});
