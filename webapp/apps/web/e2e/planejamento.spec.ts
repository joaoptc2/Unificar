/**
 * Planejamento na web (docs/porte-planejamento.md §8.3): cada fluxo com o
 * gesto da pessoa — digitar, Enter, clicar, arrastar com o mouse, mover pelo
 * teclado, recarregar, voltar —, com os perfis Gestor, Colaborador e Leitor
 * do module.php e uma conta sem o módulo. Em todos: nenhum erro de console e
 * nenhuma recusa de CSP (vigiar).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import {
  chamarApi,
  entrar,
  impressoes,
  interceptarImpressao,
  semRolagemHorizontal,
  unico,
  vigiar,
} from './apoio/telas';

/** O diálogo nativo (confirm) que a próxima ação abre: aceita e devolve o texto. */
function aceitarProximoDialogo(page: Page): Promise<string> {
  return new Promise((ok) => {
    page.once('dialog', (d) => {
      ok(d.message());
      void d.accept();
    });
  });
}

/** Cria um plano pela tela com objetivo → meta → ação (cada título digitado e confirmado com Enter). */
async function planoComAcao(page: Page, titulo: string, acao: string): Promise<string> {
  await page.goto('/app/planejamento/planos/novo');
  await page.getByLabel('Título').fill(titulo);
  await page.getByRole('button', { name: 'Criar plano' }).click();
  await expect(page).toHaveURL(/\/app\/planejamento\/planos\/\d+$/);
  const id = page.url().match(/planos\/(\d+)/)![1]!;
  const novo = page.getByLabel('Título do novo item (o quê)');
  await page.getByRole('button', { name: 'Novo objetivo' }).click();
  await novo.fill(`${acao} (objetivo)`);
  await novo.press('Enter');
  await page.getByRole('button', { name: `Adicionar meta em: ${acao} (objetivo)` }).click();
  await novo.fill(`${acao} (meta)`);
  await novo.press('Enter');
  await page.getByRole('button', { name: `Adicionar ação em: ${acao} (meta)` }).click();
  await novo.fill(acao);
  await novo.press('Enter');
  await expect(page.getByText(acao, { exact: true })).toBeVisible();
  return id;
}

