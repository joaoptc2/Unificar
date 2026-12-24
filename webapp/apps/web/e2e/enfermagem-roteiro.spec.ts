/**
 * Busca Fonada da CCIH — os casos do roteiro dos testadores
 * (docs/roteiro-de-testes/enfermagem.md) que não estão nos fluxos nem nas
 * permissões, reescritos para o app com os mesmos códigos ENF-xx
 * (docs/porte-enfermagem.md §7.4). A conta é a do operador (teste.enfermagem
 * no roteiro), salvo onde o caso pede outra.
 *
 * O gesto é o da pessoa. Onde o navegador barra o envio (datas com min/max,
 * respostas obrigatórias), o caso confere a barreira e depois força o envio
 * pela API, como o roteiro pede ("se de algum jeito a data chegar ao
 * sistema"): a mensagem do servidor e nada gravado. Cada caso mexe só no seu
 * paciente (ROTEIRO, em apoio/enfermagem.ts).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { hojeSP } from './apoio/documentos';
import {
  MEDICO_E2E,
  PREFIXO_ENF,
  PROCEDIMENTOS,
  ROTEIRO,
  abrirFicha,
  aviso,
  dia,
  diaBr,
  idDaCirurgia,
  secao,
  selos,
} from './apoio/enfermagem';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const ANO_MAXIMO = Number(hojeSP().slice(0, 4)) + 1;

/** O campo não passa na validação do navegador (min, max, required). */
async function invalido(campo: Locator): Promise<boolean> {
  return campo.evaluate((e) => !(e as HTMLInputElement | HTMLSelectElement).validity.valid);
}

/** Recusa da API (422) e a mensagem, como a tela a mostraria. */
async function recusa(r: { status: number; json: unknown }): Promise<string> {
  expect(r.status).toBe(422);
  return (r.json as { mensagem: string }).mensagem;
}

async function tentativasNoBanco(id: number): Promise<number> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(
      'SELECT COUNT(*) AS n FROM enf_tentativas WHERE cirurgia_id = ?',
      [id],
    )) as unknown as [{ n: number }[]];
    return Number(linhas[0]!.n);
  } finally {
    await banco.encerrar();
  }
}

/** Responde as 7 perguntas: "Sim" nas indicadas, "Não" nas outras. */
async function responder(q: Locator, sim: string[] = []): Promise<void> {
  for (const rotulo of [
    '1. Febre ≥ 37,8 °C',
    '2. Vermelhidão/calor/inchaço',
    '3. Dor piorando',
    '5. Ferida abriu',
    '6. Usou antibiótico',
  ])
    await q.getByLabel(rotulo).selectOption({ label: sim.includes(rotulo) ? 'Sim' : 'Não' });
  await q.getByLabel('4. Secreção (líquido)').selectOption({ label: 'NÃO' });
  await q.getByLabel('7. Voltou ao médico').selectOption({ label: 'NÃO' });
}

async function registrarTentativa(page: Page, resultado: string): Promise<void> {
  const t = secao(page, 'Tentativas');
  await t.getByLabel('Resultado').selectOption({ label: resultado });
  await t.getByRole('button', { name: 'Registrar tentativa' }).click();
}

