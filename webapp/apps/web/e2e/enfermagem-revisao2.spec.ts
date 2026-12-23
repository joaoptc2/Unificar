/**
 * Busca Fonada da CCIH — revisão, rodada 2 (docs/porte-enfermagem.md, "Revisão,
 * rodada 2"): o mesmo GESTO das sondas dos revisores, que falhava antes das
 * correções e passa depois.
 *
 *  - fid2-01: data gravada zerada (0000-00-00) no questionário e no retorno —
 *    Salvar sem tocar no campo grava (antes: 422);
 *  - web2-01: o cadastro e a edição da cirurgia contam como "algo por salvar":
 *    outra pessoa que entra neste navegador mostra a faixa e o digitado fica;
 *    Sair e "Ir para a tela de entrada" perguntam, com o texto da tela;
 *  - web2-02: a busca por nome não passa para a outra pessoa (campo vazio e
 *    nenhuma consulta com o texto depois da troca);
 *  - web2-03: a 390 px o nome comprido aparece inteiro (quebrando a linha) no
 *    título da ficha e na fila do painel, sem rolagem lateral;
 *  - web2-04: filtrar pelo teclado deixa o foco no controle usado (ou ao lado,
 *    quando ele some) e anuncia o resultado;
 *  - web2-05: gravou, mas a releitura da ficha falhou (502): aviso fixo,
 *    formulários desabilitados até "Recarregar".
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { CONTAS, type NomeConta } from './apoio/contas';
import { hojeSP } from './apoio/documentos';
import { EXTERNO } from './apoio/externo';
import { PACIENTES, REVISAO2, abrirFicha, aviso, idDaCirurgia, secao } from './apoio/enfermagem';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const AVISO_DA_TELA = 'Há alterações não salvas nesta tela. Sair mesmo assim?';
const FILTRO_RETORNO_VENCIDO = 'Retorno de 60/90 dias vencido';
const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const FAIXA_OUTRA_PESSOA = '[data-teste="outra-pessoa"]';

/** Voltar para a aba: o evento que o TanStack escuta (o relógio adianta o que o shell espera). */
async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

/** Em outra aba do mesmo navegador: sai da conta e entra com outra. */
async function outraPessoaEntra(contexto: BrowserContext, conta: NomeConta): Promise<Page> {
  const outra = await contexto.newPage();
  await outra.goto('/app/');
  expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
  await entrar(outra, conta);
  return outra;
}

async function contar(sql: string, valores: unknown[]): Promise<number> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, valores)) as unknown as [{ n: number }[]];
    return Number(linhas[0]?.n ?? 0);
  } finally {
    await banco.encerrar();
  }
}

const focado = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName}#${el.id}:${(el.textContent ?? '').trim()}` : '';
  });

// ---------------------------------------------------------------------------
// fid2-01
// ---------------------------------------------------------------------------

