/**
 * Comunicados e pesquisas (RH10; docs/porte-rh-parte-c.md RHC26–RHC52,
 * XR210, XR211, XR224), com o mesmo gesto da pessoa:
 *
 * - o RH escreve o comunicado no editor (digitando), publica para um setor,
 *   abre e salva três vezes sem mudar nada (RH-36 do roteiro: o corpo não
 *   muda); a funcionária do setor abre pelo sino, lê na página própria
 *   (DR213) e a leitura conta; o funcionário de outro setor recebe
 *   "Comunicado indisponível.";
 * - o RH cria a pesquisa anônima com os 8 tipos de pergunta, a funcionária
 *   responde pela página própria (as obrigatórias conferidas no navegador),
 *   volta e vê "Você já respondeu"; os resultados mostram as estatísticas;
 * - o item gravado com um setor que foi desativado continua restrito ao
 *   editar (decisão do dono de 23/12/2026; XR210, XR211): o departamento
 *   aparece "(inativo)", o department_id não muda e o público não abre.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrarC, idsRhC, RHC_E2E } from './apoio/rhParteC';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const sufixo = Date.now().toString(36);
const COMUNICADO = `E2E c Comunicado ${sufixo}`;
const PESQUISA = `E2E c Pesquisa ${sufixo}`;
const D = RHC_E2E.departamentos;
let idComunicado = 0;
let idPesquisa = 0;

async function corpoGravado(id: number): Promise<{ html: string; texto: string; dep: number | null }> {
  const banco = abrirBanco();
  try {
    const [l] = (await banco.pool.query(
      'SELECT body_html AS html, body AS texto, department_id AS dep FROM rh_announcements WHERE id = ?',
      [id],
    )) as unknown as [{ html: string; texto: string; dep: number | null }[]];
    return l[0]!;
  } finally {
    await banco.encerrar();
  }
}

async function abrirSino(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Notificações' }).click();
}

test('o RH publica o comunicado para um setor e salva três vezes sem mudar o corpo (RH-36)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/comunicados');
  await page.getByRole('link', { name: /Novo comunicado/ }).click();
  const form = page.getByRole('form', { name: 'Novo Comunicado' });
  await form.getByRole('textbox', { name: /^Título/ }).fill(COMUNICADO);
  await form.getByLabel('Tipo', { exact: true }).selectOption('urgente');
  await form.getByLabel('Resumo').fill('Resumo fictício do comunicado.');
  const corpo = page.getByRole('textbox', { name: 'Corpo do comunicado' });
  await corpo.click();
  // XRI204 (etapa Integrar): a barra do editor com as folhas do Quill e do
  // editor do app mesmo quando o Comunicados é a primeira tela com editor que
  // se abre — as listas de fonte e de tamanho começam por "Padrão" (RH-36 do
  // roteiro) e as opções ficam fechadas até o clique.
  const barra = page.locator('.doc-editor-wrap').filter({ has: corpo }).locator('.ql-toolbar');
  const rotulo = (formato: string) =>
    barra
      .locator(`.ql-picker.ql-${formato} .ql-picker-label`)
      .evaluate((el) => getComputedStyle(el, '::before').content.replace(/^"|"$/g, ''));
  await expect.poll(() => rotulo('size')).toBe('Padrão');
  expect(await rotulo('font')).toBe('Padrão');
  await expect(barra.locator('.ql-picker.ql-size .ql-picker-options')).toBeHidden();
  await expect(barra.getByRole('button', { name: 'Cor do texto', exact: true })).toBeVisible();
  await page.keyboard.type('Primeiro parágrafo do comunicado.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('Segundo em negrito.');
  await form.getByLabel('Departamento-alvo').selectOption({ label: D.comunicacao });
  await expect(form.getByLabel('Publicar agora')).toBeChecked();
  await expect(form.getByLabel('Exibir na Minha Área (portal)')).toBeChecked();
  await form.getByRole('button', { name: 'Salvar comunicado' }).click();
  await expect(
    page.getByText('Comunicado publicado. 1 funcionário(s) notificado(s) no portal.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app\/rh\/comunicados$/);
  const cartao = page.locator('article, .card', { hasText: COMUNICADO }).first();
  await expect(cartao).toContainText('0 leitura(s)');
  await expect(cartao).toContainText(D.comunicacao);

  const banco = abrirBanco();
  try {
    const [l] = (await banco.pool.query('SELECT id FROM rh_announcements WHERE title = ?', [
      COMUNICADO,
    ])) as unknown as [{ id: number }[]];
    idComunicado = l[0]!.id;
  } finally {
    await banco.encerrar();
  }
  const antes = await corpoGravado(idComunicado);
  expect(antes.html).toContain('<strong>Segundo em negrito.</strong>');
  expect(antes.texto).toBe('Primeiro parágrafo do comunicado.\nSegundo em negrito.');

  // RH-36: abrir e salvar três vezes sem mudar o conteúdo.
  for (let i = 0; i < 3; i++) {
    await page.goto(`/app/rh/comunicados/${idComunicado}/editar`);
    const edicao = page.getByRole('form', { name: 'Editar Comunicado' });
    await expect(page.getByRole('textbox', { name: 'Corpo do comunicado' })).toContainText(
      'Segundo em negrito.',
    );
    await edicao.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Comunicado atualizado.')).toBeVisible();
    expect(await corpoGravado(idComunicado)).toEqual(antes);
  }
  vigia.conferir();
});

test('a funcionária do setor abre o comunicado pelo sino e a leitura conta; outro setor não lê', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrarC(page, 'func');
  await abrirSino(page);
  await page
    .getByRole('button', { name: new RegExp(`Comunicado: ${COMUNICADO}`) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/rh/comunicados/${idComunicado}/ler$`));
  await expect(page.getByRole('heading', { name: COMUNICADO })).toBeVisible();
  await expect(page.getByText('Segundo em negrito.')).toBeVisible();
  await expect(page.locator('strong', { hasText: 'Segundo em negrito.' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Voltar aos comunicados/ })).toBeVisible();
  vigia.conferir();

  await page.context().clearCookies();
  await entrarC(page, 'outro');
  await page.goto(`/app/rh/comunicados/${idComunicado}/ler`);
  await expect(page.getByText('Comunicado indisponível.')).toBeVisible();
  await expect(page.getByText('Segundo em negrito.')).toHaveCount(0);

  await page.context().clearCookies();
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/comunicados');
  await expect(page.locator('article, .card', { hasText: COMUNICADO }).first()).toContainText('1 leitura(s)');
});

test('o comunicado gravado com um setor desativado continua restrito ao editar (XR210)', async ({ page }) => {
  const banco = abrirBanco();
  let id: number;
  try {
    const [l] = (await banco.pool.query('SELECT id FROM rh_announcements WHERE title = ?', [
      RHC_E2E.comSetorDesativado.comunicado,
    ])) as unknown as [{ id: number }[]];
    id = l[0]!.id;
  } finally {
    await banco.encerrar();
  }
  const { departamentos } = await (async () => {
    const b = abrirBanco();
    try {
      return await idsRhC(b.pool);
    } finally {
      await b.encerrar();
    }
  })();
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/comunicados/${id}/editar`);
  const form = page.getByRole('form', { name: 'Editar Comunicado' });
  const dep = form.getByLabel('Departamento-alvo');
  await expect(dep.locator('option:checked')).toHaveText(`${D.desativado} (inativo)`);
  await form
    .getByRole('textbox', { name: /^Título/ })
    .fill(`${RHC_E2E.comSetorDesativado.comunicado} editado`);
  await form.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('Comunicado atualizado.')).toBeVisible();
  expect((await corpoGravado(id)).dep).toBe(departamentos.desativado);
  // O público continua restrito ao setor (o PHP abria para todos).
  await page.context().clearCookies();
  await entrarC(page, 'func');
  await page.goto(`/app/rh/comunicados/${id}/ler`);
  await expect(page.getByText('Comunicado indisponível.')).toBeVisible();
  // Devolve o título para a próxima execução achar o item pelo preparo.
  const b = abrirBanco();
  try {
    await b.pool.query('UPDATE rh_announcements SET title = ? WHERE id = ?', [
      RHC_E2E.comSetorDesativado.comunicado,
      id,
    ]);
  } finally {
    await b.encerrar();
  }
});

test('o RH cria a pesquisa anônima com os 8 tipos de pergunta', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/pesquisas/nova');
  const form = page.getByRole('form', { name: 'Nova pesquisa' });
  await form.getByRole('textbox', { name: /^Título/ }).fill(PESQUISA);
  await form.getByLabel('Descrição / instruções').fill('Instruções fictícias da pesquisa.');
  await form.getByLabel('Status', { exact: true }).selectOption('ativa');
  await form.getByLabel('Departamento-alvo').selectOption({ label: D.comunicacao });
  await expect(form.getByLabel('Anônima (respostas sem identificação)')).toBeChecked();
  // A nova começa com uma pergunta de avaliação (RHC40).
  await form.getByLabel('Texto da pergunta 1').fill('Avalie o ambiente');
  const tipos: [string, string][] = [
    ['scale', 'Dê uma nota de 0 a 10'],
    ['yes_no', 'Recomendaria o hospital?'],
    ['choice', 'Turno preferido'],
    ['multiple', 'Benefícios que usa'],
    ['text', 'Comentários'],
    ['number', 'Horas extras no mês'],
    ['date', 'Data da última folga'],
  ];
  for (const [i, [tipo, texto]] of tipos.entries()) {
    await form.getByLabel('Tipo da nova pergunta').selectOption(tipo);
    await form.getByRole('button', { name: 'Adicionar' }).click();
    await form.getByLabel(`Texto da pergunta ${i + 2}`).fill(texto);
  }
  await form.getByLabel('Opções da pergunta 4').fill('Manhã\nTarde\nNoite');
  await form.getByLabel('Opções da pergunta 5').fill('Vale-refeição\nPlano de saúde\nCreche');
  // "Obrigatória" vem desmarcada, como no PHP (V/surveys/form.php): marca todas menos comentários e data.
  for (const n of [1, 2, 3, 4, 5, 7]) {
    await form
      .getByRole('listitem', { name: `Pergunta ${n}` })
      .getByLabel('Obrigatória')
      .check();
  }
  await form.getByRole('button', { name: 'Criar pesquisa' }).click();
  await expect(page.getByText(/^Pesquisa criada com 8 pergunta\(s\)\./)).toBeVisible();
  const banco = abrirBanco();
  try {
    const [l] = (await banco.pool.query('SELECT id FROM rh_surveys WHERE title = ?', [
      PESQUISA,
    ])) as unknown as [{ id: number }[]];
    idPesquisa = l[0]!.id;
    const [q] = (await banco.pool.query(
      'SELECT type, options FROM rh_survey_questions WHERE survey_id = ? ORDER BY sort_order',
      [idPesquisa],
    )) as unknown as [{ type: string; options: unknown }[]];
    expect(q.map((x) => x.type)).toEqual([
      'rating',
      'scale',
      'yes_no',
      'choice',
      'multiple',
      'text',
      'number',
      'date',
    ]);
    const opcoes = q[3]!.options;
    expect(typeof opcoes === 'string' ? JSON.parse(opcoes) : opcoes).toEqual({
      options: ['Manhã', 'Tarde', 'Noite'],
    });
  } finally {
    await banco.encerrar();
  }
  vigia.conferir();
});

test('a funcionária responde pela página própria; as obrigatórias são conferidas antes', async ({ page }) => {
  const vigia = vigiar(page);
  await entrarC(page, 'func');
  await page.goto(`/app/rh/pesquisas/${idPesquisa}/responder`);
  await expect(page.getByRole('heading', { name: PESQUISA })).toBeVisible();
  await expect(
    page.getByText(/Pesquisa anônima: suas respostas não são vinculadas ao seu nome/),
  ).toBeVisible();
  const form = page.getByRole('form', { name: 'Responder pesquisa' });
  // Enviar sem responder: a tela marca as obrigatórias e nada sai.
  await form.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(form.getByText('Esta pergunta é obrigatória.').first()).toBeVisible();
  const grupo = (n: number) => form.getByRole('group', { name: new RegExp(`^${n}\\.`) });
  await grupo(1).getByText('4 estrela(s)').click({ force: true });
  await grupo(2).getByText('7', { exact: true }).click();
  await grupo(3).getByText('Sim', { exact: true }).click();
  await grupo(4).getByLabel('Tarde').check();
  await grupo(5).getByLabel('Plano de saúde').check();
  await grupo(5).getByLabel('Creche').check();
  await grupo(6).getByRole('textbox').fill('Comentário fictício.');
  // O campo é type=number (como o PHP): o navegador em inglês aceita o ponto decimal.
  await grupo(7).getByRole('spinbutton').pressSequentially('12.5');
  await form.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(page.getByText('Resposta registrada. Obrigado por participar!')).toBeVisible();
  // Voltar à página: já respondeu.
  await page.goto(`/app/rh/pesquisas/${idPesquisa}/responder`);
  await expect(page.getByText('Você já respondeu esta pesquisa. Obrigado pela participação!')).toBeVisible();
  vigia.conferir();

  // U4: a resposta anônima sem usuário e com a data fixa da pesquisa; a participação só com o dia.
  const banco = abrirBanco();
  try {
    const [r] = (await banco.pool.query(
      `SELECT r.user_id, TIME(r.created_at) AS hora, r.id FROM rh_survey_responses r
         JOIN rh_survey_questions q ON q.id = r.question_id WHERE q.survey_id = ?`,
      [idPesquisa],
    )) as unknown as [{ user_id: number | null; hora: string; id: number }[]];
    expect(r).toHaveLength(7);
    for (const x of r) {
      expect(x.user_id).toBeNull();
      expect(x.hora).toBe('00:00:00');
      expect(Number(x.id)).toBeLessThanOrEqual(2 ** 40);
    }
    const [p] = (await banco.pool.query(
      'SELECT TIME(completed_at) AS hora FROM rh_survey_participations WHERE survey_id = ?',
      [idPesquisa],
    )) as unknown as [{ hora: string }[]];
    expect(p).toEqual([{ hora: '00:00:00' }]);
  } finally {
    await banco.encerrar();
  }
});

test('os resultados mostram participantes, taxa e as estatísticas de cada tipo', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/pesquisas');
  await page
    .locator('article, .card', { hasText: PESQUISA })
    .first()
    .getByRole('link', { name: /Resultados/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/rh/pesquisas/${idPesquisa}$`));
  await expect(page.getByText('Participantes')).toBeVisible();
  await expect(page.getByText('Taxa de participação')).toBeVisible();
  await expect(page.getByText('Resultados por pergunta')).toBeVisible();
  await expect(page.getByText('Comentário fictício.')).toBeVisible();
  await expect(
    page.getByText('Percentual sobre o total de respondentes (cada um pode marcar várias opções).'),
  ).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
});

test('a pesquisa gravada com um setor desativado continua restrita ao editar (XR211)', async ({ page }) => {
  const b = abrirBanco();
  let id: number;
  let desativado: number;
  try {
    const [l] = (await b.pool.query('SELECT id FROM rh_surveys WHERE title = ?', [
      RHC_E2E.comSetorDesativado.pesquisa,
    ])) as unknown as [{ id: number }[]];
    id = l[0]!.id;
    desativado = (await idsRhC(b.pool)).departamentos.desativado;
  } finally {
    await b.encerrar();
  }
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/pesquisas/${id}/editar`);
  const form = page.getByRole('form', { name: 'Editar pesquisa' });
  await expect(form.getByLabel('Departamento-alvo').locator('option:checked')).toHaveText(
    `${D.desativado} (inativo)`,
  );
  await form.getByLabel('Status', { exact: true }).selectOption('ativa');
  await form.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText(/^Pesquisa atualizada\./)).toBeVisible();
  const b2 = abrirBanco();
  try {
    const [l] = (await b2.pool.query('SELECT department_id AS dep FROM rh_surveys WHERE id = ?', [
      id,
    ])) as unknown as [{ dep: number | null }[]];
    expect(l[0]!.dep).toBe(desativado);
  } finally {
    await b2.encerrar();
  }
  await page.context().clearCookies();
  await entrarC(page, 'func');
  await page.goto(`/app/rh/pesquisas/${id}/responder`);
  await expect(page.getByText('Pesquisa indisponível.')).toBeVisible();
});

test('as telas no celular (390 px) e o contraste da Aparência', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarC(page, 'func');
  await page.goto(`/app/rh/comunicados/${idComunicado}/ler`);
  await expect(page.getByRole('heading', { name: COMUNICADO })).toBeVisible();
  await semRolagemHorizontal(page);
  expect(abaixoDoMinimo(await medirContraste(page, 'main'))).toEqual([]);
  await page.goto(`/app/rh/pesquisas/${idPesquisa}/responder`);
  await expect(page.getByText('Você já respondeu esta pesquisa. Obrigado pela participação!')).toBeVisible();
  await semRolagemHorizontal(page);
  await page.context().clearCookies();
  await entrar(page, 'rhCompleto');
  for (const caminho of ['/app/rh/comunicados', '/app/rh/pesquisas', '/app/rh/comunicados/novo']) {
    await page.goto(caminho);
    await expect(page.locator('main h1').first()).toBeVisible();
    await semRolagemHorizontal(page);
    expect(abaixoDoMinimo(await medirContraste(page, 'main')), caminho).toEqual([]);
  }
});
