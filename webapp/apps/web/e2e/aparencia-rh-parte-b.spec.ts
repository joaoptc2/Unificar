/**
 * RH parte (b), revisão 1 (docs/porte-rh.md, "Revisão, rodada 1"):
 *
 *  - web1-01/02/03: a semana e a escala mensal nos temas claro, escuro e
 *    "seguir o aparelho" com o aparelho escuro, sem texto abaixo de 4,5:1 — o
 *    selo do modelo azul (#0d6efd) e a célula P com texto branco, o botão
 *    "Imprimir" que acompanha o tema e as iniciais dos dias da semana;
 *  - web1-04: a folha impressa com print-color-adjust: exact;
 *  - web1-05: as letras da legenda lidas pelo leitor de tela ("P Plantão");
 *  - web1-07: o formulário do vencimento recusa emissão depois do vencimento
 *    e o do compromisso recusa fim antes do início, sem ir ao servidor.
 *
 * Muda a marca do banco do e2e (theme_mode): roda no projeto `exclusivos` (o
 * nome começa por "aparencia"), guarda a marca antes e a devolve no fim. A
 * escala de teste fica num mês distante (03/2031), num modelo próprio, e é
 * apagada no fim — os outros specs contam os plantões do mês corrente.
 */
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, coresDe, contraste, medirContraste } from './apoio/contraste';
import { RH_E2E } from './apoio/rh';
import { entrar, interceptarImpressao, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const TELA = { width: 1400, height: 1000 };
const MODELO = 'Revisão 1 azul (e2e)';
const DIA = '2031-03-10';
const MES = DIA.slice(0, 7);
let setor = 0;

async function um<T>(sql: string, valores: unknown[]): Promise<T> {
  const [linhas] = (await banco.pool.query(sql, valores)) as unknown as [T[]];
  expect(linhas.length, sql).toBe(1);
  return linhas[0]!;
}

async function apagarEscalaDeTeste(): Promise<void> {
  await banco.pool.query(
    'DELETE s FROM rh_shifts s JOIN rh_shift_templates t ON t.id = s.template_id WHERE t.name = ?',
    [MODELO],
  );
  await banco.pool.query('DELETE FROM rh_shift_templates WHERE name = ?', [MODELO]);
}

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  await apagarEscalaDeTeste();
  setor = Number(
    (
      await um<{ id: number }>('SELECT id FROM rh_departments WHERE name = ?', [
        RH_E2E.departamentos.enfermagem,
      ])
    ).id,
  );
  const ana = Number(
    (
      await um<{ id: number }>('SELECT id FROM rh_employees WHERE cpf = ?', [
        RH_E2E.funcionarios.ana.cpf.replace(/\D/g, ''),
      ])
    ).id,
  );
  // O azul do modelo padrão do PHP (sql/modules/rh.sql: '12x36 Dia').
  await banco.pool.query(
    "INSERT INTO rh_shift_templates (name, work_hours, rest_hours, color, active) VALUES (?, 12, 36, '#0d6efd', 1)",
    [MODELO],
  );
  const modelo = Number(
    (await um<{ id: number }>('SELECT id FROM rh_shift_templates WHERE name = ?', [MODELO])).id,
  );
  await banco.pool.query(
    `INSERT INTO rh_shifts (employee_id, department_id, template_id, shift_date, start_time, end_time, type, status)
     VALUES (?, ?, ?, ?, '07:00:00', '19:00:00', 'regular', 'agendado')`,
    [ana, setor, modelo, DIA],
  );
});

