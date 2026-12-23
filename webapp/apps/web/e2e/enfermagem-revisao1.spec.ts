/**
 * Busca Fonada da CCIH — revisão, rodada 1 (docs/porte-enfermagem.md, "Revisão,
 * rodada 1"): o mesmo GESTO das sondas dos revisores, que falhava antes das
 * correções e passa depois.
 *
 *  - web1-01: a ficha não some (com o questionário digitado) quando a sessão
 *    acaba em outra aba ou o servidor responde 502 ao voltar para a aba;
 *  - web1-03: a edição não perde o digitado quando a rede cai e volta, nem
 *    quando a releitura das opções falharia ao voltar para a aba;
 *  - web1-02: depois de a subida chegar a 100%, não há "Cancelar envio" (o
 *    servidor já grava tudo ou nada): "Gravando a importação…";
 *  - web1-04: o X do selo "Retorno de 60/90 dias vencido" tira o filtro na hora;
 *  - web1-05: o campo do EXCLUIR não corrige nem capitaliza, e diz quando só
 *    falta a caixa alta;
 *  - web1-06: o botão de ativar/inativar da lista não anuncia "pressionado";
 *  - carga1-02: com muitas ligações, a ficha mostra as mais recentes e o total.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { REVISAO, abrirFicha, idDaCirurgia, secao } from './apoio/enfermagem';
import { chamarApi, entrar, vigiar } from './apoio/telas';

/** Voltar para a aba: o evento que o TanStack escuta (o relógio adianta o que o shell espera). */
async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

test.describe('web1-01: a ficha fica na tela com o que foi digitado', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(EXTERNO, 'sai e entra de novo com a conta da CCIH');

  test('sessão encerrada em outra aba: o questionário digitado fica; entrar de novo e Continuar', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 401/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    await abrirFicha(page, REVISAO.sessao);
    const obs = page.locator('#enf-q-obs');
    await obs.fill('MARCA-REVISAO1-SESSAO');

    const outra = await context.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);

    let leiturasDaFicha = 0;
    page.on('request', (r) => {
      if (r.method() === 'GET' && /\/api\/enfermagem\/cirurgias\/\d+$/.test(new URL(r.url()).pathname))
        leiturasDaFicha++;
    });
    await voltarAAba(page);
    await expect(page.locator('[data-teste="sessao-encerrada"]')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: REVISAO.sessao })).toBeVisible();
    await expect(obs).toHaveValue('MARCA-REVISAO1-SESSAO');
    expect(leiturasDaFicha).toBe(0);

    await entrar(outra, 'enfCcih');
    // Com a sessão de volta, a faixa sai pelo "Continuar" — ou sozinha, quando
    // o shell relê o /me antes do clique (visto na rodada inteira, com dois
    // workers): os dois caminhos valem, o que importa é o texto ficar.
    const faixa = page.locator('[data-teste="sessao-encerrada"]');
    const continuar = faixa.getByRole('button', { name: 'Continuar' });
    await expect(async () => {
      if (await continuar.isVisible()) await continuar.click();
      await expect(faixa).toHaveCount(0, { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(obs).toHaveValue('MARCA-REVISAO1-SESSAO');
    vigia.conferir();
  });

  test('voltar para a aba com o servidor dando 502, e a rede que cai e volta: nenhuma releitura, o digitado fica', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 502/);
    // A conferência da sessão do shell ao voltar para a aba pode cair no instante sem rede.
    vigia.permitir(/ERR_INTERNET_DISCONNECTED @ \S+\/api\/auth\/me$/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    await abrirFicha(page, REVISAO.rede);
    const obs = page.locator('#enf-q-obs');
    await obs.fill('MARCA-REVISAO1-502');
    let comErro = 0;
    await page.route(/\/app\/api\/enfermagem\/cirurgias\/\d+$/, async (rota) => {
      if (rota.request().method() !== 'GET') return rota.continue();
      comErro++;
      return rota.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' });
    });
    await voltarAAba(page);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.clock.fastForward('00:06');
    await expect(page.getByRole('heading', { level: 1, name: REVISAO.rede })).toBeVisible();
    await expect(obs).toHaveValue('MARCA-REVISAO1-502');
    expect(comErro).toBe(0);
    await page.unroute(/\/app\/api\/enfermagem\/cirurgias\/\d+$/);
    vigia.conferir();
  });
});

