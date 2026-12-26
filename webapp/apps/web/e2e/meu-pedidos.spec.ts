/**
 * Meu espaço (etapa 8; docs/porte-meu-espaco.md §7): solicitações e
 * formulários entre duas pessoas, cada uma no seu navegador — enviar, o sino
 * de quem recebe, aceitar (vira tarefa), o formulário montado por uma e
 * preenchido pela outra, o congelado depois do primeiro pedido e a
 * contraparte inativa (decisão de 23/12, XMS1). Nenhuma pessoa vê o que é da
 * outra além do pedido.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import type { NomeConta } from './apoio/contas';
import { idDe, limparMeu } from './apoio/meu';
import { chamarApi, entrar, vigiar, type Vigia } from './apoio/telas';

const banco = abrirBanco();
test.beforeAll(async () => limparMeu(banco.pool));
test.afterAll(async () => {
  await limparMeu(banco.pool);
  await banco.encerrar();
});

async function abrir(
  browser: Browser,
  conta: NomeConta,
): Promise<{ page: Page; vigia: Vigia; fechar: () => Promise<void> }> {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await entrar(page, conta);
  return { page, vigia, fechar: () => contexto.close() };
}

test('solicitação: Ana pede, Bia vê no sino, aceita e ganha a tarefa; Ana vê "Aceita"', async ({
  browser,
}) => {
  const ana = await abrir(browser, 'meuAna');
  await ana.page.goto('/app/meu/solicitacoes');
  await ana.page.getByRole('link', { name: 'Pedir algo a alguém' }).click();
  await ana.page.getByLabel('Buscar pessoa por nome ou setor').pressSequentially('Bia Meu');
  await ana.page.getByLabel('Buscar pessoa por nome ou setor').press('Enter');
  // A busca é outra página (o GET do PHP): o formulário recomeça com a lista filtrada.
  await expect(ana.page).toHaveURL(/q=Bia/);
  const para = ana.page.getByLabel('Para quem');
  // Só a pessoa buscada (a lista sem busca tem todo mundo): o formulário já é o da busca.
  await expect(para.locator('option')).toHaveCount(1);
  await expect(para.locator('option', { hasText: 'Bia Meu Espaço (e2e)' })).toHaveCount(1);
  await para.selectOption({ label: 'Bia Meu Espaço (e2e)' });
  await ana.page.getByLabel('O que você precisa').pressSequentially('Trocar o plantão de sábado (e2e)');
  await ana.page.getByLabel('Detalhe (opcional)').fill('Pode trocar comigo?');
  await ana.page.getByLabel('Prioridade').selectOption({ label: 'Alta' });
  await ana.page.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.page.getByText('Solicitação enviada para Bia Meu Espaço (e2e).')).toBeVisible();
  await expect(ana.page).toHaveURL(/aba=enviadas/);
  const enviada = ana.page.locator('.list-group-item', { hasText: 'Trocar o plantão de sábado (e2e)' });
  await expect(enviada).toContainText('Pendente');

  const bia = await abrir(browser, 'meuBia');
  // O aviso no sino de quem recebe (MS16), com o destino no app (MS14).
  await expect(bia.page.getByRole('button', { name: /Notificações: \d+ não lida/ })).toBeVisible({
    timeout: 30_000,
  });
  await bia.page.goto('/app/meu/solicitacoes');
  await expect(bia.page.getByLabel('1 pendente(s)')).toBeVisible();
  await bia.page.locator('a', { hasText: 'Trocar o plantão de sábado (e2e)' }).click();
  await expect(bia.page.getByText('Pode trocar comigo?')).toBeVisible();
  await bia.page.getByLabel('Resposta (opcional)').fill('Combinado.');
  await bia.page.getByRole('button', { name: 'Aceitar (vira tarefa minha)' }).click();
  await expect(bia.page.locator('.badge', { hasText: 'Aceita' }).first()).toBeVisible();
  await bia.page.goto('/app/meu/tarefas');
  await expect(
    bia.page.getByRole('button', { name: 'Concluir Trocar o plantão de sábado (e2e)' }),
  ).toBeVisible();

  await ana.page.reload();
  await expect(
    ana.page.locator('.list-group-item', { hasText: 'Trocar o plantão de sábado (e2e)' }),
  ).toContainText('Aceita');
  // A outra pessoa não alcança o que é só da Ana (a tarefa da Bia não aparece aqui).
  await ana.page.goto('/app/meu/tarefas');
  await expect(ana.page.getByText('Trocar o plantão de sábado (e2e)')).toHaveCount(0);
  ana.vigia.conferir();
  bia.vigia.conferir();
  await ana.fechar();
  await bia.fechar();
});

test('contraparte inativa: o pedido gravado continua com "(inativo)"; pedir a ela é recusado', async ({
  browser,
}) => {
  const anaId = await idDe(banco.pool, 'e2e_meu_ana');
  const biaId = await idDe(banco.pool, 'e2e_meu_bia');
  await banco.pool.query(
    "INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo) VALUES (?, ?, 'Pedido antigo (e2e)')",
    [anaId, biaId],
  );
  await banco.pool.query('UPDATE users SET active = 0 WHERE id = ?', [biaId]);
  try {
    const ana = await abrir(browser, 'meuAna');
    ana.vigia.permitir(/status of 422/);
    await ana.page.goto('/app/meu/solicitacoes?aba=enviadas');
    const item = ana.page.locator('.list-group-item', { hasText: 'Pedido antigo (e2e)' });
    await expect(item).toContainText('Bia Meu Espaço (e2e) (inativo)');
    await item.getByRole('link', { name: 'Pedido antigo (e2e)' }).click();
    await expect(ana.page.getByText('Bia Meu Espaço (e2e) (inativo)').first()).toBeVisible();
    // Ainda dá para cancelar o pedido gravado.
    await expect(ana.page.getByRole('button', { name: 'Cancelar solicitação' })).toBeVisible();
    // A busca não oferece quem está inativo, e o servidor recusa o pedido novo.
    await ana.page.goto('/app/meu/solicitacoes?nova=1&q=Bia%20Meu');
    await expect(ana.page.getByLabel('Para quem').locator('option', { hasText: 'Bia Meu' })).toHaveCount(0);
    const r = await chamarApi(ana.page, 'POST', '/meu/solicitacoes', {
      destinatario_id: String(biaId),
      titulo: 'Pedido novo (e2e)',
      mensagem: '',
      prazo: '',
      prioridade: 'normal',
    });
    expect(r.status).toBe(422);
    expect(r.json).toMatchObject({ mensagem: 'Escolha uma pessoa ativa para receber a solicitação.' });
    ana.vigia.conferir();
    await ana.fechar();
  } finally {
    await banco.pool.query('UPDATE users SET active = 1 WHERE id = ?', [biaId]);
  }
});

test('formulário: Ana monta, Bia preenche e envia, Ana recebe as respostas; depois as perguntas congelam', async ({
  browser,
}) => {
  const ana = await abrir(browser, 'meuAna');
  await ana.page.goto('/app/meu/formularios');
  await ana.page.getByRole('link', { name: 'Novo formulário' }).click();
  await ana.page.getByLabel('Título').pressSequentially('Pedido de material (e2e)');
  await ana.page.getByLabel('Explicação (opcional)').fill('Preencha para pedir material.');
  // O construtor (o componente das pesquisas do RH, DMS9): tipo e "Adicionar".
  const tipo = ana.page.getByLabel('Tipo da nova pergunta');
  const adicionar = ana.page.getByRole('button', { name: 'Adicionar' });
  // A primeira pergunta já vem (texto curto), como a primeira linha do PHP.
  await expect(ana.page.getByLabel('Texto da pergunta 1')).toBeVisible();
  for (const t of ['Número', 'Escolha única', 'Sim / Não', 'Nota de 1 a 5']) {
    await tipo.selectOption({ label: t });
    await adicionar.click();
  }
  await ana.page.getByLabel('Texto da pergunta 1').fill('Item');
  await ana.page.getByLabel('Texto da pergunta 2').fill('Quantidade');
  await ana.page.getByLabel('Texto da pergunta 3').fill('Setor');
  await ana.page.getByLabel('Opções da pergunta 3').fill('UTI\nCentro cirúrgico\nPronto-socorro');
  await ana.page.getByLabel('Texto da pergunta 4').fill('Urgente?');
  await ana.page.getByLabel('Texto da pergunta 5').fill('Satisfação com o último pedido');
  await ana.page
    .locator(
      '#' +
        (await ana.page.getByLabel('Texto da pergunta 1').getAttribute('id'))!.replace(
          '-texto',
          '-obrigatoria',
        ),
    )
    .check();
  await ana.page.getByRole('button', { name: 'Salvar' }).click();
  await expect(ana.page.getByText('Formulário salvo.')).toBeVisible();

  const bia = await abrir(browser, 'meuBia');
  await bia.page.goto('/app/meu/formularios');
  await bia.page.getByRole('link', { name: 'Preencher Pedido de material (e2e)' }).click();
  await expect(bia.page.getByRole('heading', { level: 1, name: 'Pedido de material (e2e)' })).toBeVisible();
  const form = bia.page.getByRole('form', { name: 'Preencher Pedido de material (e2e)' });
  await form.getByRole('textbox', { name: /Item/ }).pressSequentially('Luvas M');
  await form.getByRole('spinbutton').fill('10');
  await form.getByRole('radio', { name: 'UTI' }).check();
  // Sim / Não e a nota são botões (o rádio por baixo do rótulo): o clique é no rótulo.
  await form.locator('label', { hasText: /^\s*Sim\s*$/ }).click();
  await expect(form.getByRole('radio', { name: 'Sim' })).toBeChecked();
  await form.locator('label[title="4 estrela(s)"]').click();
  await expect(form.getByRole('radio', { name: '4 estrela(s)' })).toBeChecked();
  await bia.page.getByRole('button', { name: 'Enviar para Ana Meu Espaço (e2e)' }).click();
  await expect(bia.page).toHaveURL(/aba=enviadas&ver=\d+/);

  await ana.page.goto('/app/meu/solicitacoes');
  await ana.page.locator('a', { hasText: 'Pedido de material (e2e)' }).click();
  const respostas = ana.page.locator('dl');
  await expect(respostas).toContainText('Luvas M');
  await expect(respostas).toContainText('UTI');
  await expect(respostas).toContainText('10');
  // Com um pedido, as perguntas congelam (MS77).
  await ana.page.goto('/app/meu/formularios');
  await ana.page.getByRole('link', { name: 'Editar Pedido de material (e2e)' }).click();
  await expect(
    ana.page.getByText('As perguntas estão travadas: o formulário já gerou solicitações.'),
  ).toBeVisible();
  await expect(ana.page.getByRole('button', { name: 'Adicionar' })).toHaveCount(0);
  // O próprio formulário pelo endereço de preencher: volta à edição com o aviso (MS80; a API responde 409).
  ana.vigia.permitir(/status of 409/);
  const id = new URL(ana.page.url()).searchParams.get('editar');
  await ana.page.goto(`/app/meu/formularios/${id}/responder`);
  await expect(ana.page).toHaveURL(new RegExp(`editar=${id}`));
  ana.vigia.conferir();
  bia.vigia.conferir();
  await ana.fechar();
  await bia.fechar();
});
