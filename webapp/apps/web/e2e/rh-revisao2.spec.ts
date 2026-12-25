/**
 * RH parte (a), revisão 2 — o que a pessoa vê (docs/porte-rh.md §17.10):
 *
 * - web2-01: a palavra de confirmação do reenvio vale para um escopo; trocar
 *   de escopo (outra contagem) esvazia o campo.
 * - web2-03: o reenvio e o "criar para todos" mostram que estão trabalhando
 *   (texto no botão, aria-busy, aviso role=status); a resposta do servidor é
 *   simulada no navegador, para nada ser redefinido de verdade.
 * - web2-02: os painéis das abas da ficha existem todos (os de fora com
 *   hidden): o aria-controls aponta para um painel que existe e o que se
 *   digitou numa aba continua lá ao voltar.
 * - web2-04: dois cliques em "Excluir Funcionário" mandam um DELETE só; e,
 *   depois dele, nada da ficha apagada é pedido de novo (correção das
 *   correções: o processador lento fazia a tela pedir as contas livres do
 *   funcionário já apagado).
 * - web2-05: a impressão em 390 px, com um e-mail de 70 caracteres sem
 *   espaço e Observações de 181 caracteres sem espaço (uma URL colada), não
 *   rola de lado (correção das correções: a primeira correção cobria só as
 *   células da tabela; o parágrafo das Observações ainda passava da folha).
 * - XR39 (carga2-01): a aba mostra os primeiros registros, o selo conta todos
 *   e "Mostrar mais" traz os seguintes; a impressão avisa o corte por seção.
 * - XR31 (seg2-03/fid2-05): no anonimizado não aparece botão nem formulário
 *   que grave na ficha.
 *
 * Os funcionários daqui são criados direto no banco (nome "E2E rev2 ...",
 * CPFs fictícios 000.000.06X-XX) e apagados no fim.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { RH_E2E } from './apoio/rh';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const banco = abrirBanco();
const PREFIXO = 'E2E rev2';
const digitos = (cpf: string) => cpf.replace(/\D/g, '');

/** CPFs fictícios (000.000.0XX-XX, dígitos válidos) só deste arquivo. */
const CPF = {
  reenvio: '000.000.060-41',
  abas: '000.000.061-22',
  excluir: '000.000.062-03',
  mais: '000.000.063-94',
  anonimo: '000.000.064-75',
  impressao: '000.000.065-56',
  criarTodos: '000.000.066-37',
  progresso: '000.000.067-18',
} as const;

async function consulta<T>(sql: string, valores: unknown[] = []): Promise<T[]> {
  const [linhas] = (await banco.pool.query(sql, valores)) as unknown as [T[]];
  return linhas;
}

async function limpar(): Promise<void> {
  const cpfs = Object.values(CPF).map(digitos);
  await banco.pool.query('DELETE FROM users WHERE username IN (?)', [cpfs]);
  await banco.pool.query(`DELETE FROM rh_employees WHERE full_name LIKE ? OR cpf IN (?)`, [
    `${PREFIXO}%`,
    cpfs,
  ]);
}

async function departamento(): Promise<number> {
  const [d] = await consulta<{ id: number }>('SELECT id FROM rh_departments WHERE name = ?', [
    RH_E2E.departamentos.enfermagem,
  ]);
  return Number(d!.id);
}

async function funcionario(
  nome: string,
  cpf: string,
  extra: { email?: string; notas?: string; status?: 'ativo' | 'desligado'; anonimizado?: boolean } = {},
): Promise<number> {
  const [r] = (await banco.pool.query(
    `INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id, admission_date,
       contract_type, status, termination_date, anonymized_at, aso_admissional_date, aso_next_date, notes)
     VALUES (?, ?, '1990-01-15', 'O', ?, ?, '2021-02-01', 'CLT', ?, ?, ?, '2021-01-20',
       DATE_ADD(CURDATE(), INTERVAL 200 DAY), ?)`,
    [
      `${PREFIXO} ${nome}`,
      digitos(cpf),
      extra.email ?? null,
      await departamento(),
      extra.status ?? 'ativo',
      extra.status === 'desligado' ? '2024-01-31' : null,
      extra.anonimizado ? new Date() : null,
      extra.notas ?? null,
    ],
  )) as unknown as [{ insertId: number }];
  return r.insertId;
}