async function irAoPainel(page: Page): Promise<void> {
  await page
    .getByRole('complementary', { name: 'Menu: Enfermagem' })
    .getByRole('link', { name: 'Painel' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
}

test('ENF-05: datas impossíveis no cadastro — o navegador barra e o servidor recusa sem gravar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await page.goto('/app/enfermagem/cirurgias/nova');
  const data = page.getByLabel('Data da cirurgia *');
  await expect(data).toHaveAttribute('min', '2000-01-01');
  await expect(data).toHaveAttribute('max', `${ANO_MAXIMO}-12-31`);
  const nome = `${PREFIXO_ENF}Datas Impossíveis`;
  await page.getByLabel('Paciente *').fill(nome);
  await page.getByLabel('Médico *').fill(MEDICO_E2E);
  await page.getByLabel('Procedimento *').selectOption(PROCEDIMENTOS.semProtese);
  // Ano com 2 dígitos, depois do ano que vem e antes de 2000.
  for (const valor of ['0026-12-07', `${ANO_MAXIMO + 1}-01-01`, '1999-01-01']) {
    await data.fill(valor);
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(page).toHaveURL(/\/app\/enfermagem\/cirurgias\/nova$/);
    expect(await invalido(data), valor).toBe(true);
  }
  await expect(page.locator('.portal-avisos .alert')).toHaveCount(0);

  for (const valor of [`${ANO_MAXIMO + 1}-01-01`, '1999-01-01', '2026-02-30']) {
    const mensagem = await recusa(
      await chamarApi(page, 'POST', '/enfermagem/cirurgias', {
        dataCirurgia: valor,
        paciente: nome,
        medico: MEDICO_E2E,
        procedimento: PROCEDIMENTOS.semProtese,
      }),
    );
    expect(mensagem).toContain('Data da cirurgia inválida (');
    expect(mensagem).toContain(`): confira o dia, o mês e o ano com 4 dígitos (de 2000 a ${ANO_MAXIMO}).`);
  }
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query('SELECT COUNT(*) AS n FROM enf_cirurgias WHERE paciente = ?', [
      nome,
    ])) as unknown as [{ n: number }[]];
    expect(Number(linhas[0]!.n)).toBe(0);
  } finally {
    await banco.encerrar();
  }
  vigia.conferir();
});

test('ENF-08: três tentativas sem sucesso — não localizado, e o cartão do painel leva a ele', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.duasTentativas);
  await expect(selos(page).nth(0)).toHaveText('Em andamento');
  await registrarTentativa(page, 'NÃO ATENDEU');
  await expect(aviso(page, 'Tentativa registrada.')).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Não localizado');
  await expect(secao(page, 'Tentativas').locator('[data-teste="tentativas"] li')).toHaveCount(3);
  await irAoPainel(page);
  await page.getByRole('link', { name: /^Não localizados: \d+$/ }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes\?status=nao_localizado$/);
  await expect(page.getByRole('link', { name: ROTEIRO.duasTentativas })).toBeVisible();
  vigia.conferir();
});

test('ENF-09: a tentativa não aceita "Atendeu" nem "WhatsApp" — nem na lista nem forçada', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.incorreto);
  const opcoes = await secao(page, 'Tentativas').getByLabel('Resultado').locator('option').allInnerTexts();
  expect(opcoes).not.toContain('ATENDEU');
  expect(opcoes.join(' ')).not.toMatch(/WHATSAPP/i);
  const id = await idDaCirurgia(ROTEIRO.incorreto);
  const antes = await tentativasNoBanco(id);
  for (const resultado of ['atendeu', 'whatsapp']) {
    const mensagem = await recusa(
      await chamarApi(page, 'POST', `/enfermagem/cirurgias/${id}/tentativas`, {
        data: hojeSP(),
        resultado,
      }),
    );
    expect(mensagem, resultado).toBe(
      'Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.',
    );
  }
  expect(await tentativasNoBanco(id)).toBe(antes);
  vigia.conferir();
});

test('ENF-11: questionário com pergunta sem resposta — o navegador pede e o servidor recusa', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.cedo);
  const q = secao(page, 'Questionário de 30 dias');
  await q.getByLabel('1. Febre ≥ 37,8 °C').selectOption({ label: 'Sim' });
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  expect(await invalido(q.getByLabel('2. Vermelhidão/calor/inchaço'))).toBe(true);
  await expect(page.locator('.portal-avisos .alert')).toHaveCount(0);
  await expect(selos(page).nth(1)).toContainText('Sem alerta');

  const id = await idDaCirurgia(ROTEIRO.cedo);
  const mensagem = await recusa(
    await chamarApi(page, 'PUT', `/enfermagem/cirurgias/${id}/questionario`, {
      contatoData: hojeSP(),
      contatoResultado: 'atendeu',
      febre: '1',
    }),
  );
  expect(mensagem).toBe(
    'Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU).',
  );
  const ficha = await chamarApi(page, 'GET', `/enfermagem/cirurgias/${id}`);
  expect((ficha.json as { cirurgia: { contatoData: string | null } }).cirurgia.contatoData).toBeNull();
  vigia.conferir();
});