test.describe('web1-03: a edição não perde o digitado', () => {
  test.use({ serviceWorkers: 'block' });

  test('a rede cai e volta; a releitura das opções falharia ao voltar para a aba: o formulário fica', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 502/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    const id = await idDaCirurgia(REVISAO.edicao);
    await page.goto(`/app/enfermagem/cirurgias/${id}/editar`);
    const paciente = page.getByLabel('Paciente *');
    await expect(paciente).toHaveValue(REVISAO.edicao);
    await paciente.fill(`${REVISAO.edicao} CORRIGIDO`);
    await page.getByLabel('Celular (com DDD)').fill('(00) 98888-0000');

    let releituras = 0;
    page.on('request', (r) => {
      if (
        r.method() === 'GET' &&
        /\/api\/enfermagem\/(opcoes|cirurgias\/\d+)$/.test(new URL(r.url()).pathname)
      )
        releituras++;
    });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.route('**/app/api/enfermagem/opcoes', (rota) =>
      rota.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' }),
    );
    await voltarAAba(page);
    await page.clock.fastForward('00:06');
    await expect(paciente).toHaveValue(`${REVISAO.edicao} CORRIGIDO`);
    await expect(page.getByLabel('Celular (com DDD)')).toHaveValue('(00) 98888-0000');
    await expect(page.getByRole('heading', { level: 1, name: 'Erro 502' })).toHaveCount(0);
    expect(releituras).toBe(0);
    await page.unroute('**/app/api/enfermagem/opcoes');
    vigia.conferir();
  });
});

test('web1-02: depois de a subida chegar a 100%, nada de "Cancelar envio": "Gravando a importação…" até o resultado', async ({
  page,
}) => {
  test.skip(EXTERNO, 'grava cirurgias e as apaga direto no banco');
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/importar');
  const linhas = ['DATA DA CIRURGIA;MEDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PROTESE'];
  for (let i = 1; i <= 3; i++)
    linhas.push(`0${i}/02/2002;ENF5E2E Dr. Rev1;ENF5E2E Rev1 Import ${i};;;ABDOMINOPLASTIA;NAO`);
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles({
    name: 'revisao1.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(linhas.join('\r\n'), 'utf8'),
  });
  // O arquivo sobe inteiro (o navegador chega a 100%) e o servidor fica parado
  // na gravação: a lista de procedimentos, que a importação lê antes de
  // gravar, travada por outra conexão. Interceptar o pedido não serve: com o
  // pedido parado no Playwright, o corpo não sobe e o progresso não passa de 0.
  const banco = abrirBanco();
  const trava = await banco.pool.getConnection();
  await trava.query('LOCK TABLES enf_procedimentos WRITE');
  let travada = true;
  const destravar = async () => {
    if (!travada) return;
    travada = false;
    await trava.query('UNLOCK TABLES');
  };
  try {
    await page.getByRole('button', { name: 'Importar' }).click();
    await expect(page.locator('[data-teste="importacao-gravando"]')).toHaveText(
      'Gravando a importação… não feche a página.',
    );
    await expect(page.getByRole('button', { name: 'Cancelar envio' })).toHaveCount(0);
    await destravar();
    await expect(page.locator('[data-teste="resultado-importacao"]')).toContainText(
      '3 cirurgia(s) importada(s)',
    );
    await expect(page.locator('[data-teste="importacao-gravando"]')).toHaveCount(0);
  } finally {
    await destravar();
    trava.release();
    try {
      await banco.pool.query("DELETE FROM enf_cirurgias WHERE paciente LIKE 'ENF5E2E Rev1 Import %'");
      await banco.pool.query("DELETE FROM enf_medicos WHERE nome = 'ENF5E2E Dr. Rev1'");
    } finally {
      await banco.encerrar();
    }
  }
  vigia.conferir();
});