test('fid2-01: data zerada no questionário e no retorno — o campo vem com hoje e Salvar grava', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await abrirFicha(page, REVISAO2.zerada);
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveValue(hojeSP());
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(aviso(page, /Questionário .*registrado/)).toBeVisible();

  await abrirFicha(page, REVISAO2.retornoZerado);
  const r60 = secao(page, 'Retorno de 60 dias');
  await expect(r60.getByLabel('Data do contato')).toHaveValue(hojeSP());
  await r60.getByLabel('Sinais de infecção relatados?').selectOption({ label: 'Não' });
  await r60.getByRole('button', { name: 'Salvar retorno de 60 dias' }).click();
  await expect(aviso(page, 'Retorno de 60 dias registrado.')).toBeVisible();
  const id = await idDaCirurgia(REVISAO2.retornoZerado);
  expect(
    await contar('SELECT COUNT(*) AS n FROM enf_cirurgias WHERE id = ? AND contato60_data = ?', [
      id,
      hojeSP(),
    ]),
  ).toBe(1);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web2-01
// ---------------------------------------------------------------------------

test.describe('web2-01: cadastro e edição contam como "algo por salvar"', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(EXTERNO, 'sai e entra com outras contas no navegador do e2e');

  test('cadastro: outra pessoa entra em outra aba — faixa, e o digitado fica', async ({ page, context }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 40[13]/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    await page.goto('/app/enfermagem/cirurgias/nova');
    const paciente = page.locator('#f_pac');
    await paciente.fill('ENF5E2E Revisão2 Cadastro');
    const outra = await outraPessoaEntra(context, 'enfOperador');
    await voltarAAba(page);
    await expect(page.locator(FAIXA_OUTRA_PESSOA)).toBeVisible();
    await expect(page.locator(FAIXA_OUTRA_PESSOA)).toContainText(CONTAS.enfOperador.nome);
    await expect(paciente).toHaveValue('ENF5E2E Revisão2 Cadastro');
    await outra.close();
    vigia.conferir();
  });

  test('edição: outra pessoa entra em outra aba — faixa, e o digitado fica', async ({ page, context }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 40[13]/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    const id = await idDaCirurgia(REVISAO2.edicao);
    await page.goto(`/app/enfermagem/cirurgias/${id}/editar`);
    const paciente = page.locator('#f_pac');
    await expect(paciente).toHaveValue(REVISAO2.edicao);
    await paciente.fill(`${REVISAO2.edicao} EDITADO`);
    const outra = await outraPessoaEntra(context, 'enfOperador');
    await voltarAAba(page);
    await expect(page.locator(FAIXA_OUTRA_PESSOA)).toBeVisible();
    await expect(paciente).toHaveValue(`${REVISAO2.edicao} EDITADO`);
    await outra.close();
    vigia.conferir();
  });

  test('sessão encerrada: "Ir para a tela de entrada" pergunta antes; Cancelar mantém o cadastro', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 401/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    await page.goto('/app/enfermagem/cirurgias/nova');
    const paciente = page.locator('#f_pac');
    await paciente.fill('ENF5E2E Revisão2 Entrada');
    const outra = await context.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
    await voltarAAba(page);
    const faixa = page.locator('[data-teste="sessao-encerrada"]');
    await expect(faixa).toBeVisible();
    const dialogos: string[] = [];
    page.once('dialog', (d) => {
      dialogos.push(d.message());
      void d.dismiss();
    });
    await faixa.getByRole('button', { name: 'Ir para a tela de entrada' }).click();
    await expect.poll(() => dialogos).toEqual([AVISO_DA_TELA]);
    await expect(page).toHaveURL(/\/app\/enfermagem\/cirurgias\/nova$/);
    await expect(paciente).toHaveValue('ENF5E2E Revisão2 Entrada');
    await outra.close();
    vigia.conferir();
  });

  test('Sair pergunta antes no cadastro, na ficha e nas listas (com o texto da tela, não o do documento)', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'enfCcih');
    const dialogos: string[] = [];
    page.on('dialog', (d) => {
      dialogos.push(d.message());
      void d.dismiss();
    });
    const sair = async () => {
      await page.getByRole('button', { name: new RegExp(CONTAS.enfCcih.nome.split(' (')[0]!) }).click();
      await page.getByRole('button', { name: 'Sair' }).click();
    };

    await page.goto('/app/enfermagem/cirurgias/nova');
    await page.locator('#f_pac').fill('ENF5E2E Revisão2 Sair');
    await sair();
    await expect.poll(() => dialogos).toEqual([AVISO_DA_TELA]);
    await expect(page.locator('#f_pac')).toHaveValue('ENF5E2E Revisão2 Sair');

    await abrirFicha(page, REVISAO2.releitura);
    await secao(page, 'Tentativas').getByLabel('Observação (opcional)').fill('Texto não gravado');
    await sair();
    await expect.poll(() => dialogos).toEqual([AVISO_DA_TELA, AVISO_DA_TELA]);

    await page.goto('/app/enfermagem/listas');
    await page.locator('#enf-l-proc-nome').fill('ENF5E2E Procedimento não adicionado');
    await sair();
    await expect.poll(() => dialogos).toEqual([AVISO_DA_TELA, AVISO_DA_TELA, AVISO_DA_TELA]);
    await expect(page.locator('#enf-l-proc-nome')).toHaveValue('ENF5E2E Procedimento não adicionado');
    expect((await page.request.get('/app/api/auth/me')).status()).toBe(200);
    vigia.conferir();
  });
});

// ---------------------------------------------------------------------------
// web2-02
// ---------------------------------------------------------------------------