test('ENF-12: um sinal leve é Observar; dois viram AVISAR CCIH e o paciente vai ao quadro do painel', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.sinais);
  const q = secao(page, 'Questionário de 30 dias');
  await responder(q, ['2. Vermelhidão/calor/inchaço']);
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(aviso(page, 'Questionário de 30 dias registrado. Confira o alerta.')).toBeVisible();
  await expect(selos(page).nth(1)).toHaveText('Observar');

  await secao(page, 'Questionário de 30 dias').getByLabel('3. Dor piorando').selectOption({ label: 'Sim' });
  await secao(page, 'Questionário de 30 dias').getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  await irAoPainel(page);
  await expect(secao(page, 'Avisar CCIH').getByRole('link', { name: ROTEIRO.sinais })).toBeVisible();
  vigia.conferir();
});

test('ENF-13: questionário antes do 30º dia vale para o alerta, mas a vigilância continua', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.cedo);
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveValue(hojeSP());
  await responder(q);
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(
    aviso(
      page,
      `Questionário registrado ANTES do 30º dia: o alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a partir de ${diaBr(20)}.`,
    ),
  ).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Aguardando 30 dias');
  await expect(selos(page).nth(1)).toHaveText('Sem queixas');
  await expect(secao(page, 'Questionário de 30 dias')).toContainText(
    `Contato antecipado em ${diaBr(0)} — ligar de novo a partir de ${diaBr(20)}`,
  );
  vigia.conferir();
});

test('ENF-14: questionário antecipado não apaga o contato de 30 dias já feito', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.contatoFeito);
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveValue(dia(-4));
  await q.getByLabel('Data do contato').fill(dia(-25));
  await q.getByLabel('1. Febre ≥ 37,8 °C').selectOption({ label: 'Sim' });
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(
    aviso(
      page,
      `O contato de 30 dias já foi realizado em ${diaBr(-4)}. Um questionário com data antes do 30º dia (${diaBr(-5)}) não substitui esse contato; para corrigir as respostas, use a data do contato realizado.`,
    ),
  ).toBeVisible();
  // O digitado fica na tela (XE19); o gravado continua o mesmo.
  await expect(q.getByLabel('1. Febre ≥ 37,8 °C')).toHaveValue('1');
  await page.reload();
  const depois = secao(page, 'Questionário de 30 dias');
  await expect(depois.getByLabel('Data do contato')).toHaveValue(dia(-4));
  await expect(depois.getByLabel('1. Febre ≥ 37,8 °C')).toHaveValue('0');
  await expect(selos(page).nth(1)).toHaveText('Sem queixas');
  vigia.conferir();
});

test('ENF-15: óbito relatado na ligação encerra, vira AVISAR CCIH e sai da fila', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.obito);
  await registrarTentativa(page, 'PACIENTE FALECEU');
  const alerta = aviso(
    page,
    'Tentativa registrada: PACIENTE FALECEU. AVISAR CCIH no mesmo dia. A vigilância deste paciente foi encerrada.',
  );
  await expect(alerta).toBeVisible();
  await expect(alerta).toHaveClass(/alert-warning/);
  await expect(selos(page).nth(0)).toHaveText('Encerrado');
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  await irAoPainel(page);
  await expect(secao(page, 'Avisar CCIH').getByRole('link', { name: ROTEIRO.obito })).toBeVisible();
  await expect(
    secao(page, 'Ligações do dia (30 dias)').getByRole('link', { name: ROTEIRO.obito }),
  ).toHaveCount(0);
  vigia.conferir();
});

test('ENF-16: recusa encerra a vigilância; número incorreto não encerra', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.recusou);
  await registrarTentativa(page, 'PACIENTE RECUSOU');
  await expect(
    aviso(
      page,
      'Tentativa registrada. A vigilância deste paciente foi encerrada (PACIENTE RECUSOU): não é preciso ligar de novo.',
    ),
  ).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Encerrado');
  await expect(selos(page).nth(1)).not.toHaveText('AVISAR CCIH');

  await abrirFicha(page, ROTEIRO.incorreto);
  await registrarTentativa(page, 'NÚMERO INCORRETO');
  await expect(aviso(page, /^\s*Tentativa registrada\.\s*$/)).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Em andamento');
  vigia.conferir();
});

