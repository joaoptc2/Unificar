/**
 * Meu espaço e Assistente — revisão 2 (docs/porte-meu-espaco.md, "Revisão,
 * rodada 2"): cada teste prende um achado da revisão.
 *
 * - fid2-01: a hora das mensagens é a de São Paulo em qualquer fuso do
 *   aparelho (o mock usa o formato real da API); fid2-07: o tamanho do anexo
 *   com o separador de milhar; carga2-04: o aviso do HTML grande demais.
 * - web2-03: o boletim de tabela de largura fixa não fica espremido (390 e
 *   1 280 px).
 * - web2-04: a semana inteira da agenda do mês cabe no celular.
 * - web2-05: "Editar" no fim da lista de notas e de formulários leva ao
 *   formulário, com o foco no título.
 * - web2-06: a recusa da gravação chega à tela (agenda no celular, construtor
 *   longo).
 * - web2-07, web2-08, web2-09: o foco pelo teclado não cai no <body> no
 *   Assistente, na navegação da agenda, no Arquivar, no Reabrir e no Aceitar.
 * - web2-10: sair do construtor com perguntas digitadas pergunta antes.
 * - web2-13: o "Modelo" da Administração acompanha a lista em edição.
 * - web2-14: os campos de porta e de criptografia do IMAP e do SMTP têm nomes
 *   distintos.
 * - web2-01, web2-02, web2-12 (exclusivo: troca o tema do portal): a prévia
 *   do Assistente, o corpo do e-mail, a pílula marcada e a mensagem aberta na
 *   lista acima do mínimo nos temas claro, escuro e automático.
 *
 * Nada sai da máquina: a API de IA e a caixa de e-mail são respondidas no
 * navegador (page.route). Dados fictícios.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { Meu } from '@unificar/shared';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { limparMeu } from './apoio/meu';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
const ids = { ana: 0, bia: 0 };
const N = Meu.NOVAS_MENSAGENS_MEU;

async function idDe(usuario: string): Promise<number> {
  const [l] = (await banco.pool.query('SELECT id FROM users WHERE username = ?', [usuario])) as unknown as [
    { id: number }[],
  ];
  return Number(l[0]!.id);
}

test.beforeAll(async () => {
  ids.ana = await idDe('e2e_meu_ana');
  ids.bia = await idDe('e2e_meu_bia');
});
test.afterAll(async () => {
  await banco.encerrar();
});

// As respostas simuladas (page.route) só valem para o que a página pede.
test.use({ serviceWorkers: 'block' });

async function pedido(titulo: string): Promise<number> {
  const [r] = (await banco.pool.query(
    `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao)
     VALUES (?, ?, ?, 'normal', 'pendente')`,
    [ids.bia, ids.ana, titulo],
  )) as unknown as [{ insertId: number }];
  return r.insertId;
}

/** O assistente ligado pela API da administração, com chave e modelo fictícios. */
async function ligarAssistente(browser: Browser): Promise<void> {
  const adm = await browser.newContext();
  const pAdm = await adm.newPage();
  await entrar(pAdm, 'admin');
  const r = await chamarApi(pAdm, 'PUT', '/admin/assistente', {
    ativo: '1',
    chave: 'chave-ficticia-e2e-0003',
    remover_chave: '',
    modelo: 'modelo-teste-a',
    teto: '0',
    modelos: [{ id: 'modelo-teste-a', rotulo: 'Modelo de teste A', entrada: 300, saida: 1500 }],
  });
  expect(r.status).toBe(200);
  await adm.close();
}

const CONTA: Meu.ContaResposta = {
  configurada: true,
  host: 'imap.example.com',
  porta: 993,
  seguranca: 'ssl',
  usuario: 'e2e_meu_ana@example.com',
  caixa: 'INBOX',
  smtpHost: 'smtp.example.com',
  smtpPorta: 465,
  smtpSeg: 'ssl',
  ultimoOk: null,
  aberta: true,
  conexaoSegura: true,
};
const DE = { nome: 'Carla Fictícia', email: 'carla@example.com' };