test.describe('web2-02: a busca não passa para outra pessoa', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(EXTERNO, 'sai e entra com outras contas no navegador do e2e');

  test('web2-02: outra pessoa entra com a lista filtrada — o campo esvazia e nenhuma consulta leva o nome', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 40[13]/);
    await page.clock.install();
    await entrar(page, 'enfCcih');
    await page.goto('/app/enfermagem/pacientes');
    const busca = page.locator('#enf-f-busca');
    await busca.fill(PACIENTES.ligar);
    await page.getByRole('button', { name: 'Filtrar' }).click();
    const titulo = page.getByRole('heading', { level: 1, name: /^Pacientes/ });
    await expect(titulo).toHaveText('Pacientes (1)');

    const comONome: string[] = [];
    page.on('request', (r) => {
      if (
        r.method() === 'POST' &&
        new URL(r.url()).pathname.endsWith('/api/enfermagem/cirurgias/consulta') &&
        (r.postData() ?? '').includes(PACIENTES.ligar)
      )
        comONome.push(r.url());
    });
    const outra = await outraPessoaEntra(context, 'enfOperador');
    await voltarAAba(page);
    await expect(page.getByRole('button', { name: /Olga Operadora/ })).toBeVisible();
    await expect(busca).toHaveValue('');
    await expect(titulo).not.toHaveText('Pacientes (1)');
    await expect(titulo).toHaveText(/^Pacientes \(\d+\)$/);
    expect(comONome).toEqual([]);
    await outra.close();
    vigia.conferir();
  });
});

// ---------------------------------------------------------------------------
// web2-03
// ---------------------------------------------------------------------------

test.describe('web2-03: 390 px — o nome comprido aparece inteiro', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('título da ficha e fila do painel quebram a linha em vez de cortar; sem rolagem lateral', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'enfCcih');
    await abrirFicha(page, REVISAO2.nomeLongo);
    const h1 = page.getByRole('heading', { level: 1, name: REVISAO2.nomeLongo });
    const medida = (el: HTMLElement | SVGElement) => ({
      cabe: el.scrollWidth <= el.clientWidth,
      direita: el.getBoundingClientRect().right,
    });
    const doTitulo = await h1.evaluate(medida);
    expect(doTitulo.cabe, 'o título da ficha não é cortado').toBe(true);
    expect(doTitulo.direita).toBeLessThanOrEqual(390);
    await semRolagemHorizontal(page);

    await page.goto('/app/enfermagem');
    const fila = secao(page, 'Ligações do dia (30 dias)');
    const link = fila.getByRole('link', { name: REVISAO2.nomeLongo });
    await expect(link).toBeVisible();
    expect((await link.evaluate(medida)).cabe, 'o nome na fila não é cortado').toBe(true);
    // Nenhum nome da fila cortado.
    const cortados = await fila
      .locator('.list-group-item a.fw-semibold')
      .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
    expect(cortados).toEqual([]);
    await semRolagemHorizontal(page);
    vigia.conferir();
  });
});

// ---------------------------------------------------------------------------
// web2-04
// ---------------------------------------------------------------------------

