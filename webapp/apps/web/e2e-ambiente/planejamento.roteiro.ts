/**
 * Planejamento — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-planejamento.md, os mesmos códigos PLAN-01 a PLAN-18
 * de docs/roteiro-de-testes/planejamento.md), executado PASSO A PASSO no
 * ambiente de testes: as contas teste.planejamento, teste.qualidade e
 * teste.semacesso e os dados fictícios do `scripts/ambiente-testes.php`
 * (o plano "Plano de ação — Acreditação (exemplo)" com o progresso velho de
 * 30%, o quadro "Melhorias da TI (exemplo)" e o fluxograma "Fluxo de abertura
 * de chamado (exemplo)"), num banco recém-zerado. Os casos rodam na ordem do
 * roteiro e mudam os dados como os testadores mudariam (PLAN-04 a PLAN-08 no
 * mesmo plano, PLAN-12 no plano do PLAN-10). Só HTTP: nenhuma leitura direta
 * do banco, para o mesmo arquivo servir no VPS de testes.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.planejamento' | 'teste.qualidade' | 'teste.semacesso';

const PLANO = 'Plano de ação — Acreditação (exemplo)';
const OBJETIVO = 'Obter a acreditação (exemplo)';
const TREINAR = 'Treinar as equipes na NR-32';
const AUDITORIA = 'Auditoria interna de teste';
const QUADRO = 'Melhorias da TI (exemplo)';
const FLUXO = 'Fluxo de abertura de chamado (exemplo)';

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somarDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
const ANO_QUE_VEM = Number(hoje().slice(0, 4)) + 1;

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

async function abrir(browser: Browser, conta: Conta, largura?: number): Promise<Page> {
  const contexto = await browser.newContext(
    largura
      ? { viewport: { width: largura, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
      : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

const progresso = (page: Page): Locator => page.locator('[data-teste="progresso-do-plano"]');
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Planejamento' });
const aviso = (page: Page, texto: string | RegExp): Locator =>
  page
    .locator('.portal-avisos .alert, [data-teste="aviso-de-canto"], .alert')
    .filter({ hasText: texto })
    .first();

/** O que a API do Painel devolve (os números dos cartões). */
async function contagens(page: Page): Promise<Record<string, number>> {
  const r = await page.request.get('/app/api/planejamento/painel');
  expect(r.status()).toBe(200);
  return ((await r.json()) as { contagens: Record<string, number> }).contagens;
}

async function abrirPlano(page: Page, titulo = PLANO): Promise<void> {
  await page.goto('/app/planejamento/planos?status=todos');
  await page.getByRole('link', { name: titulo, exact: true }).click();
  await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
}

async function editarItem(
  page: Page,
  titulo: string,
  mudar: (form: Locator) => Promise<unknown>,
): Promise<void> {
  await page.getByRole('button', { name: `Editar: ${titulo}`, exact: true }).click();
  const form = page.getByRole('form', { name: `Editar item: ${titulo}`, exact: true });
  await expect(form).toBeVisible();
  await mudar(form);
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form).toHaveCount(0);
}