test.describe('Planejamento', () => {
  test('plano: criar, árvore 5W2H pelo teclado, concluir ação, abas, recarregar e voltar', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    await page.goto('/app/planejamento');
    await expect(page.getByRole('heading', { name: 'Painel de planejamento' })).toBeVisible();
    await page.getByRole('link', { name: 'Novo plano' }).first().click();
    const titulo = unico('Plano');
    await page.getByLabel('Título').fill(titulo);
    await page.getByRole('button', { name: 'Criar plano' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/planos\/\d+$/);
    await expect(page.getByRole('heading', { name: titulo })).toBeVisible();

    // objetivo → meta → ação, cada um digitado e confirmado com Enter
    await page.getByRole('button', { name: 'Novo objetivo' }).click();
    await page.getByLabel('Título do novo item (o quê)').fill('E2E Objetivo');
    await page.getByLabel('Título do novo item (o quê)').press('Enter');
    await expect(page.getByText('E2E Objetivo', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Adicionar meta em: E2E Objetivo' }).click();
    await page.getByLabel('Título do novo item (o quê)').fill('E2E Meta');
    await page.getByLabel('Título do novo item (o quê)').press('Enter');
    await expect(page.getByText('E2E Meta', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Adicionar ação em: E2E Meta' }).click();
    await page.getByLabel('Título do novo item (o quê)').fill('E2E Ação');
    await page.getByLabel('Título do novo item (o quê)').press('Enter');
    await expect(page.getByText('E2E Ação', { exact: true })).toBeVisible();

    // concluir a ação pelo teclado: o progresso do plano vai a 100%
    await page.getByLabel('Marcar concluído: E2E Ação').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('[data-teste="progresso-do-plano"]')).toContainText('100%');

    // abas com as setas (WAI-ARIA)
    await page.getByRole('tab', { name: /Árvore de itens/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: /Tabela 5W2H/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toContainText('E2E Ação');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: /Gantt/ })).toHaveAttribute('aria-selected', 'true');

    // reabrir (recarregar) mantém tudo; voltar leva ao formulário vazio, sem reenviar
    await page.reload();
    await expect(page.getByText('E2E Ação', { exact: true })).toBeVisible();
    await expect(page.locator('[data-teste="progresso-do-plano"]')).toContainText('100%');
    await page.goBack();
    await expect(page).toHaveURL(/\/planos\/novo$/);
    await expect(page.getByLabel('Título')).toHaveValue('');
    await page.goto('/app/planejamento/planos?status=todos');
    await expect(page.getByRole('link', { name: titulo, exact: true })).toHaveCount(1);
    vigia.conferir();
  });

  test('quadro: cartão novo, mover pelo teclado e arrastando, comentário, privacidade e exclusão', async ({
    page,
    browser,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    await page.goto('/app/planejamento/quadros/novo');
    const nome = unico('Quadro');
    await page.getByLabel('Nome *').fill(nome);
    await page.getByLabel('Quadro privado (somente membros, autor e gestores)').check();
    await page.getByRole('button', { name: 'Criar quadro' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/quadros\/\d+$/);
    const endereco = page.url();

    await page.getByRole('button', { name: 'Novo cartão na coluna A fazer' }).click();
    const janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('E2E Cartão');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    const colunaAFazer = page.getByRole('region', { name: 'Coluna A fazer' });
    await expect(colunaAFazer.getByRole('button', { name: /^E2E Cartão/ })).toBeVisible();

    // teclado: seta para a direita leva o cartão à coluna seguinte, com o anúncio
    await colunaAFazer.getByRole('button', { name: /^E2E Cartão/ }).focus();
    await page.keyboard.press('ArrowRight');
    const andamento = page.getByRole('region', { name: 'Coluna Em andamento' });
    await expect(andamento.getByRole('button', { name: /^E2E Cartão/ })).toBeVisible();
    await expect(page.locator('[data-teste="anuncio-do-quadro"]')).toContainText('Em andamento');
    await page.reload();
    await expect(andamento.getByRole('button', { name: /^E2E Cartão/ })).toBeVisible();

    // mouse: arrastar até "Concluído"
    const concluido = page.getByRole('region', { name: 'Coluna Concluído' });
    await andamento.getByRole('button', { name: /^E2E Cartão/ }).dragTo(concluido.locator('.plan-col-cards'));
    await expect(concluido.getByRole('button', { name: /^E2E Cartão/ })).toBeVisible();
    await page.reload();
    await expect(concluido.getByRole('button', { name: /^E2E Cartão/ })).toBeVisible();

    // comentário no cartão (aberto pelo ?cartao= do sino/painel)
    await concluido.getByRole('button', { name: /^E2E Cartão/ }).click();
    await page.getByLabel('Escreva um comentário…').fill('E2E comentário do cartão');
    await page.getByRole('button', { name: 'Comentar' }).click();
    await expect(page.getByRole('dialog')).toContainText('E2E comentário do cartão');
    await page.keyboard.press('Escape');

    // privacidade: outro colaborador não vê o quadro privado
    const outro = await browser.newContext();
    const pagina2 = await outro.newPage();
    const vigia2 = vigiar(pagina2);
    vigia2.permitir(/404/);
    await entrar(pagina2, 'plaColab2');
    await pagina2.goto(endereco);
    await expect(pagina2.getByText(/Quadro não encontrado/)).toBeVisible();
    await pagina2.goto('/app/planejamento/quadros');
    await expect(pagina2.getByRole('link', { name: nome })).toHaveCount(0);
    vigia2.conferir();
    await outro.close();

    // exclusão física, com o resumo do que some
    await page.getByRole('button', { name: 'Excluir quadro' }).click();
    await expect(page.locator('[data-teste="o-que-sera-apagado"]')).toContainText('1');
    await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/quadros$/);
    await expect(page.getByRole('link', { name: nome })).toHaveCount(0);
    vigia.conferir();
  });

  test('janela do cartão: comentário enviado não é rascunho; o que ficou por enviar e o título mudado perguntam antes do Esc', async ({
    page,
  }) => {
    // A Janela do principal (web1-04 da Manutenção) pergunta antes de
    // descartar o que foi digitado; o comentário vai para o servidor no
    // "Comentar" e não pode deixar a janela "suja" depois de enviado.
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    await page.goto('/app/planejamento/quadros/novo');
    await page.getByLabel('Nome *').fill(unico('Quadro rascunho'));
    await page.getByRole('button', { name: 'Criar quadro' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/quadros\/\d+$/);
    await page.getByRole('button', { name: 'Novo cartão na coluna A fazer' }).click();
    const janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('E2E Rascunho');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    const cartao = page
      .getByRole('region', { name: 'Coluna A fazer' })
      .getByRole('button', { name: /^E2E Rascunho/ });
    await expect(cartao).toBeVisible();

    const perguntas: string[] = [];
    let resposta: 'aceitar' | 'recusar' = 'recusar';
    page.on('dialog', (d) => {
      perguntas.push(d.message());
      void (resposta === 'aceitar' ? d.accept() : d.dismiss());
    });

    // Comentário escrito e não enviado: o Esc pergunta e, recusado, o texto fica.
    await cartao.click();
    const campo = janela.getByLabel('Escreva um comentário…');
    await campo.pressSequentially('E2E por enviar');
    await page.keyboard.press('Escape');
    await expect.poll(() => perguntas.length).toBe(1);
    expect(perguntas[0]).toBe('Descartar o que foi digitado nesta janela?');
    await expect(janela).toBeVisible();
    await expect(campo).toHaveValue('E2E por enviar');

    // Enviado ("Comentar"), o campo esvazia e o Esc fecha sem perguntar.
    await janela.getByRole('button', { name: 'Comentar' }).click();
    await expect(janela).toContainText('E2E por enviar');
    await expect(campo).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(janela).toBeHidden();
    expect(perguntas).toHaveLength(1);

    // Título mudado continua sendo rascunho, mesmo com um comentário enviado depois.
    await cartao.click();
    await janela.getByLabel('Título').pressSequentially(' mudado');
    await campo.fill('E2E segundo');
    await janela.getByRole('button', { name: 'Comentar' }).click();
    await expect(campo).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect.poll(() => perguntas.length).toBe(2);
    await expect(janela).toBeVisible();
    await expect(janela.getByLabel('Título')).toHaveValue('E2E Rascunho mudado');
    resposta = 'aceitar';
    await page.keyboard.press('Escape');
    await expect(janela).toBeHidden();
    expect(perguntas).toHaveLength(3);
    await expect(cartao).toBeVisible();
    vigia.conferir();
  });

  test('plano: editar o 5W2H, papel com e sem capa, imprimir e baixar o PDF; o leitor imprime ao abrir', async ({
    page,
    browser,
  }) => {
    const vigia = vigiar(page);
    await interceptarImpressao(page.context());
    await entrar(page, 'plaGestor');
    const titulo = unico('Plano no papel');
    const id = await planoComAcao(page, titulo, 'E2E Ação do papel');

    // editar o 5W2H da ação: onde, como e o prazo, como a pessoa digita
    await page.getByRole('button', { name: 'Editar: E2E Ação do papel', exact: true }).click();
    const form = page.getByRole('form', { name: 'Editar item: E2E Ação do papel', exact: true });
    await form.getByLabel('Onde').fill('E2E Sala de reuniões 3');
    await form.getByLabel('Como (passos)').fill('E2E Reunião semanal\nE2E Ata no mural');
    await form.getByLabel('Prazo').fill('2031-05-20');
    await form.getByRole('button', { name: 'Salvar' }).click();
    await expect(form).toHaveCount(0);
    await page.getByRole('tab', { name: /Tabela 5W2H/ }).click();
    const tabela = page.getByRole('tabpanel');
    await expect(tabela).toContainText('E2E Sala de reuniões 3');
    await expect(tabela).toContainText('20/05/2031');

    // "Imprimir / PDF" abre o papel em outra aba, sem imprimir sozinho
    const [papel] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByRole('link', { name: 'Imprimir / PDF' }).click(),
    ]);
    const vigiaPapel = vigiar(papel);
    const barra = papel.getByRole('toolbar', { name: 'Ações do documento' });
    await expect(barra).toContainText(titulo);
    const folha = papel.frameLocator('iframe.papel-quadro');
    // o papel pagina o conteúdo (como nos Documentos): só a cópia visível conta
    await expect(folha.getByText(titulo, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(folha.getByText('E2E Sala de reuniões 3').filter({ visible: true }).first()).toBeVisible();
    await papel.waitForTimeout(600);
    expect(await impressoes(papel)).toEqual([]);
    await barra.getByRole('button', { name: 'Salvar em PDF / Imprimir' }).click();
    expect(await impressoes(papel)).toHaveLength(1);

    // com capa: a capa padrão com o título; sem capa de novo
    await barra.getByRole('link', { name: 'Com capa' }).click();
    await expect(papel).toHaveURL(/\/papel\?capa=1$/);
    await expect(folha.locator('.sheet-cover')).toHaveCount(1);
    await expect(folha.locator('.sheet-cover')).toContainText(titulo);
    await barra.getByRole('link', { name: 'Sem capa' }).click();
    await expect(papel).toHaveURL(new RegExp(`/planos/${id}/papel$`));
    await expect(folha.locator('.sheet-cover')).toHaveCount(0);

    // o PDF do servidor
    const baixou = papel.waitForEvent('download');
    await barra.getByRole('button', { name: 'Baixar PDF' }).click();
    const pdf = await baixou;
    // o nome vem do servidor (o título do plano)
    expect(pdf.suggestedFilename()).toBe(`${titulo}.pdf`);
    expect((await readFile(await pdf.path())).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    await barra.getByRole('link', { name: 'Voltar' }).click();
    await expect(papel).toHaveURL(new RegExp(`/app/planejamento/planos/${id}$`));
    vigiaPapel.conferir();
    await papel.close();
    vigia.conferir();

    // o leitor (plans.export): ?imprimir=1 imprime ao abrir; na página do plano, nada de editar
    const ctx = await browser.newContext();
    await interceptarImpressao(ctx);
    const leitor = await ctx.newPage();
    const vigiaLeitor = vigiar(leitor);
    await entrar(leitor, 'plaLeitor');
    await leitor.goto(`/app/planejamento/planos/${id}/papel?imprimir=1`);
    await expect(
      leitor
        .frameLocator('iframe.papel-quadro')
        .getByText('E2E Sala de reuniões 3')
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expect.poll(() => impressoes(leitor)).toHaveLength(1);
    await leitor.goto(`/app/planejamento/planos/${id}`);
    await expect(leitor.getByText('E2E Ação do papel', { exact: true })).toBeVisible();
    await expect(leitor.getByRole('button', { name: /^Editar:/ })).toHaveCount(0);
    await expect(leitor.getByRole('button', { name: 'Novo objetivo' })).toHaveCount(0);
    vigiaLeitor.conferir();
    await ctx.close();
  });

  test('quadro: colunas com WIP (criar, reordenar, excluir movendo), checklist, vínculo com a ação e os cartões pendentes do painel', async ({
    page,
    browser,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    const plano = unico('Plano do quadro');
    await planoComAcao(page, plano, 'E2E Ação vinculada');

    // quadro privado, vinculado ao plano, com o Caio como membro (a Cora fica de fora)
    await page.goto('/app/planejamento/quadros/novo');
    const nome = unico('Quadro colunas');
    await page.getByLabel('Nome *').fill(nome);
    await page.getByLabel('Plano de trabalho vinculado').selectOption({ label: plano });
    await page.getByLabel('Quadro privado (somente membros, autor e gestores)').check();
    await page.getByLabel('Membros', { exact: true }).selectOption({ label: 'Caio Colaborador' });
    await page.getByRole('button', { name: 'Criar quadro' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/quadros\/\d+$/);

    // nova coluna com WIP 1, no fim; "Mover para a esquerda" a põe antes de Concluído
    await page.getByRole('button', { name: 'Nova coluna' }).click();
    let janela = page.getByRole('dialog', { name: 'Nova coluna' });
    await janela.getByLabel('Nome *').fill('E2E Revisão');
    await janela.getByLabel('Limite WIP (0 = sem limite)').fill('1');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela).toHaveCount(0);
    const colunas = page.locator('.plan-col');
    await expect(colunas.last()).toHaveAttribute('aria-label', 'Coluna E2E Revisão');
    await page.getByRole('button', { name: 'Editar coluna E2E Revisão' }).click();
    janela = page.getByRole('dialog', { name: 'Coluna: E2E Revisão' });
    await janela.getByRole('button', { name: 'Mover para a esquerda' }).click();
    await expect(colunas.nth(2)).toHaveAttribute('aria-label', 'Coluna E2E Revisão');
    await janela.getByRole('button', { name: 'Fechar', exact: true }).last().click();
    await page.reload();
    await expect(colunas.nth(2)).toHaveAttribute('aria-label', 'Coluna E2E Revisão');

    // cartão do Caio: responsável, vínculo com a ação do plano e checklist (Enter adiciona)
    const revisao = page.getByRole('region', { name: 'Coluna E2E Revisão' });
    await page.getByRole('button', { name: 'Novo cartão na coluna E2E Revisão' }).click();
    janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('E2E Cartão do Caio');
    await janela.getByLabel('Responsável').selectOption({ label: 'Caio Colaborador' });
    await janela
      .getByLabel('Ação do plano vinculada')
      .selectOption({ label: `${plano} › E2E Ação vinculada` });
    const novoItem = janela.getByLabel('Novo item da checklist');
    await novoItem.fill('E2E conferir a planilha');
    await novoItem.press('Enter');
    await novoItem.fill('E2E avisar a equipe');
    await novoItem.press('Enter');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(revisao.getByRole('button', { name: /^E2E Cartão do Caio/ })).toBeVisible();

    // marcar um item da checklist grava na hora; reabrir mostra marcado e o vínculo
    await revisao.getByRole('button', { name: /^E2E Cartão do Caio/ }).click();
    janela = page.getByRole('dialog');
    const gravou = page.waitForResponse((r) => /\/checklist\/0$/.test(r.url()) && r.ok());
    await janela.getByLabel('E2E conferir a planilha', { exact: true }).check();
    await gravou;
    await page.keyboard.press('Escape');
    await page.reload();
    await revisao.getByRole('button', { name: /^E2E Cartão do Caio/ }).click();
    janela = page.getByRole('dialog');
    await expect(janela.getByLabel('E2E conferir a planilha', { exact: true })).toBeChecked();
    await expect(janela.getByLabel('E2E avisar a equipe', { exact: true })).not.toBeChecked();
    await expect(janela.getByLabel('Ação do plano vinculada').locator('option:checked')).toHaveText(
      `${plano} › E2E Ação vinculada`,
    );
    await page.keyboard.press('Escape');

    // segundo cartão na coluna com WIP 1 (da Cora, que não é membro): limite excedido
    await page.getByRole('button', { name: 'Novo cartão na coluna E2E Revisão' }).click();
    janela = page.getByRole('dialog');
    await janela.getByLabel('Título').fill('E2E Cartão da Cora');
    await janela.getByLabel('Responsável').selectOption({ label: 'Cora Colaboradora' });
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(revisao.getByRole('button', { name: /^E2E Cartão da Cora/ })).toBeVisible();
    await expect(revisao).toContainText('Limite WIP excedido');

    // o painel do Caio (membro) mostra o cartão e leva a ele; o da Cora (fora do quadro privado) não
    const ctx = await browser.newContext();
    const caio = await ctx.newPage();
    const vigiaCaio = vigiar(caio);
    await entrar(caio, 'plaColab');
    await caio.goto('/app/planejamento');
    const pendentes = caio.getByRole('region', { name: 'Minhas ações e cartões pendentes' });
    await pendentes.getByRole('link', { name: 'E2E Cartão do Caio' }).click();
    await expect(caio).toHaveURL(/\/quadros\/\d+\?cartao=\d+$/);
    await expect(caio.getByRole('dialog')).toBeVisible();
    await expect(caio.getByRole('dialog').getByLabel('Título')).toHaveValue('E2E Cartão do Caio');
    vigiaCaio.conferir();
    await ctx.close();
    const ctx2 = await browser.newContext();
    const cora = await ctx2.newPage();
    const vigiaCora = vigiar(cora);
    await entrar(cora, 'plaColab2');
    await cora.goto('/app/planejamento');
    await expect(cora.getByRole('heading', { name: 'Painel de planejamento' })).toBeVisible();
    await expect(cora.getByRole('region', { name: 'Minhas ações e cartões pendentes' })).toBeVisible();
    await expect(cora.getByText('E2E Cartão da Cora')).toHaveCount(0);
    vigiaCora.conferir();
    await ctx2.close();

    // excluir a coluna movendo os 2 cartões para "A fazer"
    await page.getByRole('button', { name: 'Editar coluna E2E Revisão' }).click();
    janela = page.getByRole('dialog', { name: 'Coluna: E2E Revisão' });
    await janela.getByLabel('Excluir coluna — mover os cartões para:').selectOption({ label: 'A fazer' });
    const pergunta = aceitarProximoDialogo(page);
    await janela.getByRole('button', { name: 'Excluir coluna' }).click();
    expect(await pergunta).toBe('Excluir a coluna "E2E Revisão" e mover 2 cartão(ões)?');
    await expect(page.getByRole('region', { name: 'Coluna E2E Revisão' })).toHaveCount(0);
    const aFazer = page.getByRole('region', { name: 'Coluna A fazer' });
    await expect(aFazer.getByRole('button', { name: /^E2E Cartão do Caio/ })).toBeVisible();
    await expect(aFazer.getByRole('button', { name: /^E2E Cartão da Cora/ })).toBeVisible();
    vigia.conferir();
  });

  test('diagrama: inserir, conectar sem mouse, desfazer, editar texto, salvar, versões, exportar e imprimir', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaColab');
    await page.goto('/app/planejamento/diagramas/novo');
    const titulo = unico('Diagrama');
    await page.getByLabel('Título').fill(titulo);
    await page.getByText('Em branco', { exact: true }).click();
    await page.getByRole('button', { name: 'Criar e abrir no editor' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/diagramas\/\d+\/editar$/);
    const id = page.url().match(/diagramas\/(\d+)/)![1]!;
    const estado = page.locator('[data-teste="estado-do-editor"]');
    await expect(estado).toHaveText('Salvo (v1)');
    // a área de desenho (role=application) recebe os atalhos, como o Tab da pessoa a alcança
    const area = page.getByRole('application', { name: 'Área de desenho do diagrama' });

    // dois nós pela paleta (clique e teclado)
    await page.getByRole('button', { name: 'Inserir Processo' }).click();
    await page.getByRole('button', { name: 'Inserir Decisão' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(2);
    await expect(estado).toHaveText('Alterações não salvas');
    await expect(page).toHaveTitle(/^● /);

    // conectar pelo painel (sem mouse), desfazer e refazer pelo teclado
    await page.getByLabel('Conectar de').selectOption({ index: 1 });
    await page.getByLabel('Conectar para').selectOption({ index: 2 });
    await page.getByRole('button', { name: 'Conectar', exact: true }).click();
    await expect(page.locator('.pde-svg g.pde-edge')).toHaveCount(1);
    await area.focus();
    await page.keyboard.press('Control+z');
    await expect(page.locator('.pde-svg g.pde-edge')).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await expect(page.locator('.pde-svg g.pde-edge')).toHaveCount(1);

    // texto do nó: duplo clique (longe das alças do canto e da Decisão, inserida 20 px adiante
    // como no PHP), digitar, Ctrl+Enter
    await page
      .locator('.pde-svg g.pde-node')
      .first()
      .dblclick({ position: { x: 24, y: 14 } });
    await page.locator('textarea.pde-textedit').fill('Etapa E2E');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.pde-svg g.pde-node').first()).toContainText('Etapa E2E');

    // copiar e colar o nó (Ctrl+C, Ctrl+V)
    await page
      .locator('.pde-svg g.pde-node')
      .first()
      .click({ position: { x: 24, y: 14 } });
    await area.focus();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(3);

    // salvar (Ctrl+S) e sair sem aviso
    await page.keyboard.press('Control+s');
    await expect(estado).toHaveText('Salvo (v2)');
    await expect(page.locator('[data-teste="aviso-de-canto"]')).toContainText('Diagrama salvo (versão 2).');

    // uma alteração sem salvar: "Voltar" pede confirmação; recusar fica no editor
    await page.getByRole('button', { name: 'Inserir Nota' }).click();
    page.once('dialog', (d) => void d.dismiss());
    await page.getByRole('link', { name: /Voltar/ }).click();
    await expect(page).toHaveURL(/\/editar$/);
    await area.focus();
    await page.keyboard.press('Control+z');
    await expect(estado).toHaveText('Salvo (v2)');

    // versões: restaurar a v1 cria a v3
    await page.getByRole('link', { name: 'Versões' }).click();
    await expect(page).toHaveURL(/\/versoes$/);
    const pergunta = aceitarProximoDialogo(page);
    await page.getByRole('button', { name: 'Restaurar a versão 1' }).click();
    expect(await pergunta).toContain('Restaurar a versão 1?');
    await expect(page.getByText(/v3|versão 3/).first()).toBeVisible();

    // visualizar e exportar
    await page.goto(`/app/planejamento/diagramas/${id}`);
    await expect(page.getByRole('img', { name: new RegExp(titulo) })).toBeVisible();
    const [svg] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: /SVG/ }).first().click(),
    ]);
    expect(svg.suggestedFilename()).toMatch(/\.svg$/);
    const [png] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /PNG/ }).first().click(),
    ]);
    expect(png.suggestedFilename()).toMatch(/\.png$/);

    // impressão sem script inline (CSP)
    await page.goto(`/app/planejamento/diagramas/${id}/imprimir?auto=0`);
    await expect(page.locator('.pdg-print-pg svg')).toBeVisible();
    vigia.conferir();
  });

  test('modelos: criar quadro, duplicar, desativar, excluir; os do sistema não se excluem; colar o JSON de um diagrama', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    await page.goto('/app/planejamento/modelos/novo?tipo=board');
    const nome = unico('Modelo');
    await page.getByLabel('Nome *').fill(nome);
    await page.getByRole('button', { name: 'Coluna' }).click();
    await page.getByLabel('Nome da coluna 4').fill('E2E Revisão');
    await page.getByRole('button', { name: 'Criar modelo' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/modelos\?tipo=board$/);
    const cartao = page.getByRole('article', { name: nome });
    await expect(cartao).toContainText('E2E Revisão');

    await cartao.getByRole('button', { name: `Duplicar: ${nome}` }).click();
    await expect(page.getByRole('heading', { name: /Editar modelo/ })).toBeVisible();
    await expect(page.getByLabel('Nome *')).toHaveValue(`${nome} (cópia)`);
    await page.getByRole('link', { name: 'Voltar' }).click();

    const copia = page.getByRole('article', { name: `${nome} (cópia)` });
    await copia.getByRole('button', { name: `Desativar: ${nome} (cópia)` }).click();
    await expect(page).toHaveURL(/inativos=1/);
    await expect(page.getByRole('article', { name: `${nome} (cópia)` })).toBeVisible();
    await page.getByRole('link', { name: 'Ver ativos' }).click();

    const pergunta = aceitarProximoDialogo(page);
    await page
      .getByRole('article', { name: nome })
      .getByRole('button', { name: `Excluir: ${nome}` })
      .click();
    expect(await pergunta).toBe('Excluir o modelo definitivamente?');
    await expect(page.getByRole('article', { name: nome })).toHaveCount(0);

    // os do sistema: sem o botão de excluir
    const sistema = page.locator('.plan-tpl-card', { hasText: 'sistema' }).first();
    await expect(sistema).toBeVisible();
    await expect(sistema.getByRole('button', { name: /^Excluir:/ })).toHaveCount(0);

    // modelo de diagrama: colar o JSON (Ctrl+V), validar e criar
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/app/planejamento/modelos/novo?tipo=diagram');
    const nomeDiagrama = unico('Modelo diagrama');
    await page.getByLabel('Nome *').fill(nomeDiagrama);
    const json = JSON.stringify({
      v: 1,
      canvas: { w: 800, h: 600, grid: 20 },
      nodes: [
        { id: 'a', type: 'start', x: 40, y: 40, w: 120, h: 60, text: 'E2E Início' },
        { id: 'b', type: 'end', x: 260, y: 40, w: 120, h: 60, text: 'E2E Fim' },
      ],
      edges: [{ id: 'e1', from: 'a', to: 'b', label: '' }],
    });
    await page.evaluate((texto) => navigator.clipboard.writeText(texto), json);
    await page.getByLabel('JSON do diagrama').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+v');
    await page.getByRole('button', { name: 'Validar / formatar' }).click();
    await expect(page.locator('#tplDiagInfo')).toHaveText('JSON válido: 2 elemento(s), 1 conexão(ões).');
    await expect(page.getByLabel('JSON do diagrama')).toHaveValue(/\n {2}"v": 1/);
    await page.getByRole('button', { name: 'Criar modelo' }).click();
    await expect(page).toHaveURL(/\/app\/planejamento\/modelos\?tipo=diagram$/);
    await expect(page.getByRole('article', { name: nomeDiagrama })).toBeVisible();
    vigia.conferir();
  });

  test('permissões: leitor só vê; sem o módulo, 403 com a mensagem do PHP', async ({ page, browser }) => {
    const vigia = vigiar(page);
    // um diagrama público do colaborador para o leitor abrir
    await entrar(page, 'plaColab');
    await page.goto('/app/planejamento/diagramas/novo');
    const titulo = unico('Diagrama público');
    await page.getByLabel('Título').fill(titulo);
    await page.getByRole('button', { name: 'Criar e abrir no editor' }).click();
    await expect(page).toHaveURL(/\/editar$/);
    const id = page.url().match(/diagramas\/(\d+)/)![1]!;
    vigia.conferir();

    const ctx = await browser.newContext();
    const leitor = await ctx.newPage();
    const vigiaLeitor = vigiar(leitor);
    await entrar(leitor, 'plaLeitor');
    await leitor.goto('/app/planejamento/planos');
    await expect(leitor.getByRole('heading', { name: 'Planos de trabalho' })).toBeVisible();
    await expect(leitor.getByRole('link', { name: 'Novo plano' })).toHaveCount(0);
    // o editor leva à visualização (sem diagrams.edit)
    await leitor.goto(`/app/planejamento/diagramas/${id}/editar`);
    await expect(leitor).toHaveURL(new RegExp(`/diagramas/${id}$`));
    await expect(leitor.getByRole('link', { name: /Editar/ })).toHaveCount(0);
    await leitor.goto('/app/planejamento/quadros/novo');
    await expect(leitor.getByText(/não tem permissão|sem permissão/i)).toBeVisible();
    vigiaLeitor.conferir();
    await ctx.close();

    const ctx2 = await browser.newContext();
    const sem = await ctx2.newPage();
    const vigiaSem = vigiar(sem);
    vigiaSem.permitir(/403/);
    await entrar(sem, 'semAcesso');
    await sem.goto('/app/planejamento');
    await expect(
      sem.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
    ).toBeVisible();
    vigiaSem.conferir();
    await ctx2.close();
  });

  test('celular (390 px): painel, listas, quadro e editor sem rolagem de lado', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    for (const rota of [
      '/app/planejamento',
      '/app/planejamento/planos',
      '/app/planejamento/quadros',
      '/app/planejamento/diagramas',
      '/app/planejamento/modelos',
    ]) {
      await page.goto(rota);
      await expect(page.locator('.plan-modulo')).toBeVisible();
      await semRolagemHorizontal(page);
    }
    await page.goto('/app/planejamento/diagramas/novo');
    await page.getByLabel('Título').fill(unico('Diagrama celular'));
    await page.getByRole('button', { name: 'Criar e abrir no editor' }).click();
    await expect(page.locator('.pde-svg')).toBeVisible();
    await semRolagemHorizontal(page);
    vigia.conferir();
    await ctx.close();
  });

  test('endereços antigos do PHP: cada padrão gravado num aviso abre a tela do app, sem sair do domínio (PL154)', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    const origem = new URL(page.url()).origin;
    const criar = async (caminho: string, corpo: unknown) =>
      ((await chamarApi(page, 'POST', caminho, corpo)).json as { id: number }).id;
    const plano = await criar('/planejamento/planos', { titulo: unico('Plano antigo') });
    const quadro = await criar('/planejamento/quadros', { nome: unico('Quadro antigo') });
    const diagrama = await criar('/planejamento/diagramas', { titulo: unico('Diagrama antigo') });
    const modelos = (await chamarApi(page, 'GET', '/planejamento/modelos')).json as {
      modelos: { id: number }[];
    };
    const modelo = modelos.modelos[0]!.id;
    // os padrões de GET do cabeçalho das páginas do PHP (§3.5), como o PHP os grava
    const casos: [string, RegExp, RegExp | string][] = [
      ['', /\/app\/planejamento$/, 'Painel de planejamento'],
      ['&page=plans&status=', /\/planejamento\/planos\?status=todos$/, 'Planos de trabalho'],
      ['&page=plans&action=create', /\/planos\/novo$/, /Novo plano/],
      [`&page=plans&action=view&id=${plano}`, new RegExp(`/planos/${plano}$`), /Plano antigo/],
      [`&page=plans&action=edit&id=${plano}`, new RegExp(`/planos/${plano}/editar$`), /Editar plano/],
      ['&page=boards&scope=mine', /\/quadros\?escopo=mine$/, 'Quadros'],
      [`&page=boards&action=view&id=${quadro}`, new RegExp(`/quadros/${quadro}$`), /Quadro antigo/],
      [`&page=boards&action=edit&id=${quadro}`, new RegExp(`/quadros/${quadro}/configurar$`), /Configurar/],
      ['&page=boards&action=create', /\/quadros\/novo$/, /Novo quadro/],
      ['&page=diagrams', /\/planejamento\/diagramas$/, /Fluxogramas e diagramas/],
      [`&page=diagrams&action=view&id=${diagrama}`, new RegExp(`/diagramas/${diagrama}$`), /Diagrama antigo/],
      [
        `&page=diagrams&action=versions&id=${diagrama}`,
        new RegExp(`/diagramas/${diagrama}/versoes$`),
        /Versões/,
      ],
      ['&page=templates&kind=board', /\/modelos\?tipo=board$/, /Modelos/],
      [`&page=templates&action=edit&id=${modelo}`, new RegExp(`/modelos/${modelo}/editar$`), /Editar modelo/],
    ];
    const banco = abrirBanco();
    const ids: number[] = [];
    try {
      const [[u]] = (await banco.pool.query('SELECT id FROM users WHERE username = ?', [
        CONTAS.plaGestor.usuario,
      ])) as unknown as [{ id: number }[]];
      for (const [k, [q]] of casos.entries()) {
        // metade relativa (index.php?…), metade absoluta (core_module_url, M/pages/api.php:219)
        const link = `${k % 2 ? `${origem}/` : ''}index.php?m=planejamento${q}`;
        const [r] = (await banco.pool.query(
          "INSERT INTO notifications (user_id, module, type, title, link) VALUES (?, 'planejamento', 'info', ?, ?)",
          [u!.id, `E2E endereço antigo ${k}`, link],
        )) as unknown as [{ insertId: number }];
        ids.push(r.insertId);
      }
      for (const [k, [q, endereco, titulo]] of casos.entries()) {
        const aberta = await chamarApi(page, 'POST', `/notificacoes/${ids[k]}/abrir`);
        const destino = (aberta.json as { destino: string | null }).destino;
        expect(destino, q).toMatch(/^\/app\//);
        await page.goto(destino!);
        expect(new URL(page.url()).origin).toBe(origem);
        await expect(page, q).toHaveURL(endereco);
        await expect(page.getByRole('heading', { name: titulo }).first(), q).toBeVisible();
        await expect(page.getByText(/não encontrad/i), q).toHaveCount(0);
      }
    } finally {
      if (ids.length) await banco.pool.query('DELETE FROM notifications WHERE id IN (?)', [ids]);
      await banco.encerrar();
    }
    vigia.conferir();
  });
});
