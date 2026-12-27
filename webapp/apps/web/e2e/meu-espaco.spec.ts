/**
 * Meu espaço (etapa 8; docs/porte-meu-espaco.md §7): Hoje, agenda, notas e
 * tarefas pela tela, com o gesto da pessoa (digitar, colar, Enter, voltar e
 * reabrir), o menu conforme as permissões (o módulo é de todos; tirar uma
 * página é negar a chave), celular sem rolagem de lado, nada do módulo no
 * cache do service worker nem no localStorage. Contas: e2e_meu_* (cada uma
 * começa vazia; apoio/meu.ts).
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { idDe, limparMeu } from './apoio/meu';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const banco = abrirBanco();
test.beforeAll(async () => limparMeu(banco.pool));
test.afterAll(async () => {
  await limparMeu(banco.pool);
  await banco.encerrar();
});

/** Hoje em São Paulo (o "hoje" do servidor e das telas), AAAA-MM-DD. */
function hojeSp(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
const br = (iso: string) => iso.split('-').reverse().join('/');
const ddmm = (iso: string) => br(iso).slice(0, 5);
/** Dia da semana ISO (1 = segunda … 7 = domingo) de um AAAA-MM-DD. */
const diaDaSemanaIso = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
/** O dia seguinte de um AAAA-MM-DD. */
const somarDia = (iso: string) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const lateral = (page: Page) => page.getByRole('complementary', { name: 'Menu: Meu espaço' });
test('o módulo no topo e no menu com o nome da pessoa; o Hoje; o menu sem o Assistente desligado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const ana = await idDe(banco.pool, 'e2e_meu_ana');
  const hoje = hojeSp();
  await banco.pool.query(
    `INSERT INTO meu_tarefas (user_id, titulo, prazo, prioridade) VALUES (?, 'Relatório atrasado (e2e)', DATE_SUB(?, INTERVAL 2 DAY), 'alta')`,
    [ana, hoje],
  );
  await banco.pool.query(
    `INSERT INTO meu_notas (user_id, titulo, conteudo, cor) VALUES (?, 'Ramais (e2e)', 'UTI: 2201', '#fff8c5')`,
    [ana],
  );
  await entrar(page, 'meuAna');
  // Topo e Início: o Meu espaço com o primeiro nome (MS1).
  const topo = page.getByRole('navigation', { name: 'Módulos' });
  await expect(page.locator('.portal-module-card').filter({ hasText: 'Ana' })).toHaveCount(1);
  await topo.getByRole('link', { name: 'Ana', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/meu$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Bom dia|Boa tarde|Boa noite), Ana\.$/);
  // O menu lateral: o nome do módulo (o manifest do PHP), a ordem do module.php, "Hoje" ativo.
  await expect(lateral(page).locator('.portal-sidebar-brand')).toHaveText('Meu espaço');
  await expect(lateral(page).getByRole('link')).toHaveText([
    'Hoje',
    'Agenda',
    'Tarefas',
    'Notas',
    'Solicitações',
    'Formulários',
    'E-mail',
  ]);
  await expect(lateral(page).getByRole('link', { name: 'Hoje' })).toHaveClass(/active/);
  // Os avisos e os cartões do Hoje (MS10-MS13).
  await expect(page.getByText('tarefa(s) com prazo vencido.')).toBeVisible();
  const tarefas = page.locator('.card').filter({ hasText: 'Próximas tarefas' });
  await expect(tarefas).toContainText('Relatório atrasado (e2e)');
  const notas = page.locator('.card').filter({ hasText: 'Notas recentes' });
  await expect(notas.getByRole('link', { name: /Ramais \(e2e\)/ })).toHaveAttribute('data-cor', '#fff8c5');
  // Teclado: o "Ver" do aviso leva às tarefas. O foco e o Enter numa ação só
  // (locator.press), no link do próprio aviso: com focus() e keyboard.press()
  // separados, o ensaio atrás do Nginx pegou uma vez o Enter sem foco.
  await page
    .locator('.alert-warning')
    .filter({ hasText: 'tarefa(s) com prazo vencido.' })
    .getByRole('link', { name: 'Ver', exact: true })
    .press('Enter');
  await expect(page).toHaveURL(/\/app\/meu\/tarefas$/);
  await expect(lateral(page).getByRole('link', { name: 'Tarefas' })).toHaveClass(/active/);
  // Voltar (o gesto do navegador) devolve o Hoje.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Ana\.$/);
  // Página antiga desconhecida (DMS13) e página do módulo que não existe (MS6).
  await page.goto('/app/meu/escala');
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  // Nada do módulo no localStorage (DMS11).
  const chaves = await page.evaluate(() => Object.keys(localStorage));
  expect(chaves.filter((k) => /meu|nota|tarefa|agenda|assistente/i.test(k))).toEqual([]);
  vigia.conferir();
});