/** Conta do funcionário sem senha (formato antigo): entra no escopo "padrão" do reenvio. */
async function contaSemSenha(funcionarioId: number, cpf: string): Promise<void> {
  const [r] = (await banco.pool.query(
    `INSERT INTO users (name, username, email, password_hash, active, is_admin)
     VALUES (?, ?, ?, NULL, 1, 0)`,
    [`${PREFIXO} conta`, digitos(cpf), `rev2.${digitos(cpf)}@example.com`],
  )) as unknown as [{ insertId: number }];
  await banco.pool.query(
    `INSERT INTO rh_user_profile (user_id, employee_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id)`,
    [r.insertId, funcionarioId],
  );
}

/** Segura o primeiro pedido `metodo` cujo endereço casa com `alvo`; devolve como respondê-lo. */
async function segurar(page: Page, metodo: string, alvo: RegExp) {
  let preso: Route | null = null;
  let avisar: () => void = () => undefined;
  const chegou = new Promise<void>((r) => (avisar = r));
  await page.route(alvo, async (route) => {
    if (route.request().method() !== metodo || preso) return route.continue();
    preso = route;
    avisar();
  });
  return {
    chegou,
    responder: (corpo: unknown) =>
      preso!.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) }),
  };
}

test.beforeAll(limpar);
test.afterAll(async () => {
  try {
    await limpar();
  } finally {
    await banco.encerrar();
  }
});

test('web2-01: a palavra digitada no reenvio não passa de um escopo para o outro', async ({ page }) => {
  const vigia = vigiar(page);
  const id = await funcionario('Reenvio escopo', CPF.reenvio);
  await contaSemSenha(id, CPF.reenvio);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh/acessos/reenvio');
  const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
  const campo = form.getByLabel(/Para redefinir a senha de/);
  await expect(campo).toBeVisible();
  await campo.fill('REENVIAR');
  await expect(campo).toHaveValue('REENVIAR');

  await page.getByRole('link', { name: 'Todas as contas de funcionários ativos' }).click();
  await expect(page).toHaveURL(/escopo=todos/);
  await expect(campo).toBeVisible();
  await expect(campo).toHaveValue('');

  await campo.fill('REENVIAR');
  await page.getByRole('link', { name: /Senha no formato antigo ou sem senha/ }).click();
  await expect(page).toHaveURL(/\/acessos\/reenvio$/);
  await expect(campo).toBeVisible();
  await expect(campo).toHaveValue('');
  vigia.conferir();
});