test('ENF-17: data da ligação fora do período — o navegador limita e o servidor recusa', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.incorreto);
  const id = await idDaCirurgia(ROTEIRO.incorreto);
  const antes = await tentativasNoBanco(id);
  const t = secao(page, 'Tentativas');
  const data = t.getByLabel('Data', { exact: true });
  await expect(data).toHaveAttribute('min', dia(-31));
  await expect(data).toHaveAttribute('max', hojeSP());
  for (const valor of [dia(-32), dia(1)]) {
    await data.fill(valor);
    await t.getByRole('button', { name: 'Registrar tentativa' }).click();
    expect(await invalido(data), valor).toBe(true);
  }
  await expect(page.locator('.portal-avisos .alert')).toHaveCount(0);

  const fora = await recusa(
    await chamarApi(page, 'POST', `/enfermagem/cirurgias/${id}/tentativas`, {
      data: dia(-32),
      resultado: 'nao_atendeu',
    }),
  );
  expect(fora).toContain('Data da tentativa fora do período (');
  expect(fora).toContain(
    `): precisa estar entre a data da cirurgia (${diaBr(-31)}) e hoje. Se a data da cirurgia estiver errada, corrija em Editar.`,
  );
  const anoCurto = await recusa(
    await chamarApi(page, 'POST', `/enfermagem/cirurgias/${id}/tentativas`, {
      data: '26-12-07',
      resultado: 'nao_atendeu',
    }),
  );
  expect(anoCurto).toBe(
    `Data da tentativa inválida (26-12-07). Confira o dia, o mês e o ano com 4 dígitos (de 2000 a ${ANO_MAXIMO}).`,
  );
  expect(await tentativasNoBanco(id)).toBe(antes);

  // A mesma regra no campo "Data do contato" do questionário.
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveAttribute('min', dia(-31));
  await expect(q.getByLabel('Data do contato')).toHaveAttribute('max', hojeSP());
  vigia.conferir();
});

test('ENF-18: ligação para cirurgia marcada no futuro não é gravada', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.marcada);
  const id = await idDaCirurgia(ROTEIRO.marcada);
  const t = secao(page, 'Tentativas');
  await t.getByLabel('Resultado').selectOption({ label: 'NÃO ATENDEU' });
  await t.getByRole('button', { name: 'Registrar tentativa' }).click();
  // A data mínima do campo é a da cirurgia, que ainda não chegou.
  expect(await invalido(t.getByLabel('Data', { exact: true }))).toBe(true);
  await expect(page.locator('.portal-avisos .alert')).toHaveCount(0);
  const mensagem = await recusa(
    await chamarApi(page, 'POST', `/enfermagem/cirurgias/${id}/tentativas`, { resultado: 'nao_atendeu' }),
  );
  expect(mensagem).toBe(
    `A cirurgia está marcada para ${diaBr(10)}: ainda não há ligação a registrar. Se a data da cirurgia estiver errada, corrija em Editar.`,
  );
  expect(await tentativasNoBanco(id)).toBe(0);
  vigia.conferir();
});

test('ENF-19: sinais no retorno de 60 dias viram AVISAR CCIH', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.sessenta);
  await expect(selos(page).nth(1)).toHaveText('Sem queixas');
  const r60 = secao(page, 'Retorno de 60 dias');
  await expect(r60.getByLabel('Resultado')).toHaveValue('atendeu');
  await r60.getByLabel('Sinais de infecção relatados?').selectOption({ label: 'Sim' });
  await r60.getByRole('button', { name: 'Salvar retorno de 60 dias' }).click();
  await expect(aviso(page, 'Retorno de 60 dias registrado.')).toBeVisible();
  await expect(secao(page, 'Retorno de 60 dias').locator('.card-header .badge')).toHaveText('Realizado');
  await expect(secao(page, 'Retorno de 60 dias').getByLabel('Sinais de infecção relatados?')).toHaveValue(
    '1',
  );
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  vigia.conferir();
});