test('agenda: o "+" do dia, plantão que passa da meia-noite, as três vistas, editar e excluir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const hoje = hojeSp();
  await entrar(page, 'meuAna');
  await page.goto('/app/meu/agenda');
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible();
  // O "+" do dia (no PHP aparece ao passar o mouse; no toque fica sempre visível).
  await page.getByRole('link', { name: `Novo compromisso em ${br(hoje)}` }).click();
  await expect(page).toHaveURL(new RegExp(`dia=${hoje}`));
  const titulo = page.getByLabel('Título');
  await expect(titulo).toBeFocused();
  await expect(page.getByLabel('Dia', { exact: true })).toHaveValue(hoje);
  await titulo.pressSequentially('Plantão noturno (e2e)');
  await page.getByLabel('Início').fill('19:00');
  await page.getByLabel('Fim').fill('07:00');
  await page.getByLabel('Local (opcional)').fill('UTI 2');
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(page.getByText('Compromisso criado.')).toBeVisible();
  // O plantão aparece no dia em que começa e no seguinte (passa da meia-noite).
  const chip = page.locator('a.agenda-chip', { hasText: 'Plantão noturno (e2e)' }).first();
  await expect(chip).toContainText('19:00');
  // Semana: o horário que passa da meia-noite (fim no dia seguinte, MS27).
  // Os botões da vista ancoram no mês (ref do dia 1, como o $refAtual do PHP):
  // a semana de hoje vem pelo "Hoje".
  await page.getByRole('link', { name: 'Semana', exact: true }).click();
  await expect(page).toHaveURL(/vista=semana/);
  await page.getByRole('main').getByRole('link', { name: 'Hoje', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`vista=semana&ref=${hoje}`));
  await expect(page.getByText('Plantão noturno (e2e)').first()).toBeVisible();
  // No dia em que começa e no seguinte, com o "+1" do fim no outro dia (agenda.php).
  // A semana vai de segunda a domingo: no domingo o dia seguinte já é a semana
  // que vem, e o plantão aparece uma vez em cada (o teste falhava aos domingos).
  const horario = page.getByText('19:00–07:00 +1 · UTI 2');
  if (diaDaSemanaIso(hoje) === 7) {
    await expect(horario).toHaveCount(1);
    await page.goto(`/app/meu/agenda?vista=semana&ref=${somarDia(hoje)}`);
    await expect(page.getByText('Plantão noturno (e2e)').first()).toBeVisible();
    await expect(horario).toHaveCount(1);
  } else {
    await expect(horario).toHaveCount(2);
  }
  // Ano: os doze meses.
  await page.getByRole('link', { name: 'Ano', exact: true }).click();
  await expect(page).toHaveURL(/vista=ano/);
  await expect(page.locator('.agenda-mini')).toHaveCount(12);
  // Mês de novo; abrir o compromisso pelo chip, mudar e salvar (reabrir).
  await page.getByRole('link', { name: 'Mês', exact: true }).click();
  await page.locator('a.agenda-chip', { hasText: 'Plantão noturno (e2e)' }).first().click();
  await expect(page.getByText('Editar compromisso')).toBeVisible();
  await expect(page.getByLabel('Título')).toHaveValue('Plantão noturno (e2e)');
  await page.getByLabel('Título').fill('Plantão noturno trocado (e2e)');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(
    page.locator('a.agenda-chip', { hasText: 'Plantão noturno trocado (e2e)' }).first(),
  ).toBeVisible();
  // Excluir com a confirmação do navegador.
  await page.locator('a.agenda-chip', { hasText: 'Plantão noturno trocado (e2e)' }).first().click();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Excluir' }).click();
  await expect(page.locator('a.agenda-chip', { hasText: 'Plantão noturno' })).toHaveCount(0);
  vigia.conferir();
});

