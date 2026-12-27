/**
 * Tela de auditoria e atividade recente (docs/porte-nucleo.md NC36, NC37,
 * XN10, XN11, PDN3 e §7.3) contra o build de produção.
 *
 *  - O admin global vê a Visão geral com a atividade recente e o log de
 *    auditoria: filtro por módulo (o "core" traz também as linhas sem módulo),
 *    50 por página com "Mais antigos", IP mascarado e "Mostrar IP", que
 *    registra na auditoria quem viu.
 *  - Quem não é admin global não vê o item nem a tela, e a API recusa: o IP
 *    nunca sai para quem não tem a permissão.
 *
 * As linhas semeadas são fictícias, do módulo MODULO_AUDITORIA_E2E (do
 * catálogo, sem tela no app que audite), com ações que começam por "e2e.auditoria." e IPs de
 * documentação; o fim do arquivo e o preparar.ts as apagam.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { ACAO_E2E, idDaConta, limparNucleo, MODULO_AUDITORIA_E2E } from './apoio/nucleo';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const banco = abrirBanco();
const RESTRITO = 'Acesso restrito aos administradores da plataforma.';
const SEMEADAS = 55;
let idsSemeados: number[] = [];

test.beforeAll(async () => {
  await limparNucleo(banco.pool);
  const admin = await idDaConta(banco.pool, 'admin');
  idsSemeados = [];
  for (let i = 1; i <= SEMEADAS; i++) {
    const [r] = (await banco.pool.query(
      `INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address)
       VALUES (?, ?, ?, 'chat_channels', ?, '{"campo":"fictício"}', ?)`,
      [admin, MODULO_AUDITORIA_E2E, `${ACAO_E2E}${i}`, String(i), `192.0.2.${i}`],
    )) as unknown as [{ insertId: number }];
    idsSemeados.push(r.insertId);
  }
  // Sem módulo (como o login do PHP pela linha de comando): o selo e o filtro "core" (PDN3).
  await banco.pool.query(
    `INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address)
     VALUES (NULL, NULL, ?, NULL, NULL, NULL, '')`,
    [`${ACAO_E2E}semmodulo`],
  );
});
test.afterAll(async () => {
  await limparNucleo(banco.pool);
  await banco.encerrar();
});

async function abrirMenuDoUsuario(page: Page) {
  await page.locator('.portal-topbar .dropdown-toggle').click();
}

test('admin global: Visão geral com a atividade recente; log com filtro, "Mais antigos", IP mascarado e "Mostrar IP" auditado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await abrirMenuDoUsuario(page);
  await page.getByRole('link', { name: 'Administração' }).click();
  await expect(page).toHaveURL(/\/app\/admin$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Administração da plataforma' })).toBeVisible();
  // Atividade recente (NC37): as 12 últimas, a mais nova primeiro, com o login
  // que acabou de acontecer entre elas. O outro worker do e2e (a faixa da
  // Manutenção do playwright.config.ts, com --workers=2; conferência final da
  // etapa 5, porte-enfermagem.md §19.2) pode auditar no mesmo instante, por
  // isso o login do Administrador é procurado nas linhas e a ordem é
  // conferida pelo "Quando".
  const recentes = page.locator('[data-teste="atividade-recente"] tbody tr');
  await expect(recentes).toHaveCount(12);
  const login = recentes
    .filter({ has: page.locator('td[data-rotulo="Ação"]', { hasText: /^login$/ }) })
    .filter({ has: page.locator('td[data-rotulo="Usuário"]', { hasText: /^Administrador$/ }) });
  await expect(login.first()).toBeVisible();
  const quando = (await recentes.locator('td[data-rotulo="Quando"]').allInnerTexts()).map((t) => t.trim());
  for (const q of quando) expect(q).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2}$/);
  // dd/mm hh:mm → mm/dd hh:mm, que ordena como texto (as linhas são de agora).
  const ordenavel = quando.map((q) => `${q.slice(3, 5)}/${q.slice(0, 2)} ${q.slice(6)}`);
  expect(ordenavel).toEqual([...ordenavel].sort().reverse());
  await expect(page.locator('[data-teste="atividade-recente"]')).not.toContainText('192.0.2.');

  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('link', { name: 'Visão geral' })).toHaveClass(/active/);
  await lateral.getByRole('link', { name: 'Auditoria' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/auditoria$/);
  await expect(page).toHaveTitle(/^Auditoria — /);
  await expect(page.getByRole('heading', { level: 1, name: 'Log de auditoria' })).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Auditoria' })).toHaveClass(/active/);
  const tabela = page.locator('[data-teste="tabela-auditoria"]');
  await expect(tabela.locator('thead th')).toHaveText([
    'Quando',
    'Usuário',
    'Módulo',
    'Ação',
    'Entidade',
    'IP',
  ]);

  // Filtro por módulo (troca na hora, como o onchange do PHP): 50 por página, a mais nova primeiro.
  const filtro = page.getByLabel('Módulo', { exact: true });
  await expect(filtro.locator('option').first()).toHaveText('Todos os módulos');
  await expect(filtro.locator('option').nth(1)).toHaveText('core');
  await expect(filtro.locator('option').nth(2)).toHaveText('admin');
  // O onchange com um módulo da lista; o fictício (que nenhuma tela audita, nem
  // está no catálogo) entra no filtro pelo endereço, como o ?module= do PHP.
  await filtro.selectOption('admin');
  await expect(page).toHaveURL(/modulo=admin$/);
  await page.goto(`/app/admin/auditoria?modulo=${MODULO_AUDITORIA_E2E}`);
  await expect(filtro).toHaveValue(MODULO_AUDITORIA_E2E);
  const linhas = tabela.locator('tbody tr');
  await expect(linhas).toHaveCount(50);
  const primeira = linhas.first();
  await expect(primeira.locator('td[data-rotulo="Ação"]')).toHaveText(`${ACAO_E2E}${SEMEADAS}`);
  await expect(primeira.locator('td[data-rotulo="Quando"]')).toHaveText(
    /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/,
  );
  await expect(primeira.locator('td[data-rotulo="Usuário"]')).toHaveText('Administrador');
  await expect(primeira.locator('td[data-rotulo="Módulo"] .badge')).toHaveText(MODULO_AUDITORIA_E2E);
  await expect(primeira.locator('td[data-rotulo="Entidade"]')).toHaveText(`chat_channels #${SEMEADAS}`);
  // IP mascarado (XN10): o completo não está em lugar nenhum da tabela; os detalhes nunca aparecem.
  await expect(primeira.locator('[data-teste="ip-mascarado"]')).toHaveText('192.0.2.x');
  await expect(tabela).not.toContainText(`192.0.2.${SEMEADAS}`);
  await expect(tabela).not.toContainText('fictício');

  // "Mais antigos" (XN11): as 5 que sobram; "Mais recentes" volta ao começo.
  await page.getByRole('link', { name: 'Mais antigos' }).click();
  await expect(page).toHaveURL(/antes=\d+/);
  await expect(linhas).toHaveCount(SEMEADAS - 50);
  await expect(linhas.last().locator('td[data-rotulo="Ação"]')).toHaveText(`${ACAO_E2E}1`);
  await expect(page.getByRole('link', { name: 'Mais antigos' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Mais recentes' }).click();
  await expect(linhas).toHaveCount(50);

  // "Mostrar IP": revela o daquela linha e grava na auditoria quem viu (audit.ip_revelado).
  const admin = await idDaConta(banco.pool, 'admin');
  await primeira.getByRole('button', { name: /^Mostrar IP/ }).click();
  await expect(primeira.locator('[data-teste="ip-revelado"]')).toHaveText(`192.0.2.${SEMEADAS}`);
  const alvo = idsSemeados[SEMEADAS - 1]!;
  const [revelacoes] = (await banco.pool.query(
    "SELECT user_id, module, entity, details FROM audit_log WHERE action = 'audit.ip_revelado' AND entity_id = ?",
    [String(alvo)],
  )) as unknown as [{ user_id: number; module: string; entity: string; details: string | null }[]];
  expect(revelacoes).toEqual([{ user_id: admin, module: 'admin', entity: 'audit_log', details: null }]);
  // As outras linhas continuam mascaradas.
  await expect(linhas.nth(1).locator('[data-teste="ip-mascarado"]')).toHaveText('192.0.2.x');

  // Filtro "core": também as linhas sem módulo, com o selo "core" e o IP vazio como "—" (PDN3).
  await filtro.selectOption('core');
  const semModulo = linhas.filter({ hasText: `${ACAO_E2E}semmodulo` });
  await expect(semModulo).toHaveCount(1);
  await expect(semModulo.locator('td[data-rotulo="Módulo"] .badge')).toHaveText('core');
  await expect(semModulo.locator('td[data-rotulo="Usuário"]')).toHaveText('—');
  await expect(semModulo.locator('td[data-rotulo="IP"]')).toHaveText('—');
  vigia.conferir();
});

test('sem a permissão da auditoria: nem o item nem a tela; a API recusa e o IP não sai', async ({ page }) => {
  const vigia = vigiar(page);
  // Entra na Administração pelo painel de Documentos, sem ser admin global.
  await entrar(page, 'nucleoGestor');
  await abrirMenuDoUsuario(page);
  await page.getByRole('link', { name: 'Administração' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Administração' })).toBeVisible();
  await expect(page.getByText('A gestão de usuários, grupos e permissões é feita pelos')).toBeVisible();
  await expect(page.locator('[data-teste="atividade-recente"]')).toHaveCount(0);
  const cartao = page.locator('.portal-module-card');
  await expect(cartao).toContainText('Documentos');
  await expect(cartao).toContainText('Setores · Categorias · Usuários do setor');
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('link')).toHaveText(['Visão geral', 'Documentos']);

  await page.goto('/app/admin/auditoria');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(page.getByText(RESTRITO)).toBeVisible();
  for (const caminho of ['/admin/auditoria', '/admin/auditoria/recentes']) {
    const r = await chamarApi(page, 'GET', caminho);
    expect(r.status, caminho).toBe(403);
    expect(r.json).toMatchObject({ mensagem: RESTRITO });
  }
  const gestor = await idDaConta(banco.pool, 'nucleoGestor');
  const revelar = await chamarApi(page, 'POST', `/admin/auditoria/${idsSemeados[0]}/ip`);
  expect(revelar.status).toBe(403);
  expect(JSON.stringify(revelar.json)).not.toContain('192.0.2.');
  const [nada] = (await banco.pool.query(
    "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'audit.ip_revelado' AND user_id = ?",
    [gestor],
  )) as unknown as [{ n: number }[]];
  expect(Number(nada[0]!.n)).toBe(0);

  // Sem acesso nenhum à Administração: nem o link no menu do usuário; a Visão geral recusa.
  const outra = await page.context().browser()!.newContext();
  const leitora = await outra.newPage();
  const vigiaLeitora = vigiar(leitora);
  await entrar(leitora, 'nucleoLeitora');
  await abrirMenuDoUsuario(leitora);
  await expect(leitora.getByRole('link', { name: 'Administração' })).toHaveCount(0);
  await leitora.goto('/app/admin');
  await expect(leitora.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(leitora.getByText(RESTRITO)).toBeVisible();
  vigiaLeitora.conferir();
  await outra.close();
  vigia.conferir();
});

test('celular (390 px): Visão geral e log de auditoria sem rolagem lateral', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin');
  await expect(page.locator('[data-teste="atividade-recente"] tbody tr')).toHaveCount(12);
  await semRolagemHorizontal(page);
  await page.goto(`/app/admin/auditoria?modulo=${MODULO_AUDITORIA_E2E}`);
  await expect(page.locator('[data-teste="tabela-auditoria"] tbody tr')).toHaveCount(50);
  await semRolagemHorizontal(page);
  vigia.conferir();
  await contexto.close();
});