test('web1-04: o X do selo "Retorno de 60/90 dias vencido" tira o filtro na hora (URL, consulta e contagem)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/pacientes?retorno=vencido');
  const titulo = page.getByRole('heading', { level: 1, name: /Pacientes \(\d+\)/ });
  await expect(titulo).toBeVisible();
  const selo = page.locator('.badge').filter({ hasText: 'Retorno de 60/90 dias vencido' });
  await expect(selo).toBeVisible();
  const antes = (await titulo.textContent()) ?? '';
  await page.getByRole('button', { name: 'Tirar o filtro: Retorno de 60/90 dias vencido' }).click();
  await expect(page).not.toHaveURL(/retorno=/);
  await expect(selo).toHaveCount(0);
  await expect(page.locator('.enf-atualizando, [aria-busy="true"]')).toHaveCount(0);
  await expect(titulo).not.toHaveText(antes);
  vigia.conferir();
});

test('web1-05: o EXCLUIR no celular — sem autocorreção nem maiúscula automática, e a dica quando só falta a caixa alta', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, REVISAO.caixa);
  await page.getByRole('button', { name: 'Excluir cirurgia' }).click();
  const campo = page.locator('#enf-excluir-confirmacao');
  await expect(campo).toHaveAttribute('autocapitalize', 'characters');
  await expect(campo).toHaveAttribute('autocorrect', 'off');
  await expect(campo).toHaveAttribute('spellcheck', 'false');
  const dialogo = page.getByRole('dialog', { name: 'Excluir cirurgia' });
  const botao = dialogo.getByRole('button', { name: 'Excluir cirurgia' });
  await campo.fill('Excluir');
  await expect(botao).toBeDisabled();
  await expect(dialogo.getByText('Digite EXCLUIR em letras maiúsculas.')).toBeVisible();
  await expect(campo).toHaveAttribute('aria-describedby', 'enf-excluir-caixa');
  await campo.fill('EXCLUIR');
  await expect(botao).toBeEnabled();
  await expect(dialogo.getByText('Digite EXCLUIR em letras maiúsculas.')).toHaveCount(0);
  // Sai sem excluir.
  await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialogo).toHaveCount(0);
  vigia.conferir();
});

test('web1-06: o botão de ativar/inativar das listas tem rótulo de ação e não anuncia "pressionado"', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/listas');
  const botoes = page.getByRole('button', { name: /^(Inativar|Ativar) "/ });
  await expect(botoes.first()).toBeVisible();
  for (const b of await botoes.all()) await expect(b).not.toHaveAttribute('aria-pressed', /.*/);
  await expect(page.locator('main')).not.toContainText('[pressed]');
  const arvore = await page.locator('main').ariaSnapshot();
  expect(arvore).not.toContain('[pressed]');
  vigia.conferir();
});

test('carga1-02: com 250 ligações, a ficha mostra as 200 mais recentes e diz o total', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, REVISAO.muitas);
  const tentativas = secao(page, 'Tentativas');
  await expect(tentativas.locator('[data-teste="tentativas-mostradas"]')).toHaveText(
    'Mostrando as 200 ligações mais recentes de 250.',
  );
  await expect(tentativas.locator('[data-teste="tentativas"] li')).toHaveCount(200);
  await expect(tentativas.locator('.card-header .badge')).toHaveText('250');
  // O diálogo da exclusão conta todas as que saem junto.
  await page.getByRole('button', { name: 'Excluir cirurgia' }).click();
  await expect(page.getByRole('dialog', { name: 'Excluir cirurgia' })).toContainText(
    'Saem juntas 250 ligações registradas.',
  );
  await page
    .getByRole('dialog', { name: 'Excluir cirurgia' })
    .getByRole('button', { name: 'Cancelar' })
    .click();
  vigia.conferir();
});