test('notas: colar texto com quebras e "&", cor, reabrir sem &amp;, fixar, arquivar, restaurar e excluir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'meuAna');
  await page.goto('/app/meu/notas');
  await page.getByLabel('Título (opcional)').pressSequentially('Ramais colados (e2e)');
  // Colar (Ctrl+V) do que a pessoa copiou de outro lugar.
  await page.evaluate((t) => navigator.clipboard.writeText(t), 'UTI 2: 2201\nCentro cirúrgico: 2300 & 2301');
  await page.getByLabel('Conteúdo').focus();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.getByLabel('Conteúdo')).toHaveValue('UTI 2: 2201\nCentro cirúrgico: 2300 & 2301');
  await page.getByLabel('verde').check();
  await page.getByRole('button', { name: 'Adicionar' }).click();
  const cartao = page.getByRole('article', { name: 'Ramais colados (e2e)' });
  await expect(cartao).toHaveAttribute('data-cor', '#dcffe4');
  // As quebras aparecem (pre-wrap) e o "&" fica "&" (correções do legado).
  expect(await cartao.locator('.meu-nota-corpo').innerText()).toBe(
    'UTI 2: 2201\nCentro cirúrgico: 2300 & 2301',
  );
  // Reabrir: o "&" volta como "&", não "&amp;".
  await cartao.getByRole('link', { name: 'Editar nota Ramais colados (e2e)' }).click();
  await expect(page.getByLabel('Conteúdo')).toHaveValue('UTI 2: 2201\nCentro cirúrgico: 2300 & 2301');
  await page.getByLabel('Conteúdo').press('End');
  await page.getByLabel('Conteúdo').pressSequentially('\nRaio-X: 2400');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(cartao.locator('.meu-nota-corpo')).toContainText('Raio-X: 2400');
  // Fixar, arquivar e restaurar.
  await cartao.getByRole('button', { name: 'Fixar Ramais colados (e2e)' }).click();
  await expect(cartao.getByRole('img', { name: 'Fixada' })).toBeVisible();
  await cartao.getByRole('button', { name: 'Arquivar Ramais colados (e2e)' }).click();
  await expect(cartao).toHaveCount(0);
  await page.getByRole('link', { name: /Arquivadas \(1\)/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Notas arquivadas' })).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar Ramais colados (e2e)' }).click();
  await page.getByRole('link', { name: 'Voltar às notas' }).click();
  await expect(cartao).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await cartao.getByRole('button', { name: 'Excluir Ramais colados (e2e)' }).click();
  await expect(cartao).toHaveCount(0);
  vigia.conferir();
});