test('web2-04: filtrar pelo teclado deixa o foco no controle e anuncia o resultado (lista e relatório)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/pacientes');
  const resultado = page.locator('[data-teste="resultado-da-lista"]');
  const titulo = page.getByRole('heading', { level: 1, name: /^Pacientes/ });

  // Enter no campo Buscar: o foco fica no campo e o total é anunciado.
  const busca = page.locator('#enf-f-busca');
  await busca.fill(PACIENTES.ligar);
  await busca.press('Enter');
  await expect(titulo).toHaveText('Pacientes (1)');
  expect(await focado(page)).toMatch(/^INPUT#enf-f-busca:/);
  await expect(resultado).toHaveAttribute('role', 'status');
  await expect(resultado).toHaveText('1 paciente encontrado');

  // Enter no botão Filtrar (o mesmo filtro, aplicado de novo).
  await page.getByRole('button', { name: 'Filtrar' }).focus();
  await page.keyboard.press('Enter');
  await expect(resultado).toHaveText('1 paciente encontrado');
  expect(await focado(page)).toMatch(/^BUTTON#:Filtrar$/);

  // O X do selo (o selo some com o filtro): o foco vai para a chave ao lado.
  await page.goto('/app/enfermagem/pacientes?retorno=vencido');
  const x = page.getByRole('button', { name: `Tirar o filtro: ${FILTRO_RETORNO_VENCIDO}` });
  await x.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes$/);
  await expect(x).toHaveCount(0);
  expect(await focado(page)).toMatch(/^INPUT#enf-f-todas:/);
  await expect(resultado).toHaveText(/pacientes? encontrados?$/);

  // "Atualizar" do relatório.
  const ano = Number(hojeSP().slice(0, 4));
  const mes = Number(hojeSP().slice(5, 7)) === 2 ? 3 : 2;
  await page.goto('/app/enfermagem/relatorio');
  const periodo = page.locator('[data-teste="periodo-do-relatorio"]');
  await expect(periodo).toHaveAttribute('role', 'status');
  await expect(periodo).not.toHaveText('');
  await page.locator('#enf-r-mes').selectOption(String(mes));
  await page.locator('#enf-r-ano').fill(String(ano));
  await page.getByRole('button', { name: 'Atualizar' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`relatorio\\?mes=${mes}&ano=${ano}$`));
  await expect(periodo).toHaveText(`Relatório de ${MESES[mes - 1]} de ${ano}`);
  expect(await focado(page)).toMatch(/^BUTTON#:Atualizar$/);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web2-05
// ---------------------------------------------------------------------------

test.describe('web2-05: releitura da ficha que falha depois de gravar', () => {
  // O page.route só vê o que a página pede (o service worker pegaria a leitura).
  test.use({ serviceWorkers: 'block' });

  test('web2-05: gravou, mas a releitura da ficha deu 502 — aviso fixo, formulários desabilitados até Recarregar', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 502/);
    await entrar(page, 'enfCcih');
    await abrirFicha(page, REVISAO2.releitura);
    const id = await idDaCirurgia(REVISAO2.releitura);
    const leituraDaFicha = new RegExp(`/app/api/enfermagem/cirurgias/${id}$`);
    const quebrarReleitura = () =>
      page.route(leituraDaFicha, (r) =>
        r.request().method() === 'GET'
          ? r.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' })
          : r.continue(),
      );
    const faixa = page.locator('[data-teste="ficha-desatualizada"]');
    const tentativas = secao(page, 'Tentativas');
    const registrar = tentativas.getByRole('button', { name: 'Registrar tentativa' });

    // POST (tentativa) com a releitura quebrada.
    await quebrarReleitura();
    await tentativas.getByLabel('Observação (opcional)').fill('Ligação da sonda web2-05');
    await registrar.click();
    await expect(faixa).toBeVisible({ timeout: 15_000 });
    await expect(faixa).toContainText('Gravado, mas não foi possível atualizar a ficha.');
    await expect(aviso(page, 'Tentativa registrada.')).toBeVisible();
    await expect(registrar).toBeDisabled();
    expect(await contar('SELECT COUNT(*) AS n FROM enf_tentativas WHERE cirurgia_id = ?', [id])).toBe(1);

    // Recarregar com a rede de volta: a ficha mostra a ligação e os formulários voltam.
    await page.unroute(leituraDaFicha);
    await faixa.getByRole('button', { name: 'Recarregar' }).click();
    await expect(faixa).toHaveCount(0);
    await expect(tentativas.locator('[data-teste="tentativas"] li')).toHaveCount(1);
    await expect(registrar).toBeEnabled();
    await expect(tentativas.getByLabel('Observação (opcional)')).toHaveValue('');

    // PUT (avaliação da CCIH) com a releitura quebrada: o mesmo aviso.
    await quebrarReleitura();
    const ccih = secao(page, 'Avaliação da CCIH');
    await ccih.getByLabel('Responsável na CCIH').fill('Responsável fictício web2-05');
    await ccih.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect(faixa).toBeVisible({ timeout: 15_000 });
    await expect(ccih.getByRole('button', { name: 'Salvar avaliação' })).toBeDisabled();
    await page.unroute(leituraDaFicha);
    await faixa.getByRole('button', { name: 'Recarregar' }).click();
    await expect(faixa).toHaveCount(0);
    await expect(ccih.getByLabel('Responsável na CCIH')).toHaveValue('Responsável fictício web2-05');
    vigia.conferir();
  });
});
