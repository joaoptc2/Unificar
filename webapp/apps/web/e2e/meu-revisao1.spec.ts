/**
 * Meu espaço e Assistente — revisão 1 (docs/porte-meu-espaco.md, "Revisão,
 * rodada 1"): cada teste prende um achado da revisão das telas.
 *
 * - web1-01: o "Resumir" não fica preso em "Montando o texto…" depois de
 *   enviar nem depois da prévia vencida (409).
 * - web1-02/web1-03: na Administração › Assistente o aviso do "Salvar" chega
 *   à tela no celular, e o "Testar a conexão" trava e diz que está testando.
 * - web1-04: no celular o detalhe da solicitação abre à vista, com o foco no
 *   título, e o "Fechar" devolve o foco ao pedido da lista.
 * - seg1-02: um position: fixed do corpo da mensagem fica preso na caixa
 *   (não cobre a tela nem o "Responder").
 * - web1-05: o resultado do "Responder" do e-mail aparece junto do
 *   formulário e o corpo enviado sai do campo.
 * - web1-06: depois do "Concluir" o foco vai para a tarefa seguinte, com o
 *   anúncio na região viva.
 * - carga1-05 estendido: notas e tarefas abertas em páginas, com "Ver mais"
 *   e o total de abertas no topo.
 * - web1-08/web1-09 (exclusivo: troca o tema de todo o portal): o título da
 *   nota colorida no Hoje e o número do dia com compromisso na visão do ano
 *   passam de 4,5:1 nos temas claro, escuro e automático com aparelho escuro.
 *
 * Nada sai da máquina: a API de IA e a caixa de e-mail são respondidas no
 * navegador (page.route), como no meu-assistente.spec.ts. Dados fictícios.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { Meu } from '@unificar/shared';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { contraste, coresDe } from './apoio/contraste';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { limparMeu } from './apoio/meu';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
const ids = { ana: 0, bia: 0 };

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
    chave: 'chave-ficticia-e2e-0002',
    remover_chave: '',
    modelo: 'modelo-teste-a',
    teto: '0',
    modelos: [{ id: 'modelo-teste-a', rotulo: 'Modelo de teste A', entrada: 300, saida: 1500 }],
  });
  expect(r.status).toBe(200);
  await adm.close();
}

// Os testes das telas limpam o Meu espaço das contas do e2e antes e depois; o
// exclusivo (no fim) roda em outro projeto e não apaga o que estes usam.
test.describe('telas da revisão 1', () => {
  test.beforeAll(async () => limparMeu(banco.pool));
  test.afterAll(async () => limparMeu(banco.pool));

  test('web1-01: o "Resumir" volta a mostrar a prévia depois de enviar e depois da prévia vencida', async ({
    page,
    browser,
  }) => {
    await ligarAssistente(browser);
    await pedido('Pedido para resumir (e2e)');

    const vigia = vigiar(page);
    vigia.permitir(/status of 409/);
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/assistente?funcao=resumir');
    const previa = page.getByLabel('O que será enviado');
    await expect(previa).toContainText('Pedido para resumir (e2e)');
    let resposta: { status: number; corpo: unknown } = {
      status: 200,
      corpo: {
        resposta: '- Resumo fictício (e2e)',
        enviado: '',
        saldoCentavos: null,
      } satisfies Meu.EnvioResposta,
    };
    await page.route('**/app/api/meu/assistente/envio', (rota) =>
      rota.fulfill({
        status: resposta.status,
        contentType: 'application/json',
        body: JSON.stringify(resposta.corpo),
      }),
    );
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.locator('section[aria-live="polite"]')).toContainText('Resumo fictício (e2e)');
    // Antes: a prévia sumia e a tela ficava em "Montando o texto…" para sempre.
    await expect(previa).toContainText('Pedido para resumir (e2e)');
    await expect(page.getByText('Montando o texto…')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeEnabled();

    // A prévia venceu (409): o aviso fica e a prévia volta, pronta para conferir de novo.
    resposta = {
      status: 409,
      corpo: { erro: 'previa_vencida', mensagem: Meu.NOVAS_MENSAGENS_MEU.previaVencida },
    };
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText(Meu.NOVAS_MENSAGENS_MEU.previaVencida)).toBeVisible();
    await expect(previa).toContainText('Pedido para resumir (e2e)');
    await expect(page.getByText('Montando o texto…')).toHaveCount(0);
    vigia.conferir();
  });

  test('web1-02 e web1-03: no celular o aviso do "Salvar" chega à tela; o "Testar a conexão" trava enquanto testa', async ({
    page,
    browser,
  }) => {
    await ligarAssistente(browser);
    const vigia = vigiar(page);
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'admin');
    await page.goto('/app/admin/assistente');
    await expect(page.getByRole('heading', { level: 1, name: 'Assistente (IA)' })).toBeVisible();
    const salvar = page.getByRole('button', { name: 'Salvar' });
    await salvar.scrollIntoViewIfNeeded();
    await salvar.click();
    // Antes: o aviso nascia no topo e a página ficava rolada no botão.
    await expect(page.getByText('Configuração do assistente salva.')).toBeInViewport();

    // "Testar a conexão": a chamada simulada demora; o botão fica travado e diz que está testando.
    let pedidos = 0;
    await page.route('**/app/api/admin/assistente/teste', async (rota) => {
      pedidos++;
      await new Promise((ok) => setTimeout(ok, 1500));
      await rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, mensagem: 'Funcionou. A API respondeu: "ok" (e2e).' }),
      });
    });
    const testar = page.getByRole('button', { name: 'Testar a conexão' });
    await testar.click();
    const testando = page.getByRole('button', { name: 'Testando a conexão…' });
    await expect(testando).toBeDisabled();
    await testando.click({ force: true }).catch(() => undefined);
    await expect(page.getByText('Funcionou. A API respondeu: "ok" (e2e).')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Testar a conexão' })).toBeEnabled();
    expect(pedidos).toBe(1);
    vigia.conferir();
  });

  test('web1-04: no celular o detalhe da solicitação abre à vista com o foco no título; "Fechar" devolve o foco', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    for (let i = 1; i <= 25; i++) await pedido(`Pedido número ${String(i).padStart(2, '0')} (e2e)`);
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/solicitacoes');
    const lista = page.getByRole('region', { name: 'Solicitações recebidas' });
    const ultimo = lista.getByRole('link').last();
    await ultimo.scrollIntoViewIfNeeded();
    const nome = (await ultimo.innerText()).trim();
    const id = await ultimo.getAttribute('data-solicitacao');
    await ultimo.click();
    const titulo = page.getByRole('heading', { level: 2, name: nome });
    // Antes: o detalhe abria acima da lista, fora da tela, e o foco ficava no link.
    await expect(titulo).toBeInViewport();
    await expect(titulo).toBeFocused();
    await page.getByRole('button', { name: 'Fechar o pedido' }).click();
    await expect(titulo).toHaveCount(0);
    await expect(page.locator(`[data-solicitacao="${id}"]`)).toBeFocused();
    vigia.conferir();
  });

  /** A caixa aberta, uma mensagem (com o HTML dado) e o envio da resposta, respondidos no navegador. */
  async function abrirMensagem(page: Page, html: string): Promise<{ enviado: () => unknown }> {
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'meuAna');
    const conta: Meu.ContaResposta = {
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
    const de = { nome: 'Carla Fictícia', email: 'carla@example.com' };
    await page.route('**/app/api/meu/email', (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(conta) }),
    );
    await page.route('**/app/api/meu/email/mensagens', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          mensagens: [
            { uid: 7, de, assunto: 'Aviso (e2e)', data: 'Fri, 25 Dec 2026 10:00:00 -0300', lida: false },
          ],
          erro: null,
          trancou: false,
        }),
      }),
    );
    await page.route('**/app/api/meu/email/mensagens/7', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          uid: 7,
          de,
          para: 'e2e_meu_ana@example.com',
          assunto: 'Aviso (e2e)',
          data: 'Fri, 25 Dec 2026 10:00:00 -0300',
          html,
          texto: 'Texto da mensagem.',
          anexos: [],
          truncada: false,
          imagensBloqueadas: false,
          assuntoResposta: 'Re: Aviso (e2e)',
          citacao: '> Texto da mensagem.',
        }),
      }),
    );
    let enviado: unknown = null;
    await page.route('**/app/api/meu/email/mensagens/7/resposta', async (r) => {
      enviado = r.request().postDataJSON();
      await r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ mensagem: 'Resposta enviada (e2e).', tipo: 'sucesso' }),
      });
    });
    await page.goto('/app/meu/email?ver=7');
    await expect(page.locator('.meu-email-corpo')).toContainText('Texto da mensagem.');
    return { enviado: () => enviado };
  }

  test('seg1-02: um position: fixed do corpo da mensagem fica preso na caixa e não cobre o "Responder"', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    // Um corpo que escapasse do filtro do servidor: a caixa da tela segura o position: fixed.
    await abrirMensagem(
      page,
      '<p>Texto da mensagem.</p><div data-sobreposicao="1" style="position:fixed;inset:0;z-index:99999;background:rgb(255,0,0)">Sobreposição</div>',
    );
    const caixa = (await page.locator('.meu-email-corpo').boundingBox())!;
    const sobre = (await page.locator('[data-sobreposicao]').boundingBox())!;
    // Antes: a sobreposição cobria a tela inteira (390 × 700).
    expect(sobre.x).toBeGreaterThanOrEqual(caixa.x - 0.5);
    expect(sobre.y).toBeGreaterThanOrEqual(caixa.y - 0.5);
    expect(sobre.x + sobre.width).toBeLessThanOrEqual(caixa.x + caixa.width + 0.5);
    expect(sobre.y + sobre.height).toBeLessThanOrEqual(caixa.y + caixa.height + 0.5);
    // O clique chega ao botão (nada por cima dele).
    const form = page.getByRole('form', { name: 'Responder' });
    await form.getByRole('button', { name: 'Responder' }).click({ trial: true, timeout: 5000 });
    vigia.conferir();
  });

  test('web1-05: no celular o resultado do "Responder" aparece junto do formulário e o corpo enviado sai do campo', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const { enviado } = await abrirMensagem(page, '<p>Texto da mensagem.</p>');
    const form = page.getByRole('form', { name: 'Responder' });
    await form.getByLabel('Resposta').fill('Obrigada, recebi (e2e).');
    await form.getByRole('button', { name: 'Responder' }).click();
    await expect.poll(enviado).toMatchObject({ para: 'carla@example.com', corpo: 'Obrigada, recebi (e2e).' });
    // Antes: o aviso nascia no topo, fora da tela, e o texto enviado continuava no campo.
    await expect(form.getByRole('status')).toHaveText('Resposta enviada (e2e).');
    await expect(form.getByRole('status')).toBeInViewport();
    await expect(form.getByLabel('Resposta')).toHaveValue('');
    vigia.conferir();
  });

  test('web1-06: depois do "Concluir" o foco vai para a tarefa seguinte e a região viva anuncia', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    for (const [titulo, dias] of [
      ['Tarefa A (e2e)', 1],
      ['Tarefa B (e2e)', 2],
      ['Tarefa C (e2e)', 3],
    ] as const) {
      await banco.pool.query(
        `INSERT INTO meu_tarefas (user_id, titulo, prazo) VALUES (?, ?, DATE_ADD(CURDATE(), INTERVAL ? DAY))`,
        [ids.ana, titulo, dias],
      );
    }
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/tarefas');
    const botoes = page.getByRole('button', { name: /^Concluir / });
    await expect(botoes).toHaveCount(3);
    const rotulos = await botoes.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? ''));
    await page.getByRole('button', { name: rotulos[0] }).focus();
    await page.keyboard.press('Enter');
    await expect(botoes).toHaveCount(2);
    // Antes: o foco caía no <body>.
    await expect(page.getByRole('button', { name: rotulos[1] })).toBeFocused();
    await expect(page.locator('#tarefas-anuncio')).toHaveText(
      `Tarefa concluída: ${rotulos[0]!.replace(/^Concluir /, '')}`,
    );
    // A última da lista: o foco vai para a anterior; sem nenhuma, para o título da lista.
    await page.getByRole('button', { name: rotulos[2] }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: rotulos[1] })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Em aberto' })).toBeFocused();
    vigia.conferir();
  });

  test('carga1-05 estendido: notas e tarefas abertas em páginas com "Ver mais", o total no topo', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const porNota = Meu.LIMITES_MEU.notasPorPagina;
    const porTarefa = Meu.LIMITES_MEU.tarefasPorPagina;
    // Uma a mais que a página: a última (a mais antiga) só vem no "Ver mais".
    await banco.pool.query(
      `INSERT INTO meu_notas (user_id, titulo, conteudo, updated_at)
       SELECT ?, CONCAT('Nota pg ', seq), 'texto', DATE_ADD('2026-01-01 08:00:00', INTERVAL seq MINUTE)
         FROM seq_1_to_${porNota + 1}`,
      [ids.ana],
    );
    await banco.pool.query(
      `INSERT INTO meu_tarefas (user_id, titulo, ordem) SELECT ?, CONCAT('Tarefa pg ', seq), seq FROM seq_1_to_${porTarefa + 1}`,
      [ids.ana],
    );
    await entrar(page, 'meuAna');
    await page.goto('/app/meu/notas');
    await expect(page.getByRole('heading', { name: 'Nota pg 2', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nota pg 1', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver mais' }).click();
    await expect(page.getByRole('heading', { name: 'Nota pg 1', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver mais' })).toHaveCount(0);

    await page.goto('/app/meu/tarefas');
    // O "N em aberto" do topo conta todas, não só a página.
    await expect(page.getByText(`${porTarefa + 1} em aberto`)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Concluir / })).toHaveCount(porTarefa);
    await page.getByRole('button', { name: 'Ver mais' }).click();
    await expect(page.getByRole('button', { name: /^Concluir / })).toHaveCount(porTarefa + 1);
    await expect(page.getByRole('button', { name: `Concluir Tarefa pg ${porTarefa + 1}` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver mais' })).toHaveCount(0);
    vigia.conferir();
  });
});

const MODOS = [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const;

async function contexto(browser: Browser, aparelho: 'light' | 'dark') {
  return browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: aparelho,
    serviceWorkers: 'block',
  });
}

async function razao(page: Page, seletor: string): Promise<number> {
  const { cor, fundo } = await coresDe(page, seletor);
  return contraste(cor, fundo);
}

test(
  'web1-08 e web1-09: título da nota colorida no Hoje e dia com compromisso no ano acima de 4,5:1 nos três temas',
  { tag: EXCLUSIVO_TAG },
  async ({ browser }) => {
    test.slow();
    await guardarAparencia(banco.pool);
    try {
      await banco.pool.query(
        "INSERT INTO meu_notas (user_id, titulo, conteudo, cor) VALUES (?, 'Nota amarela (e2e)', 'Corpo fictício.', '#fff8c5')",
        [ids.ana],
      );
      await banco.pool.query(
        `INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro)
       VALUES (?, 'Compromisso do ano (e2e)', CONCAT(CURDATE(), ' 10:00:00'), CONCAT(CURDATE(), ' 11:00:00'), 0)`,
        [ids.ana],
      );
      const falhas: string[] = [];
      for (const { modo, aparelho } of MODOS) {
        await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
        const ctx = await contexto(browser, aparelho);
        const page = await ctx.newPage();
        const vigia = vigiar(page);
        await entrar(page, 'meuAna');
        await page.goto('/app/meu');
        const titulo = '.meu-nota-cartao[data-cor]:has-text("Nota amarela (e2e)") .fw-semibold';
        await expect(page.locator(titulo).first()).toContainText('Nota amarela (e2e)');
        const rNota = await razao(page, titulo);
        if (rNota < 4.5) falhas.push(`Hoje, título da nota (${modo}): ${rNota.toFixed(2)}:1`);
        await page.goto('/app/meu/agenda?vista=ano');
        await expect(page.locator('.agenda-mini-ev').first()).toBeVisible();
        const rAno = await razao(page, '.agenda-mini-ev');
        if (rAno < 4.5) falhas.push(`Agenda, visão do ano (${modo}): ${rAno.toFixed(2)}:1`);
        vigia.conferir();
        await ctx.close();
      }
      expect(falhas).toEqual([]);
    } finally {
      await banco.pool.query("DELETE FROM meu_notas WHERE user_id = ? AND titulo = 'Nota amarela (e2e)'", [
        ids.ana,
      ]);
      await banco.pool.query(
        "DELETE FROM meu_eventos WHERE user_id = ? AND titulo = 'Compromisso do ano (e2e)'",
        [ids.ana],
      );
      await devolverAparencia(banco.pool);
    }
  },
);