test('web2-03: o reenvio mostra que está redefinindo e trava o formulário até a resposta', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const id = await funcionario('Reenvio progresso', CPF.progresso);
  await contaSemSenha(id, CPF.progresso);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh/acessos/reenvio');
  const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
  const campo = form.getByLabel(/Para redefinir a senha de/);
  await campo.fill('REENVIAR');
  const pedido = await segurar(page, 'POST', /\/app\/api\/rh\/config\/acessos\/reenvio$/);
  await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
  await pedido.chegou;
  // Enquanto o servidor trabalha: o botão diz o que está fazendo, o formulário
  // fica ocupado e o aviso pede para não fechar a página.
  const botao = form.getByRole('button', { name: /Redefinindo \d+ conta\(s\)/ });
  await expect(botao).toBeVisible();
  await expect(botao).toBeDisabled();
  await expect(botao).toHaveAttribute('aria-busy', 'true');
  await expect(form).toHaveAttribute('aria-busy', 'true');
  await expect(form.getByRole('status')).toContainText('não feche esta página');
  await expect(campo).toHaveAttribute('readonly', '');
  await expect(page.getByRole('link', { name: 'Todas as contas de funcionários ativos' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await pedido.responder({ redefinidas: 1, fora: 0, propriaConta: false, mensagem: 'E2E rev2: simulado.' });
  await expect(page).toHaveURL(/\/app\/admin\/rh\/acessos$/);
  await expect(page.getByText('E2E rev2: simulado.')).toBeVisible();
  vigia.conferir();
});

test('web2-03: "criar para todos" mostra o progresso enquanto o servidor cria as contas', async ({
  page,
}) => {
  const vigia = vigiar(page);
  page.on('dialog', (d) => void d.accept());
  // Garante ao menos um ativo sem login (o botão só aparece com alguém sem acesso).
  await funcionario('Sem login', CPF.criarTodos);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh/acessos');
  const pedido = await segurar(page, 'POST', /\/app\/api\/rh\/config\/acessos\/criar-todos$/);
  await page.getByRole('button', { name: /Criar acessos padrão para todos sem login/ }).click();
  await pedido.chegou;
  const botao = page.getByRole('button', { name: /Criando \d+ acesso\(s\)/ });
  await expect(botao).toBeVisible();
  await expect(botao).toBeDisabled();
  await expect(botao).toHaveAttribute('aria-busy', 'true');
  const aviso = page.getByRole('status').filter({ hasText: 'Criando os acessos' });
  await expect(aviso).toContainText('não feche esta página');
  await pedido.responder({
    mensagem: 'E2E rev2: criação simulada.',
    resultado: { criados: 0, vinculados: 0, falhas: 0, mensagens: [] },
  });
  await expect(page.getByText('E2E rev2: criação simulada.')).toBeVisible();
  await expect(aviso).toHaveCount(0);
  vigia.conferir();
});

test('web2-02: os painéis das abas existem (hidden) e o texto digitado sobrevive à troca de aba', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const id = await funcionario('Abas', CPF.abas);
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/funcionarios/${id}`);
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
  const abas = page.getByRole('tablist', { name: 'Seções da ficha' }).getByRole('tab');
  const n = await abas.count();
  expect(n).toBeGreaterThan(5);
  for (let i = 0; i < n; i++) {
    const alvo = await abas.nth(i).getAttribute('aria-controls');
    const painel = page.locator(`[role="tabpanel"][id="${alvo}"]`);
    await expect(painel, `painel da aba ${i}`).toHaveCount(1);
    const selecionada = (await abas.nth(i).getAttribute('aria-selected')) === 'true';
    if (selecionada) await expect(painel).not.toHaveAttribute('hidden', /.*/);
    else await expect(painel).toHaveAttribute('hidden', /.*/);
  }
  const aba = (rotulo: string) =>
    page
      .getByRole('tablist', { name: 'Seções da ficha' })
      .getByRole('tab', { name: new RegExp(`^${rotulo}`) });
  await aba('Pontuação').click();
  const motivo = page.getByRole('form', { name: 'Lançar pontos' }).getByLabel('Motivo');
  await motivo.fill('Justificativa em andamento (e2e)');
  await aba('Elogios').click();
  await expect(motivo).toBeHidden();
  await aba('Pontuação').click();
  await expect(motivo).toHaveValue('Justificativa em andamento (e2e)');
  vigia.conferir();
});

test('web2-04: dois cliques em "Excluir Funcionário" mandam um DELETE só', async ({ page }) => {
  const vigia = vigiar(page);
  page.on('dialog', (d) => void d.accept());
  const id = await funcionario('Excluir duplo', CPF.excluir);
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/funcionarios/${id}`);
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
  const presos: Route[] = [];
  await page.route(new RegExp(`/app/api/rh/funcionarios/${id}$`), async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue();
    presos.push(route);
  });
  // Correção das correções (achado na rodada final): depois do DELETE, nada
  // da ficha apagada pode ser pedido de novo (a ficha, as contas livres do
  // acesso, as abas). Com o processador lento (a máquina cheia da rodada), o
  // desenho da ficha ainda na tela refazia a consulta das contas livres, já
  // sem cache, e o servidor respondia 404.
  let apagado = false;
  const depois: string[] = [];
  const doApagado = new RegExp(`/app/api/rh/funcionarios/${id}(?:[/?]|$)`);
  page.on('response', (res) => {
    if (res.request().method() === 'DELETE' && doApagado.test(res.url())) apagado = true;
  });
  page.on('request', (req) => {
    if (apagado && req.method() === 'GET' && doApagado.test(req.url())) depois.push(req.url());
  });
  await page.getByRole('button', { name: /Excluir Funcionário/ }).dblclick();
  await expect.poll(() => presos.length).toBe(1);
  // Um segundo pedido chegaria logo depois do primeiro; espera um pouco antes de soltar.
  await page.waitForTimeout(800);
  expect(presos).toHaveLength(1);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
  await presos[0]!.continue();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios$/);
  await expect(page.getByRole('heading', { name: 'Funcionários', level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(depois, 'pedidos da ficha apagada depois do DELETE').toEqual([]);
  expect(await consulta('SELECT id FROM rh_employees WHERE id = ?', [id])).toHaveLength(0);
  vigia.conferir();
});

test('web2-05: a impressão em 390 px com e-mail de 70 caracteres e Observações sem espaço não rola de lado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const email = `funcionaria.${'n'.repeat(46)}@example.com`;
  expect(email).toHaveLength(70);
  // Correção das correções (web2-05): uma URL colada nas Observações — texto
  // livre sem espaço, num <p>, fora da tabela.
  const notas = `https://intranet.example.com/rh/${'a1b2c3d4'.repeat(18)}${'z'.repeat(5)}`;
  expect(notas).toHaveLength(181);
  expect(notas).not.toMatch(/\s/);
  const id = await funcionario('Impressão estreita', CPF.impressao, { email, notas });
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/funcionarios/${id}/impressao`);
  await expect(page.getByRole('heading', { name: 'Dados Pessoais' })).toBeVisible();
  await expect(page.locator('body')).toContainText(email);
  await expect(page.getByRole('heading', { name: 'Observações' })).toBeVisible();
  await expect(page.locator('.rh-impressao .rh-texto-livre')).toHaveText(notas);
  for (const midia of ['screen', 'print'] as const) {
    await page.emulateMedia({ media: midia });
    await semRolagemHorizontal(page);
    // Nenhum bloco da folha (célula, parágrafo, título, seção) com conteúdo
    // mais largo que ele: o texto sem espaço quebra onde estiver.
    const estouro = await page
      .locator('.rh-impressao .sheet :is(td, th, p, h1, h2, section, div)')
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth - el.clientWidth > 1)
          .map((el) => `${el.tagName}.${el.className}:${el.scrollWidth}>${el.clientWidth}`),
      );
    expect(estouro, `blocos que estouram (${midia})`).toEqual([]);
  }
  vigia.conferir();
});

test('XR39 (carga2-01): a aba mostra os primeiros, o selo conta todos, "Mostrar mais" traz o resto; a impressão avisa o corte', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  const id = await funcionario('Muitos documentos', CPF.mais);
  await banco.pool.query(
    `INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path)
     SELECT ?, 'RG', CONCAT('Documento e2e ', i), CONCAT('e2e-rev2-', i, '.pdf')
       FROM (WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 505) SELECT i FROM s) AS n`,
    [id],
  );
  // Atestados também paginam (o "Mostrar mais" faltava nessa aba).
  await banco.pool.query(
    `INSERT INTO rh_medical_certificates (employee_id, issue_date, days)
     SELECT ?, DATE_SUB(CURDATE(), INTERVAL i DAY), 1
       FROM (WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 101) SELECT i FROM s) AS n`,
    [id],
  );
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/funcionarios/${id}`);
  const atestados = page
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Atestados/ });
  await atestados.click();
  const painelAtestados = page.locator(
    `[role="tabpanel"][id="${await atestados.getAttribute('aria-controls')}"]`,
  );
  await expect(painelAtestados.getByText('Mostrando 100 de 101.')).toBeVisible();
  await painelAtestados.getByRole('button', { name: 'Mostrar mais' }).click();
  await expect(painelAtestados.locator('tbody tr')).toHaveCount(101);
  const aba = page
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Documentos/ });
  await expect(aba.locator('.badge')).toHaveText('505');
  await aba.click();
  const painel = page.locator(`[role="tabpanel"][id="${await aba.getAttribute('aria-controls')}"]`);
  await expect(painel.getByText('Mostrando 100 de 505.')).toBeVisible();
  await expect(painel.locator('tbody tr')).toHaveCount(100);
  await painel.getByRole('button', { name: 'Mostrar mais' }).click();
  await expect(painel.getByText('Mostrando 200 de 505.')).toBeVisible();
  await expect(painel.locator('tbody tr')).toHaveCount(200);

  await page.goto(`/app/rh/funcionarios/${id}/impressao`);
  await expect(page.getByRole('heading', { name: 'Documentos da Ficha' })).toBeVisible();
  await expect(page.locator('.nota-parcial')).toContainText('Mostrando 500 de 505 registros');
  vigia.conferir();
});

test('XR31: no anonimizado não aparece botão nem formulário que grave na ficha', async ({ page }) => {
  const vigia = vigiar(page);
  const id = await funcionario('Anonimizado', CPF.anonimo, { status: 'desligado', anonimizado: true });
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/funcionarios/${id}`);
  await expect(page.getByText(/Registro anonimizado em/)).toBeVisible();
  // Todos os painéis estão no documento (web2-02): a busca vale também para as abas de fora.
  await expect(
    page
      .locator('main')
      .locator('a, button')
      .filter({ hasText: /^\s*Editar\s*$/ }),
  ).toHaveCount(0);
  for (const texto of [
    'Anonimizar (LGPD)',
    'Enviar Documento',
    'Novo Atestado',
    'Lançar alteração salarial',
    'Novo treinamento',
    'Registrar entrega de EPI',
  ]) {
    await expect(page.locator('main').locator('a, button', { hasText: texto }), texto).toHaveCount(0);
  }
  await expect(page.locator('form[aria-label="Lançar pontos"]')).toHaveCount(0);
  await expect(
    page.locator('main form').filter({ has: page.locator('button', { hasText: 'Registrar' }) }),
  ).toHaveCount(0);
  vigia.conferir();
});
