/**
 * RH parte (d) — Minha Área, Solicitações, Brindes, Dashboard e a busca
 * global com o mesmo gesto da pessoa (docs/porte-rh-parte-d.md §15): a
 * entrada /rh de cada perfil (DR304), as abas pelo #hash e pelo teclado,
 * digitar, colar, enviar arquivo, confirmar, voltar e reabrir; o RH
 * respondendo pela tela o que a funcionária pediu; quem não pode, recusado
 * pelo endereço e pela API; o celular (390 px) sem rolagem horizontal; o
 * Ctrl+K com setas e Enter (o termo no corpo do POST, nunca na URL, e nada
 * de CPF na janela); nenhum erro de console nem recusa da CSP.
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import { RH } from '@unificar/shared';
import { abrirBanco } from './apoio/banco';
import { RH_E2E } from './apoio/rh';
import { entrarC, idsRhC } from './apoio/rhParteC';
import { RH_D_E2E } from './apoio/rhParteD';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';
import { aviso, colarTexto, FOTO_FALSA, FOTO_PNG, linha } from './apoio/telasManutencao';
import { contraste, fundoComposto } from './apoio/contraste';

const F = RH_E2E.funcionarios;
const B = RH_D_E2E.brindes;
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';

function aceitarDialogos(page: Page): string[] {
  const mensagens: string[] = [];
  page.on('dialog', (d) => {
    mensagens.push(d.message());
    void d.accept();
  });
  return mensagens;
}

/** O item do menu lateral marcado como a página atual (o 'page' de cada controller do PHP). */
const itemAtual = (page: Page) => page.locator('.portal-sidebar-nav [aria-current="page"]');

const aba = (page: Page, nome: string) =>
  page.getByRole('tablist', { name: 'Minha Área' }).getByRole('tab', { name: new RegExp(`^${nome}`) });

// ---------------------------------------------------------------------------
// Entrada e Minha Área

test('entrada /rh: funcionária vai à Minha Área, RH ao Dashboard, sem vínculo vê o aviso sem laço', async ({
  browser,
}) => {
  const func = await browser.newPage();
  const vigia = vigiar(func);
  await entrar(func, 'rhFuncionaria');
  await func.goto('/app/rh');
  await expect(func).toHaveURL(/\/app\/rh\/minha-area$/);
  await expect(func.getByRole('heading', { name: RH_D_E2E.funcionaria.nome, level: 2 })).toBeVisible();
  await expect(func.getByText('Técnico de enfermagem (e2e) · Enfermagem (e2e)')).toBeVisible();
  // Sem dashboard.view: nem o botão "Painel RH" nem o item do menu.
  await expect(func.getByRole('link', { name: /Painel RH/ })).toHaveCount(0);
  await expect(aba(func, 'Início')).toHaveAttribute('aria-selected', 'true');
  await expect(func.getByText('Meus pontos')).toBeVisible();
  await expect(func.getByText(RH_D_E2E.elogio.mensagem)).toBeVisible();
  // Rodapé da senha leva à tela de segurança do app.
  await expect(func.getByRole('link', { name: 'Senha e Segurança' })).toHaveAttribute(
    'href',
    '/app/perfil/seguranca',
  );
  vigia.conferir();
  await func.close();

  const rh = await browser.newPage();
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh');
  await expect(rh).toHaveURL(/\/app\/rh\/painel$/);
  await rh.close();

  const sem = await browser.newPage();
  const vigia2 = vigiar(sem);
  await entrar(sem, 'rhSemVinculo');
  await sem.goto('/app/rh');
  await expect(sem).toHaveURL(/\/app\/rh\/painel$/);
  await sem.goto('/app/rh/minha-area');
  await expect(sem.getByText(/Seu usuário não está vinculado a um funcionário/)).toBeVisible();
  const ir = sem.getByRole('link', { name: 'Ir para o Dashboard' });
  await expect(ir).toBeVisible();
  // Sem laço: a página fica onde está (o PHP não redireciona, DR305).
  await sem.waitForTimeout(500);
  await expect(sem).toHaveURL(/\/app\/rh\/minha-area$/);
  await ir.click();
  await expect(sem).toHaveURL(/\/app\/rh\/painel$/);
  vigia2.conferir();
  await sem.close();
});

