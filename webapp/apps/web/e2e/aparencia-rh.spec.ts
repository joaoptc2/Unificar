/**
 * RH parte (a), revisão 1 (web1-02, web1-03): as telas do RH passam pelo tema
 * que a Aparência publica — modo claro, escuro e "seguir o aparelho" com o
 * aparelho escuro — sem texto abaixo de 4,5:1 (3:1 no texto grande): a
 * lista, a ficha (Dados, Salário com o quadro do salário atual, Vencimentos
 * com o selo "próximo"), a impressão da ficha, os treinamentos e as abas da
 * Administração › RH (departamentos, cargos, acessos e o reenvio da senha
 * padrão com as pílulas do escopo).
 *
 * Muda a marca do banco do e2e (theme_mode): roda no projeto `exclusivos` (o
 * nome começa por "aparencia"), guarda a marca antes e a devolve no fim.
 */
import { expect, test, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { RH_E2E } from './apoio/rh';
import { entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const TELA = { width: 1400, height: 1000 };

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
});

test.afterAll(async () => {
  try {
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

async function idDaAna(): Promise<number> {
  const [linhas] = (await banco.pool.query('SELECT id FROM rh_employees WHERE cpf = ?', [
    RH_E2E.funcionarios.ana.cpf.replace(/\D/g, ''),
  ])) as unknown as [{ id: number }[]];
  expect(linhas.length, 'a Ana do e2e (apoio/rh.ts)').toBe(1);
  return Number(linhas[0]!.id);
}

async function medir(page: Page, caminho: string, escopo: string, espera?: string): Promise<string[]> {
  await page.goto(caminho);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(espera ?? escopo).first()).toBeVisible();
  return abaixoDoMinimo(await medirContraste(page, escopo)).map((m) => `${caminho}: ${m.onde} ${m.razao}:1`);
}

for (const { modo, aparelho } of MODOS) {
  test(`RH no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo de 4,5:1, inclusive o salário atual e a impressão`, async ({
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
    const ana = await idDaAna();
    const falhas: string[] = [];
    falhas.push(...(await medir(page, '/app/rh/funcionarios', 'main', 'main table')));
    falhas.push(...(await medir(page, `/app/rh/funcionarios/${ana}`, 'main')));
    // web1-02: o quadro do salário atual (o valor em display-6) no tema da página.
    falhas.push(...(await medir(page, `/app/rh/funcionarios/${ana}#tabSalario`, 'main', 'main .display-6')));
    falhas.push(...(await medir(page, `/app/rh/funcionarios/${ana}#tabVencimentos`, 'main', 'main .badge')));
    falhas.push(...(await medir(page, `/app/rh/funcionarios/${ana}/impressao`, 'body', '.rh-impressao')));
    falhas.push(...(await medir(page, '/app/rh/treinamentos', 'main')));
    for (const aba of ['departamentos', 'cargos', 'acessos']) {
      falhas.push(...(await medir(page, `/app/admin/rh/${aba}`, 'main', 'main table')));
    }
    falhas.push(...(await medir(page, '/app/admin/rh/acessos/reenvio', 'main', 'main .nav-pills')));
    falhas.push(
      ...(await medir(page, '/app/admin/rh/acessos/reenvio?escopo=todos', 'main', 'main .nav-pills')),
    );
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}