/** A caixa aberta e uma mensagem (uid 7), respondidas no navegador no formato real da API. */
async function simularCaixa(page: Page, mensagem: Partial<Meu.MensagemLida> = {}): Promise<void> {
  await page.route('**/app/api/meu/email', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CONTA) }),
  );
  await page.route('**/app/api/meu/email/mensagens', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        mensagens: [{ uid: 7, de: DE, assunto: 'Escala (e2e)', data: '2026-12-16 15:30:00', lida: false }],
        erro: null,
        trancou: false,
      } satisfies Meu.ListaEmailResposta),
    }),
  );
  const corpo: Meu.MensagemLida = {
    uid: 7,
    de: DE,
    para: 'e2e_meu_ana@example.com',
    assunto: 'Escala (e2e)',
    data: '2026-12-16 15:30:00',
    html: '<p>Texto da mensagem.</p>',
    texto: 'Texto da mensagem.',
    anexos: [],
    truncada: false,
    imagensBloqueadas: false,
    htmlGrandeDemais: false,
    assuntoResposta: 'Re: Escala (e2e)',
    citacao: '> Texto da mensagem.',
    ...mensagem,
  };
  await page.route('**/app/api/meu/email/mensagens/7', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) }),
  );
}

test.describe('telas da revisão 2', () => {
  test.beforeAll(async () => limparMeu(banco.pool));
  test.afterEach(async () => limparMeu(banco.pool));

  test('fid2-01, fid2-07 e carga2-04: hora de São Paulo num aparelho em Manaus; anexo com milhar; aviso do HTML grande', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ timezoneId: 'America/Manaus', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'meuAna');
    await simularCaixa(page, {
      html: null,
      htmlGrandeDemais: true,
      anexos: [{ nome: 'escala.pdf', tipo: 'application/pdf', bytes: 1000 }],
    });
    await page.goto('/app/meu/email?ver=7');
    const lista = page.getByRole('region', { name: 'Mensagens' });
    // Antes: o Date.parse lia o texto como hora local do aparelho (16:30 em Manaus).
    await expect(lista).toContainText('16/12 15:30');
    await expect(page.getByRole('article')).toContainText('16/12/2026 15:30');
    await expect(page.getByText('(1.000 B)')).toBeVisible();
    await expect(page.getByText(N.htmlGrandeDemais)).toBeVisible();
    await expect(page.locator('.meu-email-texto')).toHaveText('Texto da mensagem.');
    vigia.conferir();
    await ctx.close();
  });

  for (const largura of [390, 1280]) {
    test(`web2-03: o boletim de largura fixa não fica espremido (${largura} px)`, async ({ page }) => {
      const vigia = vigiar(page);
      await page.setViewportSize({ width: largura, height: 900 });
      await entrar(page, 'meuAna');
      const gif = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      await simularCaixa(page, {
        html:
          `<table width="600" style="width:600px"><tr><td width="240"><img src="${gif}" width="240" height="120"></td>` +
          '<td style="padding:8px" data-g1="1">Reunião geral da equipe de enfermagem na quinta-feira (e2e)</td></tr></table>' +
          `<table width="680"><tr><td><img src="${gif}" width="600" height="80"></td>` +
          '<td style="padding:8px" data-f1="1">Coluna estreita (e2e)</td></tr></table>',
      });
      await page.goto('/app/meu/email?ver=7');
      const g1 = (await page.locator('[data-g1]').boundingBox())!;
      const f1 = (await page.locator('[data-f1]').boundingBox())!;
      // Antes: 74 px (390) e 296 px (1 280), com "Reuniã/o geral/..."; a coluna estreita, 16 px.
      expect(g1.width).toBeGreaterThan(330);
      expect(g1.height).toBeLessThan(130);
      expect(f1.width).toBeGreaterThan(50);
      vigia.conferir();
    });
  }

  test('web2-04: a semana inteira da agenda do mês cabe no celular, sem rolagem', async ({ page }) => {
    const vigia = vigiar(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/agenda');
    const tabela = page.locator('table.agenda-mes');
    // Antes: Sex, Sáb e Dom fora da tela, atrás de uma rolagem interna (min-width: 560px).
    for (const dia of ['Seg', 'Sex', 'Sáb', 'Dom']) {
      await expect(tabela.locator('th').filter({ hasText: dia })).toBeInViewport({ ratio: 1 });
    }
    const caixa = await tabela.evaluate((t) => [t.scrollWidth, t.parentElement!.clientWidth]);
    expect(caixa[0]).toBeLessThanOrEqual(caixa[1]! + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    vigia.conferir();
  });

  test('web2-05: "Editar" no fim da lista abre o formulário à vista, com o foco no título (notas e formulários)', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    for (let i = 1; i <= 30; i++) {
      await banco.pool.query("INSERT INTO meu_notas (user_id, titulo, conteudo) VALUES (?, ?, 'Corpo.')", [
        ids.ana,
        `Nota ${i} (e2e)`,
      ]);
    }
    for (let i = 1; i <= 25; i++) {
      await banco.pool.query('INSERT INTO meu_formularios (user_id, titulo, ativo) VALUES (?, ?, 1)', [
        ids.ana,
        `Formulário ${String(i).padStart(2, '0')} (e2e)`,
      ]);
    }
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/notas');
    const ultimaNota = page.getByRole('link', { name: /^Editar nota / }).last();
    await ultimaNota.scrollIntoViewIfNeeded();
    await ultimaNota.click();
    // Antes: o formulário ficava 3 780 px acima, com o foco parado no link.
    await expect(page.locator('#form-nota-titulo')).toHaveText('Editar nota');
    await expect(page.locator('#form-nota-titulo')).toBeInViewport();
    await expect(page.locator('#n_titulo')).toBeFocused();
    await expect(page.locator('#n_titulo')).toBeInViewport();

    await page.goto('/app/meu/formularios');
    const ultimoForm = page.getByRole('link', { name: /^Editar Formulário/ }).last();
    await ultimoForm.scrollIntoViewIfNeeded();
    await ultimoForm.click();
    await expect(page.locator('#f_titulo')).toBeFocused();
    await expect(page.locator('#f_titulo')).toBeInViewport();
    vigia.conferir();
  });

  test('web2-06: a recusa da gravação chega à tela (agenda no celular; construtor com várias perguntas)', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 422/);
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/agenda');
    await page.locator('#e_titulo').fill('   ');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    // Antes: o aviso ficava 687 px acima do topo da janela.
    await expect(page.getByText(Meu.MENSAGENS_MEU.informeTituloEDia)).toBeInViewport();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/app/meu/formularios?novo=1');
    await page.locator('#f_titulo').fill('   ');
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.getByLabel('6 pergunta(s)')).toBeVisible();
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByText(Meu.MENSAGENS_MEU.formularioSemTitulo)).toBeInViewport();
    vigia.conferir();
  });

  test('web2-07: no Assistente, "Revisar" e "Enviar" pelo teclado não jogam o foco no <body>', async ({
    page,
    browser,
  }) => {
    await ligarAssistente(browser);
    const vigia = vigiar(page);
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/assistente?funcao=organizar');
    await page.route('**/app/api/meu/assistente/previa', async (rota) => {
      await new Promise((r) => setTimeout(r, 500));
      await rota.continue();
    });
    await page.route('**/app/api/meu/assistente/envio', (rota) =>
      rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          resposta: '- tarefa fictícia (e2e)',
          enviado: '',
          saldoCentavos: null,
        } satisfies Meu.EnvioResposta),
      }),
    );
    await page.getByLabel('Sua anotação').fill('comprar café e revisar a escala (e2e)');
    await page.getByRole('button', { name: 'Revisar o que será enviado' }).focus();
    await page.keyboard.press('Enter');
    // Antes: o botão era desabilitado com o foco, e o foco ia para o <body>.
    const previa = page.getByLabel('O que será enviado');
    await expect(previa).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Resposta' })).toBeFocused();
    await expect(page.locator('section[aria-live="polite"]')).toContainText('tarefa fictícia (e2e)');
    vigia.conferir();
  });

  test('web2-08: Anterior, Próximo e a troca de vista da agenda mantêm o foco e a tela', async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/agenda');
    const proximo = page.getByRole('link', { name: 'Próximo' });
    const rotulo = page.locator('span[aria-live="polite"]');
    const antes = await rotulo.innerText();
    await proximo.focus();
    await page.keyboard.press('Enter');
    await expect(rotulo).not.toHaveText(antes);
    // Antes: a tela inteira virava "Carregando…" e o foco caía no <body>.
    await expect(proximo).toBeFocused();
    await page.route('**/app/api/meu/agenda?**', async (rota) => {
      await new Promise((r) => setTimeout(r, 800));
      await rota.continue();
    });
    const semana = page
      .getByRole('group', { name: 'Modo de visualização' })
      .getByRole('link', { name: 'Semana' });
    await semana.focus();
    await page.keyboard.press('Enter');
    // Durante a troca a navegação e o título continuam na tela.
    await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible();
    await expect(proximo).toBeVisible();
    await expect(semana).toHaveAttribute('aria-current', 'page');
    await expect(semana).toBeFocused();
    vigia.conferir();
  });

  test('web2-09: Arquivar nota, Reabrir tarefa e Aceitar pedido levam o foco a um lugar com sentido', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    for (const t of ['NotaF 1 (e2e)', 'NotaF 2 (e2e)', 'NotaF 3 (e2e)']) {
      await banco.pool.query("INSERT INTO meu_notas (user_id, titulo, conteudo) VALUES (?, ?, 'Corpo.')", [
        ids.ana,
        t,
      ]);
    }
    await banco.pool.query(
      "INSERT INTO meu_tarefas (user_id, titulo, situacao, concluida_em) VALUES (?, 'Tarefa feita (e2e)', 'concluida', NOW())",
      [ids.ana],
    );
    const id = await pedido('Pedido para aceitar (e2e)');
    await entrar(page, 'meuAna');

    await page.goto('/app/meu/notas');
    const arquivar = page.getByRole('button', { name: /^Arquivar NotaF/ });
    await expect(arquivar).toHaveCount(3);
    const primeiro = (await arquivar.first().getAttribute('aria-label'))!;
    await page.getByRole('button', { name: primeiro }).focus();
    await page.keyboard.press('Enter');
    await expect(arquivar).toHaveCount(2);
    // Antes: o foco caía no <body>.
    await expect(page.locator('[data-arquivar]:focus')).toHaveCount(1);
    await expect(page.locator('#notas-anuncio')).toHaveText(
      `Nota arquivada: ${primeiro.replace(/^Arquivar /, '')}`,
    );

    await page.goto('/app/meu/tarefas');
    await page.getByRole('button', { name: 'Reabrir Tarefa feita (e2e)' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Concluir Tarefa feita (e2e)' })).toBeFocused();
    await expect(page.locator('#tarefas-anuncio')).toHaveText('Tarefa reaberta: Tarefa feita (e2e)');

    await page.goto(`/app/meu/solicitacoes?ver=${id}`);
    await page.getByRole('button', { name: 'Aceitar (vira tarefa minha)' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Aceitar (vira tarefa minha)' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Pedido para aceitar (e2e)' })).toBeFocused();
    vigia.conferir();
  });

  test('web2-10: sair do construtor com perguntas digitadas pergunta antes; depois de salvar, não', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/formularios?novo=1');
    await page.locator('#f_titulo').fill('Pedido de material (e2e)');
    await page.getByLabel('Texto da pergunta 1').fill('Qual material? (e2e)');
    const perguntas: string[] = [];
    page.on('dialog', (d) => {
      perguntas.push(d.message());
      void d.dismiss();
    });
    await page.locator('a[href="/app/meu/notas"]').first().click();
    // Antes: a navegação acontecia sem pergunta nenhuma.
    await expect.poll(() => perguntas.length).toBe(1);
    await expect(page).toHaveURL(/\/app\/meu\/formularios\?novo=1$/);
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/meu\/formularios$/);
    await page.locator('a[href="/app/meu/notas"]').first().click();
    await expect(page).toHaveURL(/\/app\/meu\/notas$/);
    expect(perguntas).toHaveLength(1);
    vigia.conferir();
  });

  test('web2-13: o "Modelo" da Administração › Assistente acompanha a lista em edição', async ({
    page,
    browser,
  }) => {
    await ligarAssistente(browser);
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    await page.goto('/app/admin/assistente');
    const modelo = page.getByLabel('Modelo', { exact: true });
    await expect(modelo.locator('option')).toHaveText(['Modelo de teste A']);
    await page.getByRole('button', { name: 'Mais um modelo' }).click();
    await page.getByLabel('Identificador do modelo 2').fill('modelo-teste-b');
    await page.getByLabel('Rótulo do modelo 2').fill('Modelo de teste B');
    // Antes: as opções vinham da lista gravada, e o B só aparecia depois de salvar.
    await expect(modelo.locator('option')).toHaveText(['Modelo de teste A', 'Modelo de teste B']);
    await modelo.selectOption('modelo-teste-b');
    await page.getByLabel('Identificador do modelo 2').fill('');
    await expect(page.getByText('O modelo escolhido não está mais na lista')).toBeVisible();
    vigia.conferir();
  });

  test('web2-14: porta e criptografia do IMAP e do SMTP têm nomes distintos para o leitor de tela', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/email');
    for (const nome of ['Porta do IMAP', 'Porta do SMTP', 'Cripto do IMAP', 'Cripto do SMTP']) {
      await expect(page.getByLabel(nome, { exact: true })).toHaveCount(1);
    }
    await expect(page.getByLabel('Porta', { exact: true })).toHaveCount(0);
    vigia.conferir();
  });
});