// parte (c): início — a entrada /rh (DR304) com os itens que a parte (c) trouxe ao menu (§12.2).
test('entrada /rh: sem Dashboard nem Minha Área, vai ao 1.º item do menu, que é da parte (c), sem laço', async ({
  browser,
}) => {
  /** Abre /app/rh e devolve os endereços por onde a página passou (as trocas do roteador também). */
  const abrirEntrada = async (page: Page, destino: RegExp): Promise<string[]> => {
    const enderecos: string[] = [];
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) enderecos.push(new URL(f.url()).pathname);
    });
    await page.goto('/app/rh');
    await expect(page).toHaveURL(destino);
    return enderecos;
  };

  // Aniversariantes e Comunicados (as duas da parte c): o 1.º item do menu é Aniversariantes.
  const soC = await browser.newPage();
  const vigia = vigiar(soC);
  await entrar(soC, 'rhSoParteC');
  const passos = await abrirEntrada(soC, /\/app\/rh\/aniversariantes$/);
  const menu = soC.locator('.portal-sidebar-nav');
  await expect(menu.getByRole('link', { name: 'Aniversariantes', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Comunicados', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: /^(Dashboard|Minha Área)$/ })).toHaveCount(0);
  await expect(itemAtual(soC)).toHaveText('Aniversariantes');
  await expect(soC.getByRole('form', { name: 'Filtrar aniversariantes' })).toBeVisible();
  // Sem laço: depois de a tela carregar, ela continua no destino, e a entrada passou só por
  // /app/rh e pelo destino (o replace do roteador, uma vez).
  await expect(soC).toHaveURL(/\/app\/rh\/aniversariantes$/);
  expect(passos.filter((p) => p !== '/app/rh/aniversariantes' && p !== '/app/rh')).toEqual([]);
  expect(passos.filter((p) => p === '/app/rh/aniversariantes')).toHaveLength(1);
  vigia.conferir();
  await soC.close();

  // Só complaints.view (a conta "leitor" da parte c): o único item é Denúncias, o último da
  // seção do RH (depois de Vacinas).
  const leitor = await browser.newPage();
  const vigia2 = vigiar(leitor);
  await entrarC(leitor, 'leitor');
  const passos2 = await abrirEntrada(leitor, /\/app\/rh\/denuncias$/);
  await expect(itemAtual(leitor)).toHaveText('Denúncias');
  await expect(leitor.getByRole('link', { name: /^(Dashboard|Minha Área)$/ })).toHaveCount(0);
  await expect(leitor).toHaveURL(/\/app\/rh\/denuncias$/);
  expect(passos2.filter((p) => p !== '/app/rh/denuncias' && p !== '/app/rh')).toEqual([]);
  expect(passos2.filter((p) => p === '/app/rh/denuncias')).toHaveLength(1);
  vigia2.conferir();
  await leitor.close();
});
// parte (c): fim

test('Minha Área: abas pelo teclado e pelo #hash, voltar e reabrir', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhFuncionaria');
  await page.goto('/app/rh/minha-area');
  await expect(itemAtual(page)).toHaveText('Minha Área');
  await aba(page, 'Início').focus();
  await page.keyboard.press('ArrowRight');
  await expect(aba(page, 'Férias')).toHaveAttribute('aria-selected', 'true');
  await expect(aba(page, 'Férias')).toBeFocused();
  await expect(page).toHaveURL(/#ferias$/);
  await expect(page.getByRole('form', { name: 'Solicitar férias' })).toBeVisible();
  // A última aba é Denúncias desde a junção com a parte (c) (preset "Funcionário" tem complaints.create).
  await page.keyboard.press('End');
  await expect(aba(page, 'Denúncias')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(aba(page, 'Início')).toHaveAttribute('aria-selected', 'true');

  // Reabrir pelo endereço com o #hash (o link dos avisos do PHP, DR313).
  await page.goto('/app/rh/minha-area#brindes');
  await expect(aba(page, 'Brindes')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Saldo disponível para troca')).toBeVisible();
  // O tradutor dos endereços antigos manda ?aba= (RHD6): também abre a aba.
  await page.goto('/app/rh/minha-area?aba=solicitacoes');
  await expect(aba(page, 'Solicitações')).toHaveAttribute('aria-selected', 'true');
  // Voltar pelo navegador volta à página anterior com a aba que estava aberta.
  await page.goBack();
  await expect(aba(page, 'Brindes')).toHaveAttribute('aria-selected', 'true');
  vigia.conferir();
});

// parte (c): início — a junção com a parte (c) (docs/porte-rh-parte-d.md §12.2, §15.4).
test('Minha Área com a parte (c): Comunicados, Pesquisas e Denúncias nas posições do portal', async ({
  page,
}) => {
  const banco = abrirBanco();
  const comunicado = 'E2E c junção: comunicado da Minha Área';
  const pesquisa = 'E2E c junção: pesquisa da Minha Área';
  let idCom = 0;
  let idPes = 0;
  try {
    // Um comunicado e uma pesquisa para o setor da funcionária da parte (c) (apoio/rhParteC.ts).
    const { departamentos } = await idsRhC(banco.pool);
    const [c] = (await banco.pool.query(
      `INSERT INTO rh_announcements (title, body, body_html, type, department_id, show_in_portal, send_email,
         published_at, created_by)
       VALUES (?, 'Texto da junção.', '<p>Texto da junção.</p>', 'informativo', ?, 1, 0, NOW(), NULL)`,
      [comunicado, departamentos.comunicacao],
    )) as unknown as [{ insertId: number }];
    idCom = c.insertId;
    const [p] = (await banco.pool.query(
      `INSERT INTO rh_surveys (title, type, status, department_id, anonymous, show_in_portal, send_email)
       VALUES (?, 'pulse', 'ativa', ?, 0, 1, 0)`,
      [pesquisa, departamentos.comunicacao],
    )) as unknown as [{ insertId: number }];
    idPes = p.insertId;
    await banco.pool.query(
      `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
       VALUES (?, 'Como foi a semana?', 'rating', 1, 1)`,
      [idPes],
    );

    const vigia = vigiar(page);
    await entrarC(page, 'func');
    await page.goto('/app/rh/minha-area');
    const abas = page.getByRole('tablist', { name: 'Minha Área' }).getByRole('tab');
    await expect(abas).toHaveCount(8);
    const nomes = (await abas.allInnerTexts()).map((t) => t.replace(/\d+\s*$/, '').trim());
    expect(nomes).toEqual([
      'Início',
      'Férias',
      'Solicitações',
      'Comunicados',
      'Pesquisas',
      'Brindes',
      'Vacinas',
      'Denúncias',
    ]);
    // Comunicados: o não lido com "Novo"; "Ler" (com o título para o leitor de tela) leva à
    // leitura do portal.
    await aba(page, 'Comunicados').click();
    await expect(page).toHaveURL(/#comunicados$/);
    const cartao = page.getByRole('article', { name: comunicado });
    await expect(cartao).toContainText('Novo');
    await expect(cartao.getByRole('link', { name: `Ler ${comunicado}`, exact: true })).toHaveAttribute(
      'href',
      `/app/rh/comunicados/${idCom}/ler`,
    );
    // Pesquisas: a não respondida aguarda resposta; "Responder" leva ao formulário do portal.
    await aba(page, 'Pesquisas').click();
    await expect(page).toHaveURL(/#pesquisas$/);
    const cartaoPes = page.getByRole('article', { name: pesquisa });
    await expect(cartaoPes).toContainText('Aguardando resposta');
    await expect(cartaoPes).toContainText('1 pergunta(s)');
    await expect(cartaoPes.getByRole('link', { name: `Responder ${pesquisa}`, exact: true })).toHaveAttribute(
      'href',
      `/app/rh/pesquisas/${idPes}/responder`,
    );
    // Denúncias: só o texto e os dois links de navegação de verdade às páginas do canal, e
    // nenhum pedido ao canal a partir da aba (XR201 da parte c; §12.2): nem às rotas
    // autenticadas da comissão (/api/rh/denuncias…), nem ao contexto sem rastro
    // (/api/sem-rastro/…), nem a um /api/canal/….
    const pedidosAoCanal: string[] = [];
    const vigiaDoCanal = (r: Request) => {
      const caminho = new URL(r.url()).pathname;
      if (/\/api\/(canal|sem-rastro)(\/|$)|\/api\/rh\/denuncias(\/|$)/.test(caminho)) {
        pedidosAoCanal.push(`${r.method()} ${caminho}`);
      }
    };
    // A rede da página parada (no máximo 10 s): um pedido que a aba fizesse ao abrir já saiu, e a
    // falha é a do expect abaixo, com o pedido na mensagem, mesmo que ele fique pendurado.
    const redeParada = () => page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    page.on('request', vigiaDoCanal);
    await aba(page, 'Denúncias').click();
    await expect(page).toHaveURL(/#denuncias$/);
    await expect(page.getByText('Como funciona:')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir denúncia anônima' })).toHaveAttribute(
      'href',
      '/app/canal/denuncia',
    );
    await expect(page.getByRole('link', { name: 'Acompanhar', exact: true })).toHaveAttribute(
      'href',
      '/app/canal/acompanhar',
    );
    await redeParada();
    // O destino do endereço antigo (page=my&tab=denuncias → #denuncias, pelo tradutor) reabre a
    // aba, também num carregamento novo da página, e continua sem pedir nada ao canal.
    await page.goto('/app/rh/minha-area#denuncias');
    await expect(aba(page, 'Denúncias')).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await expect(aba(page, 'Denúncias')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Como funciona:')).toBeVisible();
    await redeParada();
    page.off('request', vigiaDoCanal);
    expect(pedidosAoCanal, 'a aba Denúncias não chama o canal').toEqual([]);
    await page.goto('/app/rh/minha-area#comunicados');
    await expect(aba(page, 'Comunicados')).toHaveAttribute('aria-selected', 'true');
    // Ler o comunicado tira o "Novo" do cartão. A navegação espera a tela da leitura carregar (a
    // anterior fica à vista enquanto o pedaço da tela chega) e a leitura do portal responder, que
    // é quando a leitura fica gravada.
    const leitura = page.waitForResponse(
      (r) => r.url().endsWith(`/api/rh/comunicados/${idCom}/portal`) && r.ok(),
    );
    await page
      .getByRole('article', { name: comunicado })
      .getByRole('link', { name: `Ler ${comunicado}`, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/app/rh/comunicados/${idCom}/ler$`));
    await leitura;
    await expect(page.getByRole('link', { name: 'Voltar aos comunicados' })).toBeVisible();
    await expect(page.getByText('Texto da junção.')).toBeVisible();
    await page.goto('/app/rh/minha-area#comunicados');
    await expect(page.getByRole('article', { name: comunicado })).not.toContainText('Novo');
    vigia.conferir();
  } finally {
    if (idPes) {
      await banco.pool.query('DELETE FROM rh_survey_questions WHERE survey_id = ?', [idPes]);
      await banco.pool.query('DELETE FROM rh_surveys WHERE id = ?', [idPes]);
    }
    if (idCom) {
      await banco.pool.query('DELETE FROM rh_announcement_reads WHERE announcement_id = ?', [idCom]);
      await banco.pool.query('DELETE FROM rh_announcements WHERE id = ?', [idCom]);
    }
    await banco.encerrar();
  }
});
// parte (c): fim

test('Minha Área: o que foi digitado num formulário continua lá depois de olhar outra aba (revisão 1, web1-02)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhFuncionaria');
  await page.goto('/app/rh/minha-area#solicitacoes');
  const form = page.getByRole('form', { name: 'Nova solicitação' });
  await form.getByLabel('Assunto').fill('Rascunho que não pode sumir (e2e)');
  await form.getByLabel('Detalhes').fill('Digitado antes de olhar outra aba (e2e).');
  await aba(page, 'Início').click();
  await expect(aba(page, 'Início')).toHaveAttribute('aria-selected', 'true');
  await expect(form).toHaveCount(0);
  await aba(page, 'Solicitações').click();
  await expect(form.getByLabel('Assunto')).toHaveValue('Rascunho que não pode sumir (e2e)');
  await expect(form.getByLabel('Detalhes')).toHaveValue('Digitado antes de olhar outra aba (e2e).');
  // A aba de férias também guarda o que foi preenchido.
  await aba(page, 'Férias').click();
  const ferias = page.getByRole('form', { name: 'Solicitar férias' });
  await ferias.getByLabel('Início das férias').fill('2031-08-04');
  await aba(page, 'Vacinas').click();
  await expect(ferias).toHaveCount(0);
  await aba(page, 'Férias').click();
  await expect(ferias.getByLabel('Início das férias')).toHaveValue('2031-08-04');
  // Um painel por aba aberta, só o da aba atual à vista.
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await expect(page.locator('#painel-minha-area > [role="tabpanel"]')).toHaveCount(4);
  vigia.conferir();
});

test('Minha Área: trocar pontos por brinde, saldo reservado e o RH aprova e entrega', async ({ browser }) => {
  const func = await browser.newPage();
  const vigia = vigiar(func);
  const dialogos = aceitarDialogos(func);
  await entrar(func, 'rhFuncionaria');
  await func.goto('/app/rh/minha-area#brindes');
  const saldo = func.locator('.score-box', { hasText: 'Saldo disponível para troca' });
  await expect(saldo).toContainText('120');
  // A mochila custa mais que o saldo: o botão vem desligado.
  const cartaoMochila = func.locator('li', { hasText: B.mochila.nome });
  await expect(cartaoMochila.getByRole('button')).toBeDisabled();
  // O inativo não aparece no catálogo do portal.
  await expect(func.getByText(B.antigo.nome)).toHaveCount(0);

  await func.getByRole('button', { name: `Trocar ${B.caneca.custo} pontos por ${B.caneca.nome}` }).click();
  expect(dialogos).toContain(`Trocar ${B.caneca.custo} pontos por "${B.caneca.nome}"?`);
  await expect(aviso(func, /Resgate solicitado!/)).toBeVisible();
  await expect(saldo).toContainText('70');
  await expect(saldo).toContainText('120 acumulados − 50 reservados');
  const meus = func.getByRole('table', { name: 'Meus resgates' });
  await expect(meus.locator('tbody tr', { hasText: B.caneca.nome })).toContainText('Pendente');
  vigia.conferir();

  // O RH aprova e depois entrega pela tela de gestão.
  const rh = await browser.newPage();
  const vigiaRh = vigiar(rh);
  aceitarDialogos(rh);
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh/brindes?status=pendente');
  const linhaHelena = rh.locator('tbody tr', { hasText: RH_D_E2E.funcionaria.nome });
  await expect(linhaHelena).toHaveCount(1);
  await linhaHelena.getByLabel(/Resposta a o resgate/).fill('Retirar no RH (e2e)');
  await linhaHelena.getByRole('button', { name: /^Aprovar/ }).click();
  await expect(aviso(rh, /Resgate/)).toBeVisible();

  // A funcionária reabre: aprovado, com a resposta do RH, e os pontos já descontados.
  await func.reload();
  await expect(meus.locator('tbody tr', { hasText: B.caneca.nome })).toContainText('Aprovada');
  await expect(meus).toContainText('Retirar no RH (e2e)');
  await expect(saldo).toContainText('70 acumulados − 0 reservados');

  await rh.getByLabel('Status dos resgates').selectOption('aprovada');
  await expect(rh).toHaveURL(/status=aprovada/);
  const aprovada = rh.locator('tbody tr', { hasText: RH_D_E2E.funcionaria.nome });
  await expect(aprovada).toContainText('Aprovada');
  await aprovada.getByRole('button', { name: /^Marcar como entregue/ }).click();
  await expect(aviso(rh, /Resgate/)).toBeVisible();
  vigiaRh.conferir();
  await rh.close();

  // Entregue (a resposta da entrega, vazia, troca a anterior, como no PHP: RewardRedemption::respond).
  await func.reload();
  await expect(meus.locator('tbody tr', { hasText: B.caneca.nome })).toContainText('Entregue');
  await expect(saldo).toContainText('70 acumulados − 0 reservados');
  await func.close();
});

test('Minha Área: nova solicitação digitada e colada; o RH aprova e ela vê a resposta', async ({
  browser,
  context,
}) => {
  const func = await context.newPage();
  const vigia = vigiar(func);
  await entrar(func, 'rhFuncionaria');
  await func.goto('/app/rh/minha-area#solicitacoes');
  const assunto = unico('Atualizar endereço');
  const form = func.getByRole('form', { name: 'Nova solicitação' });
  await form.getByLabel('Tipo').selectOption('alteracao_cadastral');
  await form.getByLabel('Assunto').fill(assunto);
  await colarTexto(context, func, form.getByLabel('Detalhes'), 'Mudei de rua.\nNúmero 10 (e2e).');
  await form.getByRole('button', { name: 'Enviar' }).click();
  await expect(aviso(func, 'Solicitação enviada ao RH.')).toBeVisible();
  const item = func.locator('.list-group-item', { hasText: assunto });
  await expect(item).toContainText('Pendente');
  // O que foi colado chega inteiro (as duas linhas) ao banco.
  const gravado = await linha<{ body: string }>('SELECT body FROM rh_requests WHERE subject = ?', [assunto]);
  expect(gravado?.body).toBe('Mudei de rua.\nNúmero 10 (e2e).');
  vigia.conferir();

  const rh = await browser.newPage();
  const vigiaRh = vigiar(rh);
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh/solicitacoes');
  await expect(itemAtual(rh)).toHaveText('Solicitações');
  await rh.getByLabel('Status').selectOption('pendente');
  await rh.getByRole('button', { name: 'Filtrar' }).click();
  await expect(rh).toHaveURL(/status=pendente/);
  const linhaRh = rh.locator('tbody tr', { hasText: assunto });
  await expect(linhaRh).toContainText(RH_D_E2E.funcionaria.nome);
  await linhaRh.getByRole('button', { name: 'Detalhes' }).or(linhaRh.getByText('Detalhes')).first().click();
  await expect(linhaRh).toContainText('Número 10 (e2e).');
  await linhaRh.getByLabel(/Resposta/).fill('Endereço atualizado (e2e).');
  await linhaRh.getByRole('button', { name: /^Aprovar/ }).click();
  await expect(aviso(rh, 'Solicitação aprovada.')).toBeVisible();
  // A da Ana continua lá (a lista filtrada atualiza sem recarregar a página).
  await expect(rh.locator('tbody tr', { hasText: RH_D_E2E.solicitacao.assunto })).toHaveCount(1);
  await expect(rh.locator('tbody tr', { hasText: assunto })).toHaveCount(0);
  vigiaRh.conferir();
  await rh.close();

  await func.reload();
  await expect(item).toContainText('Aprovada');
  await expect(item).toContainText('Endereço atualizado (e2e).');
});

test('Solicitações: a resposta recusada porque outra aba já respondeu fica num aviso acima da lista, com o texto digitado (revisão 1, web1-03)', async ({
  browser,
}) => {
  const func = await browser.newPage();
  await entrar(func, 'rhFuncionaria');
  const assunto = unico('Respondida em outra aba');
  const criada = await chamarApi(func, 'POST', '/rh/solicitacoes', {
    tipo: 'alteracao_cadastral',
    assunto,
    corpo: 'Para o teste das duas abas (e2e).',
  });
  expect(criada.status).toBeLessThan(300);
  await func.close();

  // O RH com a lista aberta em duas abas do mesmo navegador.
  const contexto = await browser.newContext();
  const vigia = vigiar(contexto);
  const aba1 = await contexto.newPage();
  await entrar(aba1, 'rhCompleto');
  await aba1.goto('/app/rh/solicitacoes?status=pendente');
  const aba2 = await contexto.newPage();
  await aba2.goto('/app/rh/solicitacoes?status=pendente');
  const linha1 = aba1.locator('tbody tr', { hasText: assunto });
  await linha1.getByLabel(/Resposta/).fill('Texto que eu não quero perder (e2e).');
  // A outra aba responde primeiro.
  const linha2 = aba2.locator('tbody tr', { hasText: assunto });
  await linha2.getByRole('button', { name: /^Aprovar/ }).click();
  await expect(aviso(aba2, 'Solicitação aprovada.')).toBeVisible();
  // A primeira aba tenta aprovar: 409; a linha sai da lista, o aviso e o texto ficam.
  vigia.permitir(/409/);
  await linha1.getByRole('button', { name: /^Aprovar/ }).click();
  const alerta = aba1.getByRole('alert').filter({ hasText: 'Esta solicitação já foi respondida.' });
  await expect(alerta).toBeVisible();
  await expect(alerta).toContainText('Texto que eu não quero perder (e2e).');
  await expect(linha1).toHaveCount(0);
  await alerta.getByRole('button', { name: 'Fechar o aviso' }).click();
  await expect(alerta).toHaveCount(0);
  vigia.conferir();
  await contexto.close();
});

test('Minha Área: pedir férias na aba e enviar comprovante de vacina (arquivo falso recusado)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A recusa do arquivo falso é um 422 de propósito (o navegador o anota no console).
  vigia.permitir(/status of 422 .*\/api\/rh\/minha-area\/vacinas\/comprovante/);
  await entrar(page, 'rhFuncionaria');
  await page.goto('/app/rh/minha-area#ferias');
  const ferias = page.getByRole('form', { name: 'Solicitar férias' });
  await ferias.getByLabel('Início das férias').fill('2031-07-01');
  await ferias.getByLabel('Fim das férias').fill('2031-07-10');
  await expect(ferias.getByLabel('Dias de gozo')).toHaveValue('10 dia(s)');
  await ferias.getByRole('button', { name: 'Enviar solicitação ao RH' }).click();
  await expect(page.locator('.portal-avisos .alert-success')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Minhas férias' })).toContainText('01/07/2031');

  await aba(page, 'Vacinas').click();
  const envio = page.getByRole('form', { name: 'Enviar comprovante de vacina' });
  await envio.getByLabel('Vacina').selectOption({ index: 1 });
  await envio.getByLabel('Data da aplicação').fill('2024-03-10');
  await envio.getByLabel(/Comprovante/).setInputFiles(FOTO_FALSA);
  await envio.getByRole('button', { name: 'Enviar para o RH' }).click();
  await expect(envio.getByRole('alert')).toBeVisible();
  // Reenvia com uma imagem de verdade: aceito.
  await envio.getByLabel(/Comprovante/).setInputFiles(FOTO_PNG);
  await envio.getByRole('button', { name: 'Enviar para o RH' }).click();
  await expect(page.locator('.portal-avisos .alert-success')).toBeVisible();
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// Brindes (gestão) e permissões

test('Brindes: cadastrar com imagem, recusar imagem falsa, editar e excluir com resgates (desativa)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A imagem falsa é recusada com 422 de propósito.
  vigia.permitir(/status of 422 .*\/api\/rh\/brindes$/);
  const dialogos = aceitarDialogos(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/brindes');
  await expect(page.getByRole('heading', { name: 'Brindes', level: 1 })).toBeVisible();
  await expect(itemAtual(page)).toHaveText('Brindes');
  await page.getByRole('link', { name: /Novo brinde/ }).click();
  await expect(page).toHaveURL(/\/app\/rh\/brindes\/novo$/);
  // O formulário marca "Brindes" no menu, como o PHP ('page' => 'rewards'). Só depois
  // do título do formulário: antes dele a tela ainda pode ser a lista (revisão 1).
  await expect(page.getByRole('heading', { name: 'Novo Brinde', level: 1 })).toBeVisible();
  await expect(itemAtual(page)).toHaveText('Brindes');
  const nome = unico('Garrafa');
  await page.getByLabel('Nome').fill(nome);
  await page.getByLabel('Custo em pontos').fill('30');
  await page.getByLabel('Estoque').fill('2');
  await page.getByLabel(/Imagem \(JPG\/PNG/).setInputFiles(FOTO_FALSA);
  await page.getByRole('button', { name: /Cadastrar/ }).click();
  await expect(page.getByRole('alert')).toContainText('Imagem:');
  await expect(page).toHaveURL(/\/app\/rh\/brindes\/novo$/);
  await page.getByLabel(/Imagem \(JPG\/PNG/).setInputFiles(FOTO_PNG);
  await page.getByRole('button', { name: /Cadastrar/ }).click();
  await expect(aviso(page, 'Brinde cadastrado.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/rh\/brindes$/);
  const catalogo = page.getByRole('table', { name: 'Catálogo de brindes' });
  const linhaNova = catalogo.locator('tbody tr', { hasText: nome });
  // A imagem vem pela rota autenticada como data: (a CSP não deixa o <img> apontar à API).
  await expect(linhaNova.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  // Com o service worker no controle, a imagem (um download da API) e as listas passam por
  // ele e nada de /api fica guardado no cache do navegador.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect(linhaNova.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nomeDoCache of await caches.keys()) {
      const cache = await caches.open(nomeDoCache);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);

  await page.getByRole('link', { name: `Editar o brinde ${nome}` }).click();
  await expect(page.getByRole('heading', { name: 'Editar Brinde' })).toBeVisible();
  await expect(itemAtual(page)).toHaveText('Brindes');
  await expect(page.getByLabel('Nome')).toHaveValue(nome);
  await expect(page.getByRole('img', { name: 'Imagem atual do brinde' })).toBeVisible();
  await page.getByLabel('Custo em pontos').fill('35');
  await page.getByRole('switch', { name: /Ativo/ }).uncheck();
  await page.getByRole('button', { name: /Salvar/ }).click();
  await expect(aviso(page, 'Brinde atualizado.')).toBeVisible();
  await expect(catalogo.locator('tbody tr', { hasText: nome })).toContainText('Inativo');
  await expect(catalogo.locator('tbody tr', { hasText: nome })).toContainText('35 pts');

  // A caneca tem resgates: excluir só desativa (aviso amarelo, PHP RHD32).
  await page.getByRole('button', { name: `Excluir o brinde ${B.caneca.nome}` }).click();
  expect(dialogos).toContain('Excluir este brinde? (se houver resgates, ele será apenas desativado)');
  await expect(aviso(page, 'O brinde possui resgates e foi apenas desativado.')).toBeVisible();
  await expect(catalogo.locator('tbody tr', { hasText: B.caneca.nome })).toContainText('Inativo');
  // O novo, sem resgates, sai de verdade.
  await page.getByRole('button', { name: `Excluir o brinde ${nome}` }).click();
  await expect(aviso(page, 'Brinde excluído.')).toBeVisible();
  await expect(catalogo.locator('tbody tr', { hasText: nome })).toHaveCount(0);
  vigia.conferir();
});

test('permissões: gestor vê solicitações sem responder e não abre a gestão de brindes; funcionária vai ao portal', async ({
  browser,
}) => {
  const gestor = await browser.newPage();
  const vigia = vigiar(gestor);
  await entrar(gestor, 'rhGestor');
  await gestor.goto('/app/rh/solicitacoes');
  await expect(gestor.getByRole('heading', { name: 'Solicitações', level: 1 })).toBeVisible();
  // Sem requests.respond a lista só traz as do próprio funcionário (C/RequestController.php); o
  // gestor não tem vínculo: nenhuma, e nada para responder.
  await expect(gestor.getByText('Nenhuma solicitação.')).toBeVisible();
  await expect(gestor.locator('tbody tr', { hasText: RH_D_E2E.solicitacao.assunto })).toHaveCount(0);
  await expect(gestor.getByRole('button', { name: /^Aprovar/ })).toHaveCount(0);
  // A ação escondida também é recusada pelo servidor.
  const id = await linha<{ id: number }>('SELECT id FROM rh_requests WHERE subject = ?', [
    RH_D_E2E.solicitacao.assunto,
  ]);
  const r = await chamarApi(gestor, 'POST', `/rh/solicitacoes/${id?.id}/resposta`, {
    status: 'aprovada',
    resposta: '',
  });
  expect(r.status).toBe(403);
  const menu = gestor.getByRole('complementary', { name: 'Menu: RH' });
  await expect(menu.getByRole('link', { name: 'Brindes', exact: true })).toBeVisible();
  await gestor.goto('/app/rh/brindes');
  await expect(gestor.getByText(SEM_PERMISSAO)).toBeVisible();
  vigia.conferir();
  await gestor.close();

  const func = await browser.newPage();
  await entrar(func, 'rhFuncionaria');
  await func.goto('/app/rh/brindes');
  await expect(func).toHaveURL(/\/app\/rh\/minha-area#brindes$/);
  await expect(aba(func, 'Brindes')).toHaveAttribute('aria-selected', 'true');
  await func.goto('/app/rh/painel');
  await expect(func.getByText(SEM_PERMISSAO)).toBeVisible();
  await func.close();
});

// ---------------------------------------------------------------------------
// Dashboard e busca

test('Dashboard: cartões, gráficos sob a CSP e links só para quem tem a chave do destino', async ({
  browser,
}) => {
  const rh = await browser.newPage();
  const vigia = vigiar(rh);
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh/painel');
  await expect(rh.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(itemAtual(rh)).toHaveText('Dashboard');
  for (const r of ['Ativos', 'Afastados', 'Vencidos'])
    await expect(rh.getByText(r, { exact: true })).toBeVisible();
  // O ícone do cartão "Ativos" se vê sobre o fundo claro (revisão 1, web1-07): com o
  // "bg-primary bg-opacity-10" do PHP, o .bg-primary do portal (!important) pintava o
  // quadrado da cor do ícone (1:1).
  const icone = await rh
    .locator('.stat-card')
    .filter({ has: rh.getByText('Ativos', { exact: true }) })
    .locator('.stat-icon i')
    .evaluate((el) => {
      const fundos: string[] = [];
      for (let n: Element | null = el; n; n = n.parentElement)
        fundos.push(getComputedStyle(n).backgroundColor);
      return { cor: getComputedStyle(el).color, fundos };
    });
  expect(contraste(icone.cor, fundoComposto(icone.fundos)), 'ícone de Ativos').toBeGreaterThanOrEqual(3);
  await expect(rh.getByText('Vacinas dos funcionários')).toBeVisible();
  for (const g of [
    'Funcionários ativos por departamento',
    'Funcionários ativos por tipo de contrato',
    'Vencimentos nos próximos 6 meses',
  ]) {
    await expect(rh.getByRole('img', { name: g })).toBeVisible();
  }
  const prox = rh.getByRole('table', { name: 'Vencimentos próximos' });
  await expect(prox).toContainText('ASO periódico (e2e)');
  await expect(rh.getByRole('link', { name: 'Ver todos', exact: true })).toHaveAttribute(
    'href',
    '/app/rh/vencimentos',
  );
  await expect(rh.getByRole('link', { name: 'Ver Agenda' })).toBeVisible();
  await expect(rh.getByText(RH_E2E.compromisso)).toBeVisible();
  // parte (c): início — os blocos da (c) no painel (preset "RH": vagas, aniversariantes e candidatos).
  await expect(rh.getByText('Vagas Abertas', { exact: true })).toBeVisible();
  await expect(rh.getByText('Vagas abertas', { exact: true })).toBeVisible();
  await expect(rh.getByRole('heading', { name: /^Aniversariantes — / })).toBeVisible();
  await expect(rh.getByRole('link', { name: 'Ver Todos', exact: true })).toHaveAttribute(
    'href',
    '/app/rh/aniversariantes',
  );
  await expect(rh.getByRole('heading', { name: 'Candidatos por Status' })).toBeVisible();
  // Sem complaints.view, nada de "Denúncias em aberto".
  await expect(rh.getByText('Denúncias em aberto')).toHaveCount(0);
  // parte (c): fim
  await prox.getByRole('link', { name: F.ana.nome }).click();
  await expect(rh).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  vigia.conferir();
  await rh.close();

  // Visualizador: os blocos sem chave aparecem (como no PHP), mas sem os links para telas que ele
  // não abre (XR313) e sem o cartão das vacinas (vaccines.view).
  const vis = await browser.newPage();
  const vigia2 = vigiar(vis);
  await entrar(vis, 'rhVisualizador');
  await vis.goto('/app/rh');
  await expect(vis).toHaveURL(/\/app\/rh\/painel$/);
  await expect(vis.getByText('Ativos', { exact: true })).toBeVisible();
  const proxVis = vis.getByRole('table', { name: 'Vencimentos próximos' });
  await expect(proxVis).toContainText('ASO periódico (e2e)');
  // employees.view: o nome leva à ficha; sem expirations.view nem schedules.view, nada de
  // "Ver todos" nem "Ver Agenda".
  await expect(proxVis.getByRole('link', { name: F.ana.nome })).toBeVisible();
  await expect(vis.getByRole('link', { name: 'Ver todos', exact: true })).toHaveCount(0);
  await expect(vis.getByRole('link', { name: 'Ver Agenda' })).toHaveCount(0);
  await expect(vis.getByText('Vacinas dos funcionários')).toHaveCount(0);
  vigia2.conferir();
  await vis.close();
});

test.describe('carga1-vc-01: o bloco de vacinas indisponível não derruba o painel', () => {
  // O service worker atende os pedidos antes do page.route.
  test.use({ serviceWorkers: 'block' });

  test('vagas lotadas: o painel abre, o cartão das vacinas diz que está indisponível e "Tentar de novo" traz a contagem', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    // A resposta de verdade, com o bloco de vacinas como a API manda quando as vagas das
    // leituras pesadas estão lotadas (null); o pedido seguinte passa direto.
    let lotado = true;
    await page.route(/\/app\/api\/rh\/painel$/, async (rota) => {
      if (!lotado || rota.request().method() !== 'GET') return rota.continue();
      lotado = false;
      const resposta = await rota.fetch();
      const corpo = (await resposta.json()) as RH.PainelResposta;
      await rota.fulfill({
        response: resposta,
        json: { ...corpo, blocos: { ...corpo.blocos, vacinas: null } },
      });
    });
    await entrar(page, 'rhCompleto');
    await page.goto('/app/rh/painel');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
    // O resto do painel está lá (antes, um 503 trocava a tela inteira pela página de erro).
    for (const r of ['Ativos', 'Afastados', 'Vencidos'])
      await expect(page.getByText(r, { exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Vencimentos próximos' })).toBeVisible();
    const cartao = page.locator('[data-teste="vacinas-indisponivel"]');
    await expect(cartao).toContainText('Vacinas dos funcionários');
    await expect(cartao.getByRole('status')).toContainText(RH.MENSAGENS_APP_RH_D.vacinasIndisponiveis);
    // Sem link para /rh/vacinas (a mesma leitura pesada que estava lotada) e sem números falsos.
    await expect(cartao.getByRole('link')).toHaveCount(0);
    await expect(cartao).not.toContainText('com vacina vencida');
    const pedido = page.waitForResponse(
      (r) => r.url().endsWith('/app/api/rh/painel') && r.request().method() === 'GET',
    );
    await cartao.getByRole('button', { name: RH.MENSAGENS_APP_RH_D.tentarDeNovo }).click();
    expect((await pedido).status()).toBe(200);
    await expect(cartao).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Vacinas dos funcionários/ })).toContainText(
      'com vacina vencida',
    );
    await page.unrouteAll({ behavior: 'wait' });
    vigia.conferir();
  });
});

test('busca global: Ctrl+K, setas e Enter, termo só no corpo do POST e nada de CPF', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/funcionarios');
  const antes = page.getByRole('link', { name: 'Funcionários', exact: true }).first();
  await antes.focus();
  await page.keyboard.press('Control+k');
  const janela = page.getByRole('dialog', { name: 'Busca global do RH' });
  await expect(janela).toBeVisible();
  const campo = janela.getByRole('combobox', { name: 'Buscar no RH' });
  await expect(campo).toBeFocused();
  await expect(janela.getByText('Digite ao menos 2 caracteres para buscar.')).toBeVisible();
  // A região de status, sempre montada, diz o estado ao leitor de tela (revisão 1, web1-05).
  const status = janela.getByRole('status');
  await expect(status).toHaveText('Digite ao menos 2 caracteres para buscar.');

  const pedido = page.waitForRequest((r) => r.url().endsWith('/app/api/rh/busca') && r.method() === 'POST');
  await campo.pressSequentially('Exemplo');
  const req = await pedido;
  expect(req.url()).not.toContain('Exemplo');
  expect(req.postDataJSON()).toEqual({ termo: 'Exemplo' });
  const opcao = janela.getByRole('option', { name: new RegExp(F.ana.nome.replace(/[()]/g, '\\$&')) }).first();
  await expect(opcao).toBeVisible();
  await expect(opcao.locator('mark').first()).toHaveText('Exemplo');
  const total = await janela.getByRole('option').count();
  await expect(status).toHaveText(total === 1 ? '1 resultado' : `${total} resultados`);
  // Com resultados na tela, Tab e Shift+Tab não saem da janela; a página atrás fica
  // inerte e a janela vai num portal fora dela (revisão 1, web1-01).
  for (const tecla of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(tecla);
    await expect(campo).toBeFocused();
  }
  expect(await page.locator('#raiz').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  await expect(page.locator('#raiz [role="dialog"]')).toHaveCount(0);
  // Nenhum CPF (com ou sem máscara) na janela.
  const texto = (await janela.textContent()) ?? '';
  expect(texto).not.toContain(F.ana.cpf);
  expect(texto).not.toContain(F.ana.cpf.replace(/\D/g, ''));

  // Esc fecha e o foco volta para onde estava (e a página deixa de ser inerte).
  await page.keyboard.press('Escape');
  await expect(janela).toHaveCount(0);
  await expect(antes).toBeFocused();
  expect(await page.locator('#raiz').evaluate((el) => (el as HTMLElement).inert)).toBe(false);

  // Reabre, setas e Enter levam à ficha.
  await page.keyboard.press('Control+k');
  await campo.fill('Exemplo');
  await expect(janela.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(janela).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/rh\/(funcionarios|vencimentos)\/\d+$/);

  // O termo curto não consulta; o que não existe mostra o vazio.
  await page.keyboard.press('Control+k');
  await campo.fill('zzzz-nada-e2e');
  await expect(janela.getByText('Nenhum resultado encontrado.')).toBeVisible();
  await page.keyboard.press('Escape');
  vigia.conferir();
});

// parte (c): início — o grupo "Candidatos" da busca (docs/porte-rh-parte-d.md §12.2; XR309, XR329).
test('busca: o grupo Candidatos acha pelo nome (nunca pelo e-mail), mostra "vaga · status" e leva ao banco de talentos', async ({
  page,
}) => {
  const banco = abrirBanco();
  const sufixo = Date.now().toString(36);
  const termo = `Busca D6 ${sufixo}`;
  const nome = `Candidata ${termo} (e2e)`;
  const email = `e2e.d6.busca.${sufixo}@example.com`;
  const tituloDaVaga = `Vaga da busca D6 ${sufixo} (e2e)`;
  let vaga = 0;
  try {
    const [v] = (await banco.pool.query(
      "INSERT INTO rh_recruitment_jobs (title, description, status) VALUES (?, 'Descrição fictícia.', 'aberta')",
      [tituloDaVaga],
    )) as unknown as [{ insertId: number }];
    vaga = v.insertId;
    const [c] = (await banco.pool.query(
      `INSERT INTO rh_candidates (job_id, full_name, email, area, status, in_talent_pool)
       VALUES (?, ?, ?, 'Enfermagem', 'em_andamento', 1)`,
      [vaga, nome, email],
    )) as unknown as [{ insertId: number }];
    const candidata = c.insertId;

    const vigia = vigiar(page);
    await entrar(page, 'rhCompleto');
    await page.goto('/app/rh/painel');
    await expect(page.locator('main .stat-card').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    const janela = page.getByRole('dialog', { name: 'Busca global do RH' });
    const campo = janela.getByRole('combobox', { name: 'Buscar no RH' });
    const resposta = page.waitForResponse(
      (r) => r.url().endsWith('/app/api/rh/busca') && r.request().method() === 'POST',
    );
    await campo.fill(termo);
    const corpo = await (await resposta).text();
    // O e-mail não sai no JSON (cada item leva só o nome, o subtítulo e o destino).
    expect(corpo).not.toContain(email);
    const grupo = janela.getByRole('group', { name: 'Candidatos' });
    const opcao = grupo.getByRole('option');
    await expect(opcao).toHaveCount(1);
    await expect(opcao).toContainText(nome);
    // O subtítulo como o PHP: "vaga · Status" (ucfirst, _ → espaço).
    await expect(opcao.locator('.rh-busca-sub')).toHaveText(`${tituloDaVaga} · Em andamento`);
    await expect(opcao).toHaveAttribute('aria-selected', 'true');
    await expect(janela.getByRole('status')).toHaveText('1 resultado');
    // O e-mail não é critério (XR309): pelo e-mail inteiro, nada.
    await campo.fill(email);
    await expect(janela.getByText('Nenhum resultado encontrado.')).toBeVisible();
    // Enter leva à ficha do banco de talentos (talent_pool.view e a candidata no banco; XR329).
    await campo.fill(termo);
    await expect(opcao).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(janela).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/app/rh/banco-de-talentos/${candidata}$`));
    await expect(page.getByText(nome).first()).toBeVisible();
    vigia.conferir();
  } finally {
    if (vaga) {
      await banco.pool.query('DELETE FROM rh_candidates WHERE job_id = ?', [vaga]);
      await banco.pool.query('DELETE FROM rh_recruitment_jobs WHERE id = ?', [vaga]);
    }
    await banco.encerrar();
  }
});
// parte (c): fim

test('busca: o botão Buscar do Dashboard abre a janela (sem teclado); sem chave da busca o atalho não faz nada', async ({
  browser,
}) => {
  const rh = await browser.newPage();
  await entrar(rh, 'rhCompleto');
  await rh.goto('/app/rh/painel');
  await rh.getByRole('button', { name: /Buscar/ }).click();
  await expect(rh.getByRole('dialog', { name: 'Busca global do RH' })).toBeVisible();
  // Clicar fora fecha.
  await rh.mouse.click(5, 5);
  await expect(rh.getByRole('dialog', { name: 'Busca global do RH' })).toHaveCount(0);
  await rh.close();

  const func = await browser.newPage();
  await entrar(func, 'rhFuncionaria');
  await func.goto('/app/rh/minha-area');
  await func.keyboard.press('Control+k');
  await func.waitForTimeout(300);
  await expect(func.getByRole('dialog', { name: 'Busca global do RH' })).toHaveCount(0);
  const r = await chamarApi(func, 'POST', '/rh/busca', { termo: 'Exemplo' });
  expect(r.status).toBe(403);
  await func.close();
});

// ---------------------------------------------------------------------------
// Celular

test('celular (390 px): Minha Área, Solicitações, Brindes e Dashboard sem rolagem horizontal', async ({
  browser,
}) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const func = await contexto.newPage();
  const vigia = vigiar(func);
  await entrar(func, 'rhFuncionaria');
  for (const hash of ['inicio', 'ferias', 'solicitacoes', 'brindes', 'vacinas']) {
    await func.goto(`/app/rh/minha-area#${hash}`);
    await expect(func.getByRole('tablist', { name: 'Minha Área' })).toBeVisible();
    await expect(func.locator('#painel-minha-area')).toBeVisible();
    await semRolagemHorizontal(func);
  }
  vigia.conferir();
  await contexto.close();

  const contexto2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const rh = await contexto2.newPage();
  const vigia2 = vigiar(rh);
  await entrar(rh, 'rhCompleto');
  for (const rota of ['/app/rh/solicitacoes', '/app/rh/brindes', '/app/rh/brindes/novo', '/app/rh/painel']) {
    await rh.goto(rota);
    await expect(rh.locator('h1').first()).toBeVisible();
    await semRolagemHorizontal(rh);
  }
  await rh.getByRole('button', { name: /Buscar/ }).click();
  await rh.getByRole('combobox', { name: 'Buscar no RH' }).fill('Exemplo');
  await expect(rh.getByRole('option').first()).toBeVisible();
  await semRolagemHorizontal(rh);
  vigia2.conferir();
  await contexto2.close();
});