test.afterAll(async () => {
  try {
    await apagarEscalaDeTeste();
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

const MODOS = [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const;

/**
 * As cores de preenchimento ("r g b rg") dos fluxos de conteúdo de um PDF do
 * Chromium (comprimidos com Flate). Serve para saber se o fundo de uma célula
 * foi pintado na folha impressa.
 */
function preenchimentosDoPdf(pdf: Buffer): Array<[number, number, number]> {
  const cores: Array<[number, number, number]> = [];
  const texto = pdf.toString('latin1');
  const fluxo = /stream\r?\n/g;
  for (let m = fluxo.exec(texto); m; m = fluxo.exec(texto)) {
    const inicio = m.index + m[0].length;
    const fim = texto.indexOf('endstream', inicio);
    if (fim < 0) break;
    let conteudo: string;
    try {
      conteudo = inflateSync(pdf.subarray(inicio, fim)).toString('latin1');
    } catch {
      continue;
    }
    for (const c of conteudo.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg/g)) cores.push([+c[1]!, +c[2]!, +c[3]!]);
  }
  return cores;
}

async function medir(page: Page, caminho: string, espera: string): Promise<string[]> {
  await page.goto(caminho);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(espera).first()).toBeVisible();
  return abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `${caminho}: ${m.onde} ${m.razao}:1`);
}

for (const { modo, aparelho } of MODOS) {
  test(`escalas no tema ${modo} (aparelho ${aparelho}): semana e mensal sem texto abaixo de 4,5:1 (web1-01, web1-02, web1-03)`, async ({
    browser,
  }) => {
    test.slow();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const contexto = await browser.newContext({
      viewport: TELA,
      colorScheme: aparelho,
      deviceScaleFactor: 1,
    });
    const vigia = vigiar(contexto);
    const page = await contexto.newPage();
    await entrar(page, 'rhCompleto');
    const falhas: string[] = [];
    const semana = `/app/rh/escalas?departamento=${setor}&semana=${DIA}`;
    falhas.push(...(await medir(page, semana, 'main .badge')));
    // web1-01: o selo azul do modelo com texto branco (4,5:1; o #212529 dava 3,43:1).
    const selo = page.locator('main .badge', { hasText: MODELO }).first();
    await expect(selo).toBeVisible();
    const corSelo = await coresDe(page, `main .badge:has-text("${MODELO}")`);
    expect.soft(contraste(corSelo.cor, corSelo.fundo), 'selo do modelo').toBeGreaterThanOrEqual(4.5);
    const mensal = `/app/rh/escalas/mensal?mes=${MES}&departamento=${setor}`;
    falhas.push(...(await medir(page, mensal, 'main .esc-cel.esc-P')));
    const corP = await coresDe(page, 'main .esc-cel.esc-P');
    expect.soft(contraste(corP.cor, corP.fundo), 'célula P').toBeGreaterThanOrEqual(4.5);
    // web1-02: o "Imprimir" acompanha o tema (no escuro, o btn-outline-dark dava 1,14:1).
    await expect.soft(page.getByRole('link', { name: 'Imprimir' })).toHaveClass(/btn-outline-secondary/);
    expect.soft(falhas, 'texto abaixo de 4,5:1').toEqual([]);
    await contexto.close();
    vigia.conferir();
  });
}

test('folha impressa com print-color-adjust: exact e legenda lida pelo leitor de tela (web1-04, web1-05)', async ({
  page,
  context,
}) => {
  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'claro');
  const vigia = vigiar(context);
  await interceptarImpressao(context);
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/escalas/mensal?mes=${MES}&departamento=${setor}`);
  const legenda = page.locator('div:has(> span > .esc-key.esc-P)');
  await expect(legenda).toBeVisible();
  const arvore = await legenda.ariaSnapshot();
  for (const t of ['P Plantão', 'F Férias', 'A Afastado']) expect.soft(arvore, 'legenda').toContain(t);
  await page.emulateMedia({ media: 'print' });
  await page.goto(`/app/rh/escalas/mensal/imprimir?mes=${MES}&departamento=${setor}`);
  const folha = page.locator('.rh-escala-impressa');
  await expect(folha).toBeVisible();
  const ajuste = await folha.evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.printColorAdjust, s.getPropertyValue('-webkit-print-color-adjust')];
  });
  expect.soft(ajuste[0], 'folha').toBe('exact');
  const celulaP = page.locator('.rh-escala-impressa td.p').first();
  await expect(celulaP).toBeVisible();
  expect
    .soft(await celulaP.evaluate((el) => getComputedStyle(el).printColorAdjust), 'célula P')
    .toBe('exact');
  // Com "Gráficos de fundo" desligado (printBackground: false), o azul do
  // plantão (#0d6efd = 13, 110, 253) continua pintado na folha.
  const azul = preenchimentosDoPdf(await page.pdf({ printBackground: false, landscape: true })).filter(
    ([r, g, b]) =>
      Math.abs(r - 13 / 255) < 0.01 && Math.abs(g - 110 / 255) < 0.01 && Math.abs(b - 253 / 255) < 0.01,
  );
  expect(azul.length, 'fundo azul da célula P no PDF sem gráficos de fundo').toBeGreaterThan(0);
  vigia.conferir();
});

test('formulários recusam a ordem invertida antes de enviar (web1-07)', async ({ page, context }) => {
  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'claro');
  const vigia = vigiar(context);
  const pedidos: string[] = [];
  page.on('request', (r) => {
    if (['POST', 'PUT'].includes(r.method()) && /\/api\/rh\/(vencimentos|agenda)/.test(r.url()))
      pedidos.push(r.url());
  });
  await entrar(page, 'rhCompleto');

  await page.goto('/app/rh/vencimentos/novo');
  await page.getByLabel('Funcionário').selectOption({ label: RH_E2E.funcionarios.ana.nome });
  await page.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Outro' });
  await page.getByLabel('Título').fill('Revisão 1 ordem (e2e)');
  await page.getByLabel('Data de Emissão').fill('2027-05-01');
  await page.getByLabel('Data de Vencimento').fill('2027-01-01');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  const alerta = page.getByRole('alert');
  await expect(alerta).toContainText('A data de emissão não pode ser depois do vencimento.');
  await expect(alerta).toBeFocused();
  await expect(page).toHaveURL(/\/rh\/vencimentos\/novo/);

  await page.goto('/app/rh/agenda/novo');
  await page.getByLabel('Título').fill('Revisão 1 ordem (e2e)');
  await page.getByLabel('Data', { exact: true }).fill('2031-03-12');
  await page.getByLabel('Hora Início').fill('15:00');
  await page.getByLabel('Hora Fim').fill('09:00');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  // XR133: a mensagem agora orienta a marcar "Termina no dia seguinte" quando for o caso.
  await expect(page.getByRole('alert')).toContainText('O horário de fim não é depois do início.');
  await expect(page).toHaveURL(/\/rh\/agenda\/novo/);
  expect(pedidos).toEqual([]);
  vigia.conferir();
});