test('tarefas: Enter no campo cria; concluir, reabrir, editar e excluir', async ({ page }) => {
  const vigia = vigiar(page);
  const hoje = hojeSp();
  await entrar(page, 'meuAna');
  await page.goto('/app/meu/tarefas');
  const campo = page.getByLabel('O que precisa ser feito');
  await expect(campo).toBeFocused();
  await page.getByLabel('Prazo').fill(hoje);
  await page.getByLabel('Prioridade', { exact: true }).selectOption({ label: 'Alta' });
  await campo.pressSequentially('Conferir o carrinho (e2e)');
  await campo.press('Enter');
  const item = page.locator('li', { hasText: 'Conferir o carrinho (e2e)' });
  await expect(item).toContainText(`Hoje · ${ddmm(hoje)}`);
  await expect(item.getByRole('img', { name: 'Prioridade alta' })).toBeVisible();
  await page.getByRole('button', { name: 'Concluir Conferir o carrinho (e2e)' }).click();
  const feitas = page.locator('.card').filter({ hasText: 'Concluídas recentemente' });
  await expect(feitas).toContainText('Conferir o carrinho (e2e)');
  await page.getByRole('button', { name: 'Reabrir Conferir o carrinho (e2e)' }).click();
  await expect(page.getByRole('button', { name: 'Concluir Conferir o carrinho (e2e)' })).toBeVisible();
  await page.getByRole('link', { name: 'Editar Conferir o carrinho (e2e)' }).click();
  await expect(page.getByText('Editar tarefa')).toBeVisible();
  await page.getByLabel('O que precisa ser feito').fill('Conferir o carrinho de parada (e2e)');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(
    page.getByRole('button', { name: 'Concluir Conferir o carrinho de parada (e2e)' }),
  ).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Excluir Conferir o carrinho de parada (e2e)' }).click();
  await expect(page.getByText('Conferir o carrinho de parada (e2e)')).toHaveCount(0);
  vigia.conferir();
});

test('permissões: quem só olha não vê formulário nem E-mail; o servidor recusa; sem nada, sem módulo', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  await entrar(page, 'meuRestrita');
  await page.goto('/app/meu');
  await expect(lateral(page).getByRole('link')).toHaveText([
    'Hoje',
    'Agenda',
    'Tarefas',
    'Notas',
    'Solicitações',
    'Formulários',
  ]);
  await page.goto('/app/meu/notas');
  await expect(page.getByRole('heading', { level: 1, name: 'Notas' })).toBeVisible();
  await expect(page.getByLabel('Conteúdo')).toHaveCount(0);
  await page.goto('/app/meu/agenda');
  await expect(page.getByLabel('Título')).toHaveCount(0);
  await page.goto('/app/meu/solicitacoes');
  await expect(page.getByRole('link', { name: 'Pedir algo a alguém' })).toHaveCount(0);
  await page.goto('/app/meu/email');
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
  for (const [metodo, caminho, corpo] of [
    ['POST', '/meu/notas', { titulo: 'x', conteudo: 'x' }],
    ['POST', '/meu/agenda/eventos', { titulo: 'x', dia: hojeSp() }],
    ['POST', '/meu/tarefas', { titulo: 'x' }],
    ['GET', '/meu/email', undefined],
    ['POST', '/meu/assistente/previa', { funcao: 'tarefas', texto: 'x' }],
  ] as const) {
    const r = await chamarApi(page, metodo, caminho, corpo);
    expect(r.status, caminho).toBe(403);
  }
  vigia.conferir();
  // Sem nenhuma chave do módulo: a porta do módulo (MS3) e nenhum cartão.
  const contexto = await browser.newContext();
  const outra = await contexto.newPage();
  const vigia2 = vigiar(outra);
  vigia2.permitir(/status of 403/);
  await entrar(outra, 'semModulo');
  await expect(outra.locator('.portal-module-card')).toHaveCount(0);
  await outra.goto('/app/meu');
  await expect(
    outra.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
  ).toBeVisible();
  expect((await chamarApi(outra, 'GET', '/meu/hoje')).status).toBe(403);
  vigia2.conferir();
  await contexto.close();
});

test('celular (390 px): as telas sem rolagem de lado; nada de /api no cache do service worker', async ({
  browser,
}) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await entrar(page, 'meuAna');
  for (const caminho of [
    '/app/meu',
    '/app/meu/agenda',
    '/app/meu/agenda?vista=semana',
    '/app/meu/agenda?vista=ano',
    '/app/meu/tarefas',
    '/app/meu/notas',
    '/app/meu/solicitacoes',
    '/app/meu/solicitacoes?nova=1',
    '/app/meu/formularios',
    '/app/meu/formularios?novo=1',
    '/app/meu/email',
  ]) {
    await page.goto(caminho);
    await expect(page.locator('h1').first()).toBeVisible();
    await semRolagemHorizontal(page);
  }
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);
  vigia.conferir();
  await contexto.close();
});