test('ENF-20 e ENF-21: retorno de 90 dias sem falar é tentativa; antes do 90º dia continua pendente', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.noventa);
  const id = await idDaCirurgia(ROTEIRO.noventa);
  const r90 = () => secao(page, 'Retorno de 90 dias');
  await expect(r90().locator('.card-header .badge')).toHaveText('Aguardando');
  await expect(r90()).toContainText(`Ligar a partir de ${diaBr(25)}`);
  const antes = await tentativasNoBanco(id);

  // ENF-20: "NÃO ATENDEU" no retorno é só uma tentativa.
  await r90().getByLabel('Resultado').selectOption({ label: 'NÃO ATENDEU' });
  await r90().getByRole('button', { name: 'Salvar retorno de 90 dias' }).click();
  await expect(aviso(page, 'Tentativa registrada; o retorno de 90 dias continua pendente.')).toBeVisible();
  await expect(r90().locator('.card-header .badge')).not.toHaveText('Realizado');
  await expect(secao(page, 'Tentativas').locator('[data-teste="tentativas"] li')).toHaveCount(antes + 1);
  expect(await tentativasNoBanco(id)).toBe(antes + 1);

  // ENF-21: "ATENDEU" antes do 90º dia é aceito, mas o retorno continua pendente.
  await r90().getByLabel('Resultado').selectOption({ label: 'ATENDEU' });
  await r90().getByLabel('Sinais de infecção relatados?').selectOption({ label: 'Não' });
  await r90().getByRole('button', { name: 'Salvar retorno de 90 dias' }).click();
  await expect(
    aviso(
      page,
      `Retorno de 90 dias registrado ANTES do 90º dia: continua pendente — ligue de novo a partir de ${diaBr(25)}.`,
    ),
  ).toBeVisible();
  await expect(r90().locator('.card-header .badge')).not.toHaveText('Realizado');
  vigia.conferir();
});

test('ENF-22: cirurgia sem prótese não tem retornos (e o envio forçado é recusado)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await abrirFicha(page, ROTEIRO.recusou);
  await expect(page.getByText('Prótese · 90 dias')).toHaveCount(0);
  await expect(secao(page, 'Retorno de 60 dias')).toHaveCount(0);
  await expect(secao(page, 'Retorno de 90 dias')).toHaveCount(0);
  await abrirFicha(page, ROTEIRO.noventa);
  await expect(secao(page, 'Retorno de 60 dias')).toBeVisible();
  await expect(secao(page, 'Retorno de 90 dias')).toBeVisible();

  const id = await idDaCirurgia(ROTEIRO.incorreto);
  const mensagem = await recusa(
    await chamarApi(page, 'PUT', `/enfermagem/cirurgias/${id}/retornos/60`, {
      data: hojeSP(),
      resultado: 'atendeu',
      sinais: '0',
    }),
  );
  expect(mensagem).toBe(
    'Cirurgia sem prótese: não há retorno de 60 dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.',
  );
  vigia.conferir();
});

test('ENF-26: roteiro da ligação, aberto pelo painel', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  await page.goto('/app/enfermagem');
  await page.getByRole('link', { name: 'Roteiro', exact: true }).first().click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/roteiro$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Roteiro da ligação' })).toBeVisible();
  await expect(page).toHaveTitle(/^Roteiro/);
  await expect(
    page.getByRole('complementary', { name: 'Menu: Enfermagem' }).getByRole('link', { name: 'Roteiro' }),
  ).toHaveClass(/active/);
  await page.getByRole('link', { name: 'Painel', exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  vigia.conferir();
});

test('ENF-30: operador não abre Importar nem Listas pela URL (nem pela API)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfOperador');
  for (const tela of ['/app/enfermagem/importar', '/app/enfermagem/listas']) {
    await page.goto(tela);
    await expect(page.getByRole('heading', { name: 'Acesso negado' }), tela).toBeVisible();
    await expect(page.getByText(SEM_PERMISSAO), tela).toBeVisible();
  }
  expect((await chamarApi(page, 'GET', '/enfermagem/listas')).status).toBe(403);
  expect(
    (await chamarApi(page, 'POST', '/enfermagem/listas/medicos', { nome: `${PREFIXO_ENF}Operador` })).status,
  ).toBe(403);
  vigia.conferir();
});

test('EF37: ficha inexistente ou com id que não é número — "Cirurgia não encontrada."', async ({ page }) => {
  const vigia = vigiar(page);
  // A recusa chega como 404 (o navegador a anota no console).
  vigia.permitir(/status of 404/);
  await entrar(page, 'enfOperador');
  for (const id of ['999999999', '12abc']) {
    await page.goto(`/app/enfermagem/cirurgias/${id}`);
    await expect(page.getByText('Cirurgia não encontrada.'), id).toBeVisible();
    await expect(page).toHaveTitle(/^Ficha da cirurgia/);
  }
  vigia.conferir();
});