const MODOS = [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const;

test(
  'web2-01, web2-02 e web2-12: prévia do Assistente, corpo do e-mail, pílula marcada e mensagem aberta acima do mínimo nos três temas',
  { tag: EXCLUSIVO_TAG },
  async ({ browser }) => {
    test.slow();
    await guardarAparencia(banco.pool);
    try {
      await limparMeu(banco.pool);
      await ligarAssistente(browser);
      await pedido('Pedido para o tema (e2e)');
      const falhas: string[] = [];
      for (const { modo, aparelho } of MODOS) {
        await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
        const ctx = await browser.newContext({
          viewport: { width: 1280, height: 900 },
          colorScheme: aparelho,
          serviceWorkers: 'block',
        });
        const page = await ctx.newPage();
        const vigia = vigiar(page);
        await entrar(page, 'meuAna');
        await page.goto('/app/meu/assistente?funcao=resumir');
        await expect(page.locator('pre.meu-previa')).toContainText('Pedido para o tema (e2e)');
        for (const m of abaixoDoMinimo(await medirContraste(page, 'main'))) {
          falhas.push(`Assistente (${modo}): ${m.onde} ${m.razao.toFixed(2)}:1`);
        }
        await simularCaixa(page, {
          html:
            '<p style="color:#222222">Texto escuro do remetente (e2e)</p>' +
            '<table style="background-color:#ffffff" width="100%"><tr><td>Célula sem cor de texto (e2e)</td></tr></table>',
        });
        await page.goto('/app/meu/email?ver=7');
        await expect(page.locator('.meu-email-corpo')).toContainText('Célula sem cor de texto (e2e)');
        for (const m of abaixoDoMinimo(await medirContraste(page, 'main'))) {
          falhas.push(`E-mail (${modo}): ${m.onde} ${m.razao.toFixed(2)}:1`);
        }
        vigia.conferir();
        await ctx.close();
      }
      // Antes: 1,17:1 na prévia e no texto do remetente, 1,24:1 na célula branca, 3,92:1 na pílula e 3,75:1 na mensagem aberta.
      expect(falhas).toEqual([]);
    } finally {
      await limparMeu(banco.pool);
      await devolverAparencia(banco.pool);
    }
  },
);