async function adicionarFilho(page: Page, pai: string, tipo: string, titulo: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^Adicionar \\S+ em: ${escapar(pai)}$`) }).click();
  await page.getByLabel('Tipo do novo item').selectOption({ label: tipo });
  const novo = page.getByLabel('Título do novo item (o quê)');
  await novo.fill(titulo);
  await novo.press('Enter');
  await expect(page.getByText(titulo, { exact: true })).toBeVisible();
}

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test.describe.configure({ mode: 'serial' });

test.describe('Planejamento — roteiro dos testadores no app', () => {
  let page: Page;
  let planoTeste = '';
  test.beforeAll(async ({ browser }) => {
    page = await abrir(browser, 'teste.planejamento');
  });
  test.afterAll(async () => {
    await page.context().close();
  });

  test('PLAN-01 · Abrir o módulo (Painel de planejamento)', async () => {
    await page.goto('/app/');
    await page
      .getByRole('link', { name: /Planejamento/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/app\/planejamento$/);
    await expect(page.getByRole('heading', { name: 'Painel de planejamento' })).toBeVisible();
    for (const b of ['Novo plano', 'Novo quadro', 'Novo diagrama'])
      await expect(page.getByRole('link', { name: b }).first()).toBeVisible();
    for (const r of ['Planos ativos', 'Ações atrasadas', 'Quadros ativos', 'Diagramas'])
      await expect(page.getByText(r, { exact: true }).first()).toBeVisible();
    expect(await contagens(page)).toMatchObject({
      planosAtivos: 1,
      acoesAtrasadas: 0,
      quadros: 1,
      diagramas: 1,
    });
    await expect(page.getByText(TREINAR).first()).toBeVisible();
    await expect(page.getByText(AUDITORIA).first()).toBeVisible();
    for (const item of ['Painel', 'Planos de trabalho', 'Quadros', 'Fluxogramas e diagramas', 'Modelos'])
      await expect(menu(page).getByRole('link', { name: item, exact: true })).toBeVisible();
  });

  test('PLAN-02 · Abrir o plano de exemplo', async () => {
    await menu(page).getByRole('link', { name: 'Planos de trabalho', exact: true }).click();
    const linha = page.getByRole('row').filter({ hasText: PLANO });
    await expect(linha.getByRole('link', { name: /Imprimir/ })).toBeVisible();
    await expect(linha.getByRole('link', { name: /Editar/ })).toBeVisible();
    await expect(linha.getByRole('button', { name: /Excluir/ })).toBeVisible();
    await linha.getByRole('link', { name: PLANO, exact: true }).click();
    await expect(page.getByText('Plano de trabalho', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Ativo', { exact: true }).first()).toBeVisible();
    for (const l of [
      'Imprimir / PDF',
      'Quadro deste plano',
      'Diagrama deste plano',
      'Editar dados',
      'Voltar',
    ])
      await expect(page.getByRole('link', { name: l }).first()).toBeVisible();
    for (const b of ['Arquivar', 'Marcar plano como concluído'])
      await expect(page.getByRole('button', { name: b })).toBeVisible();
    await expect(progresso(page)).toContainText('30%');
    for (const a of ['Árvore de itens', 'Tabela 5W2H', 'Gantt'])
      await expect(page.getByRole('tab', { name: new RegExp(a) })).toBeVisible();
  });

  test('PLAN-03 · Árvore, tabela 5W2H e Gantt', async () => {
    await page.getByRole('button', { name: 'Recolher', exact: true }).click();
    await expect(page.getByText(TREINAR, { exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Expandir', exact: true }).click();
    for (const t of ['Revisar os POPs da enfermagem', TREINAR, AUDITORIA])
      await expect(page.getByText(t, { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /Tabela 5W2H/ }).click();
    const tabela = page.getByRole('tabpanel');
    for (const c of [
      'O quê',
      'Por quê',
      'Onde',
      'Quando',
      'Quem',
      'Como',
      'Quanto',
      'Prior.',
      'Status',
      'Progresso',
    ])
      await expect(tabela.getByRole('columnheader', { name: c, exact: true })).toBeVisible();
    for (const s of ['Concluído', 'Em andamento', 'Pendente']) await expect(tabela).toContainText(s);
    await page.getByRole('tab', { name: /Gantt/ }).click();
    const gantt = page.getByRole('tabpanel');
    await expect(gantt).toContainText('Cronograma');
    await expect(gantt.locator('[title="Hoje"]')).toHaveCount(1);
    await expect(gantt).toContainText(TREINAR);
    await page.getByRole('tab', { name: /Árvore de itens/ }).click();
  });

  test('PLAN-04 · O progresso é recalculado ao editar um item', async () => {
    await expect(progresso(page)).toContainText('30%');
    await editarItem(page, TREINAR, async () => undefined);
    await expect(progresso(page)).toContainText('50%');
  });

  test('PLAN-05 · Objetivo concluído: as ações dentro dele valem 100% ★', async () => {
    await editarItem(page, OBJETIVO, (f) => f.getByLabel('Status').selectOption({ label: 'Concluído' }));
    await expect(progresso(page)).toContainText('100%');
    await editarItem(page, OBJETIVO, (f) => f.getByLabel('Status').selectOption({ label: 'Em andamento' }));
    await expect(progresso(page)).toContainText('50%');
  });

  test('PLAN-06 · Objetivo cancelado sai da conta ★', async () => {
    await page.getByRole('button', { name: 'Novo objetivo' }).click();
    const novo = page.getByLabel('Título do novo item (o quê)');
    await novo.fill('Objetivo cancelado (teste)');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.getByText('Objetivo cancelado (teste)', { exact: true })).toBeVisible();
    await adicionarFilho(page, 'Objetivo cancelado (teste)', 'Ação', 'Ação a 80% (teste)');
    await editarItem(page, 'Ação a 80% (teste)', async (f) => {
      await f.getByLabel('Status').selectOption({ label: 'Em andamento' });
      await f.getByLabel(/^Progresso/).fill('80');
    });
    await expect(progresso(page)).toContainText('58%');
    await editarItem(page, 'Objetivo cancelado (teste)', (f) =>
      f.getByLabel('Status').selectOption({ label: 'Cancelado' }),
    );
    await expect(progresso(page)).toContainText('50%');
  });

  test('PLAN-07 · Ação dentro de outra ação conta uma vez só ★', async () => {
    await adicionarFilho(page, TREINAR, 'Ação', 'Subação (teste)');
    await editarItem(page, 'Subação (teste)', async (f) => {
      await f.getByLabel('Status').selectOption({ label: 'Concluído' });
      await f.getByLabel(/^Progresso/).fill('100');
    });
    await expect(progresso(page)).toContainText('67%');
    const confirmou = new Promise<void>((ok) =>
      page.once('dialog', (d) => {
        void d.accept();
        ok();
      }),
    );
    await page.getByRole('button', { name: 'Excluir: Subação (teste)', exact: true }).click();
    await confirmou;
    await expect(page.getByText('Subação (teste)', { exact: true })).toHaveCount(0);
    await expect(progresso(page)).toContainText('67%');
    await editarItem(page, TREINAR, (f) => f.getByLabel(/^Progresso/).fill('50'));
    await expect(progresso(page)).toContainText('50%');
  });

  test('PLAN-08 · Adicionar, mover, concluir e excluir itens', async () => {
    await adicionarFilho(page, OBJETIVO, 'Meta', 'Meta de teste');
    await adicionarFilho(page, 'Meta de teste', 'Ação', 'Ação de teste');
    const prazo = somarDias(hoje(), 10);
    await editarItem(page, 'Ação de teste', async (f) => {
      await f.getByLabel('Por quê (justificativa)').fill('Justificativa fictícia');
      await f.getByLabel('Onde').fill('Sala fictícia');
      await f.getByLabel('Como (passos)').fill('Passo fictício');
      await f.getByLabel('Quanto custa (R$)').fill('150');
      await f.getByLabel('Quem (usuário)').selectOption({ label: 'Teste Planejamento (perfil fictício)' });
      await f.getByLabel('Prazo').fill(prazo);
    });
    await page.reload();
    await page.getByRole('tab', { name: /Tabela 5W2H/ }).click();
    const linha = page.getByRole('tabpanel').getByRole('row').filter({ hasText: 'Ação de teste' });
    await expect(linha).toContainText('R$ 150');
    await expect(linha).toContainText('Sala fictícia');
    await page.getByRole('tab', { name: /Árvore de itens/ }).click();
    await page.getByRole('button', { name: 'Mover para cima: Meta de teste' }).click();
    await page.getByRole('button', { name: 'Mover para baixo: Meta de teste' }).click();
    // a caixa fica desabilitada enquanto grava e mostra o estado do servidor ao voltar
    await expect(page.getByLabel('Marcar concluído: Ação de teste')).toBeEnabled();
    await page.getByLabel('Marcar concluído: Ação de teste').click();
    await expect(page.getByLabel('Marcar concluído: Ação de teste')).toBeChecked();
    const confirmou = new Promise<void>((ok) =>
      page.once('dialog', (d) => {
        void d.accept();
        ok();
      }),
    );
    await page.getByRole('button', { name: 'Excluir: Meta de teste', exact: true }).click();
    await confirmou;
    await expect(page.getByText('Meta de teste', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Ação de teste', { exact: true })).toHaveCount(0);
  });

  test('PLAN-09 · Ação atrasada', async () => {
    await editarItem(page, AUDITORIA, (f) => f.getByLabel('Prazo').fill(somarDias(hoje(), -1)));
    await expect(
      page
        .locator('.text-danger, .plan-atrasado, [data-atrasado]')
        .filter({ hasText: /\d{2}\/\d{2}/ })
        .first(),
    ).toBeVisible();
    await menu(page).getByRole('link', { name: 'Painel', exact: true }).click();
    expect((await contagens(page)).acoesAtrasadas).toBe(1);
    await abrirPlano(page);
    await editarItem(page, AUDITORIA, (f) => f.getByLabel('Prazo').fill(`${ANO_QUE_VEM}-02-28`));
    await page.goto('/app/planejamento');
    expect((await contagens(page)).acoesAtrasadas).toBe(0);
  });

  test('PLAN-10 · Novo plano em branco e a partir de modelo', async () => {
    planoTeste = 'Plano de teste do roteiro';
    await page.getByRole('link', { name: 'Novo plano' }).first().click();
    await page.getByLabel('Título').fill(planoTeste);
    await page.getByLabel('Tipo').selectOption({ label: 'Ciclo PDCA' });
    await page.getByLabel('Status').selectOption({ label: 'Ativo' });
    await page.getByLabel('Início').fill(`${ANO_QUE_VEM}-01-31`);
    await page.getByLabel('Término previsto').fill(`${ANO_QUE_VEM}-01-30`);
    await page.getByRole('button', { name: 'Criar plano' }).click();
    await expect(page.getByText('A data de término deve ser posterior ao início.')).toBeVisible();
    await expect(page).toHaveURL(/\/planos\/novo/);
    await page.getByLabel('Término previsto').fill(`${ANO_QUE_VEM}-07-31`);
    await page.getByRole('button', { name: 'Criar plano' }).click();
    await expect(page).toHaveURL(/\/planos\/\d+$/);
    await expect(aviso(page, 'Plano criado. Adicione os objetivos, metas e ações.')).toBeVisible();
    await page.goto('/app/planejamento/modelos?tipo=plan');
    await page.getByRole('link', { name: 'Usar modelo' }).first().click();
    // o título começa vazio, como no PHP (M/pages/plans.php:278, campo obrigatório): a pessoa digita
    await page.getByLabel('Título').fill('Plano do modelo (teste)');
    await page.getByRole('button', { name: 'Criar plano' }).click();
    await expect(page).toHaveURL(/\/planos\/\d+$/);
    await expect(aviso(page, /Plano criado a partir do modelo ".+"\./)).toBeVisible();
    await expect(
      page
        .getByRole('list', { name: /Itens do plano/ })
        .getByRole('listitem')
        .first(),
    ).toBeVisible();
  });

  test('PLAN-11 · Imprimir o plano "Com capa" ★', async () => {
    await abrirPlano(page);
    const [papel] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByRole('link', { name: 'Imprimir / PDF' }).click(),
    ]);
    const barra = papel.getByRole('toolbar', { name: 'Ações do documento' });
    const folha = papel.frameLocator('iframe.papel-quadro');
    await expect(folha.getByText(PLANO, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await barra.getByRole('link', { name: 'Com capa' }).click();
    await expect(papel).toHaveURL(/capa=1/);
    const capa = folha.locator('.sheet-cover').first();
    await expect(capa).toContainText(PLANO);
    // a posição da capa (R68) é conferida pelos diferenciais do papel do núcleo
    await barra.getByRole('link', { name: 'Sem capa' }).click();
    await expect(folha.locator('.sheet-cover')).toHaveCount(0);
    await papel.close();
  });

  test('PLAN-12 · Concluir, arquivar e desarquivar o plano', async () => {
    await abrirPlano(page, planoTeste);
    await page.getByRole('button', { name: 'Marcar plano como concluído' }).click();
    await expect(aviso(page, 'Status alterado para "Concluído".')).toBeVisible();
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Arquivar' }).click();
    await expect(aviso(page, 'Plano arquivado.')).toBeVisible();
    await page.goto(page.url().replace(/(\/planos\/\d+).*$/, '$1/editar'));
    await expect(page.getByText('Plano arquivado: desarquive para editar.')).toBeVisible();
    await abrirPlano(page, planoTeste);
    await page.getByRole('button', { name: 'Desarquivar' }).click();
    await expect(aviso(page, 'Plano desarquivado (status: Ativo).')).toBeVisible();
  });

  test('PLAN-13 · Quadro kanban: cartões e colunas', async () => {
    await menu(page).getByRole('link', { name: 'Quadros', exact: true }).click();
    await page.getByRole('link', { name: QUADRO, exact: true }).click();
    await page.getByRole('button', { name: 'Novo cartão na coluna A fazer' }).click();
    const janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('Cartão de teste');
    await janela.getByLabel('Prioridade').selectOption({ label: 'Alta' });
    await janela.getByLabel('Prazo').fill(`${ANO_QUE_VEM}-01-31`);
    await janela.getByLabel('melhoria', { exact: true }).check();
    const item = janela.getByLabel('Novo item da checklist');
    await item.fill('Item fictício');
    await item.press('Enter');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    const aFazer = page.getByRole('region', { name: 'Coluna A fazer' });
    const cartao = aFazer.getByRole('button', { name: /^Cartão de teste/ });
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText('31/01');
    await expect(cartao).toContainText('melhoria');
    const andamento = page.getByRole('region', { name: 'Coluna Em andamento' });
    const concluido = page.getByRole('region', { name: 'Coluna Concluído' });
    await cartao.dragTo(andamento.locator('.plan-col-cards'));
    await expect(andamento.getByRole('button', { name: /^Cartão de teste/ })).toBeVisible();
    await andamento
      .getByRole('button', { name: /^Cartão de teste/ })
      .dragTo(concluido.locator('.plan-col-cards'));
    await expect(concluido.getByRole('button', { name: /^Cartão de teste/ })).toBeVisible();
    await concluido.getByRole('button', { name: /^Cartão de teste/ }).click();
    await page.getByLabel('Escreva um comentário…').fill('Comentário fictício do roteiro');
    await page.getByRole('button', { name: 'Comentar' }).click();
    await expect(page.getByRole('dialog')).toContainText('Comentário fictício do roteiro');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Nova coluna' }).click();
    const nova = page.getByRole('dialog', { name: 'Nova coluna' });
    await nova.getByLabel('Nome *').fill('Aguardando');
    await nova.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('region', { name: 'Coluna Aguardando' })).toBeVisible();
    const ordemAntes = await page
      .getByRole('region', { name: /^Coluna / })
      .evaluateAll((r) => r.map((e) => e.getAttribute('aria-label')));
    await page.getByRole('button', { name: 'Editar coluna Aguardando' }).click();
    const col = page.getByRole('dialog', { name: 'Coluna: Aguardando' });
    await col.getByRole('button', { name: 'Mover para a esquerda' }).click();
    await col.getByRole('button', { name: 'Fechar', exact: true }).last().click();
    await expect
      .poll(() =>
        page
          .getByRole('region', { name: /^Coluna / })
          .evaluateAll((r) => r.map((e) => e.getAttribute('aria-label'))),
      )
      .not.toEqual(ordemAntes);
  });

  test('PLAN-14 · Novo quadro ligado ao plano', async () => {
    await abrirPlano(page);
    await page.getByRole('link', { name: 'Quadro deste plano' }).click();
    await page.getByLabel('Nome *').fill('Quadro do plano (teste)');
    await expect(page.getByLabel('Plano de trabalho vinculado').locator('option:checked')).toContainText(
      PLANO,
    );
    await page.getByRole('button', { name: 'Criar quadro' }).click();
    await expect(page).toHaveURL(/\/quadros\/\d+$/);
    await page
      .getByRole('button', { name: /^Novo cartão na coluna / })
      .first()
      .click();
    const janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('Cartão com ação (teste)');
    const vinculo = janela.getByLabel('Ação do plano vinculada');
    const acao = await vinculo.locator('option', { hasText: TREINAR }).first().getAttribute('value');
    expect(acao).not.toBeNull();
    await vinculo.selectOption(acao);
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: /^Cartão com ação \(teste\)/ }).click();
    await expect(
      page.getByRole('dialog').getByLabel('Ação do plano vinculada').locator('option:checked'),
    ).toContainText(TREINAR);
    await page.keyboard.press('Escape');
  });

  test('PLAN-15 · Fluxograma: editar, salvar e versões', async () => {
    await menu(page).getByRole('link', { name: 'Fluxogramas e diagramas', exact: true }).click();
    await page.getByRole('link', { name: FLUXO, exact: true }).first().click();
    await expect(page).toHaveURL(/\/diagramas\/\d+\/editar$/);
    const id = /diagramas\/(\d+)/.exec(page.url())![1]!;
    const area = page.getByRole('application', { name: 'Área de desenho do diagrama' });
    // O desenho semeado tem nós; espera o editor terminar de carregar antes de contar.
    await expect(page.locator('.pde-svg g.pde-node').first()).toBeVisible();
    const antes = await page.locator('.pde-svg g.pde-node').count();
    await page.getByRole('button', { name: 'Inserir Processo' }).dragTo(area);
    await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(antes + 1);
    // duplo clique longe das alças do canto; o texto vai num campo de várias linhas e
    // Ctrl+Enter confirma (Enter sozinho quebra a linha, como no PHP)
    await page
      .locator('.pde-svg g.pde-node')
      .last()
      .dblclick({ position: { x: 24, y: 14 } });
    await page.locator('textarea.pde-textedit').fill('Etapa de teste');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.pde-svg g.pde-node').last()).toContainText('Etapa de teste');
    const de = page.getByLabel('Conectar de');
    const valor = await de.locator('option', { hasText: 'Etapa de teste' }).first().getAttribute('value');
    expect(valor).not.toBeNull();
    await de.selectOption(valor);
    await page.getByLabel('Conectar para').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Conectar', exact: true }).click();
    await page
      .getByRole('button', { name: /^Salvar/ })
      .first()
      .click();
    await expect(page.locator('[data-teste="aviso-de-canto"]')).toContainText(/Diagrama salvo/);
    await page.getByRole('link', { name: 'Versões' }).click();
    await expect(page).toHaveURL(/\/versoes$/);
    await expect(page.getByText('v2').first()).toBeVisible();
    await expect(page.getByText('Criação').first()).toBeVisible();
    await page.goto(`/app/planejamento/diagramas/${id}`);
    const baixou = page.waitForEvent('download');
    await page.getByRole('button', { name: /PNG/ }).first().click();
    expect((await baixou).suggestedFilename()).toMatch(/\.png$/);
    const [impressao] = await Promise.all([
      page.context().waitForEvent('page'),
      page
        .getByRole('link', { name: /Imprimir/ })
        .first()
        .click(),
    ]);
    await expect(impressao).toHaveURL(/\/imprimir/);
    await impressao.close();
  });

  test('PLAN-16 · Modelos', async () => {
    await menu(page).getByRole('link', { name: 'Modelos', exact: true }).click();
    for (const [filtro, tipo] of [
      ['Plano', 'plan'],
      ['Quadro', 'board'],
      ['Diagrama', 'diagram'],
    ] as const) {
      await page.getByRole('link', { name: filtro, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`tipo=${tipo}`));
      await expect(page.getByRole('link', { name: 'Usar modelo' }).first()).toBeVisible();
    }
    await page.getByRole('link', { name: 'Quadro', exact: true }).click();
    await page
      .getByRole('button', { name: /^Duplicar: / })
      .first()
      .click();
    await expect(aviso(page, 'Modelo duplicado. Ajuste o nome e o conteúdo da cópia.')).toBeVisible();
    await expect(page.getByLabel('Nome *')).toHaveValue(/\(cópia\)$/);
    await page.getByRole('link', { name: 'Voltar' }).click();
    await expect(page.getByRole('article', { name: /\(cópia\)$/ }).first()).toBeVisible();
    await page.getByRole('link', { name: 'Ver desativados' }).click();
    await expect(page).toHaveURL(/inativos=1/);
  });
});

test.describe('Planejamento — não deve acontecer e celular', () => {
  test('PLAN-17 · Não deve acontecer: abrir o Planejamento sem acesso', async ({ browser }) => {
    for (const conta of ['teste.qualidade', 'teste.semacesso'] as const) {
      const page = await abrir(browser, conta);
      await expect(page.getByRole('link', { name: /^Planejamento/ })).toHaveCount(0);
      await page.goto('/app/planejamento/planos');
      await expect(
        page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
      ).toBeVisible();
      const r = await page.request.get('/app/api/planejamento/planos');
      expect(r.status()).toBe(403);
      await page.context().close();
    }
  });

  test('PLAN-18 · Planejamento no celular', async ({ browser }) => {
    const page = await abrir(browser, 'teste.planejamento', 390);
    await page.goto('/app/planejamento');
    const largura = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await largura()).toBeLessThanOrEqual(0);
    // no celular o menu lateral vira um diálogo aberto pelo botão ☰ (Menu do módulo)
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    const lateral = page.getByRole('dialog', { name: 'Menu: Planejamento' });
    await expect(lateral.getByRole('link', { name: 'Planos de trabalho', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lateral).toHaveCount(0);
    await page.goto('/app/planejamento/planos?status=todos');
    await page.getByRole('link', { name: PLANO, exact: true }).click();
    for (const aba of ['Tabela 5W2H', 'Gantt']) {
      await page.getByRole('tab', { name: new RegExp(aba) }).click();
      await expect(page.getByRole('tabpanel')).toContainText(TREINAR);
      expect(await largura()).toBeLessThanOrEqual(0);
    }
    await page.goto('/app/planejamento/quadros');
    await page.getByRole('link', { name: QUADRO, exact: true }).click();
    await page
      .getByRole('region', { name: /^Coluna / })
      .first()
      .getByRole('button')
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await largura()).toBeLessThanOrEqual(0);
    await page.context().close();
  });
});
