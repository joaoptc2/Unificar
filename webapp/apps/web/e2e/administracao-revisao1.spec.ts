/**
 * Revisão da etapa 3, rodada 1 — os achados da lente web
 * (docs/porte-administracao.md, "Revisão, rodada 1"), com o gesto de quem usa:
 *
 *  - web1-01: a conta reaberta depois de incluir a pessoa num grupo pela tela
 *    de Grupos mostra o grupo marcado, e salvar só o nome não a tira dele;
 *  - web1-02: a conta desativada noutra aba aparece desativada quando é
 *    reaberta (o interruptor "Ativo" não volta ligado da cópia em cache);
 *  - web1-03: em "Meu perfil", voltar à aba não apaga o telefone digitado
 *    quando o perfil mudou noutra aba;
 *  - web1-04: a lista de usuários no celular junta os módulos numa linha;
 *  - web1-05: Enter em "Próxima" até a última página deixa o foco no botão, a
 *    troca é anunciada, e uma página além do total cai na última;
 *  - web1-06: "Configurar 2FA" leva o foco ao passo 1.
 *
 * As contas e o grupo são criados direto no banco (prefixo e2e_tela_ e
 * "E2E ..."), apagados no fim; a senha é a do e2e (o hash do admin do banco
 * local).
 */
import { expect, test, type Page } from '@playwright/test';
import { Administracao } from '@unificar/shared';
import { PREFIXO_CONTA_TELA } from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { SENHA } from './apoio/contas';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { entrar, vigiar } from './apoio/telas';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const banco = abrirBanco();
const P = `${PREFIXO_CONTA_TELA}rev1_`;
const GRUPO = 'E2E Revisao1 grupo';
const lateral = (page: Page) => page.getByRole('complementary', { name: 'Menu: Administração' });

async function criarConta(usuario: string, nome: string): Promise<number> {
  const [r] = (await banco.pool.query(
    `INSERT INTO users (name, username, email, password_hash, active, password_changed_at)
     SELECT ?, ?, ?, password_hash, 1, NOW() FROM users WHERE username = 'admin'`,
    [nome, usuario, `${usuario.replace(/_/g, '.')}@example.com`],
  )) as unknown as [{ insertId: number }];
  return r.insertId;
}

async function valor<T>(consulta: string, args: unknown[]): Promise<T | undefined> {
  const [linhas] = (await banco.pool.query(consulta, args)) as unknown as [Record<string, T>[]];
  const l = linhas[0];
  return l ? Object.values(l)[0] : undefined;
}

async function entrarCom(page: Page, usuario: string): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(usuario);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).not.toHaveURL(/\/app\/entrar/);
}

async function abrirContaPelaLista(page: Page, nome: string): Promise<void> {
  await lateral(page).getByRole('link', { name: 'Usuários', exact: true }).click();
  await page.getByLabel(M.buscarUsuarios).fill(nome);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await page.getByRole('link', { name: `Editar ${nome}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: M.editarUsuario })).toBeVisible();
}

// Cada teste passa por várias telas (lista, grupo, conta de novo): o tempo de
// 30 s do projeto é curto com a máquina carregada.
test.describe.configure({ timeout: 90_000 });

test.afterAll(async () => {
  await banco.pool.query(
    `DELETE m FROM user_group_members m JOIN user_groups g ON g.id = m.group_id WHERE g.name = ?`,
    [GRUPO],
  );
  await banco.pool.query('DELETE FROM user_groups WHERE name = ?', [GRUPO]);
  await banco.pool.query('DELETE FROM users WHERE username LIKE ?', [`${P}%`]);
  await banco.encerrar();
});

test('web1-01: grupo incluído pela tela de Grupos continua na conta reaberta e salva só com o nome', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const nome = 'Bia Revisao Grupo (e2e)';
  const id = await criarConta(`${P}grupo`, nome);
  const [g] = (await banco.pool.query('INSERT INTO user_groups (name) VALUES (?)', [GRUPO])) as unknown as [
    { insertId: number },
  ];
  await entrar(page, 'admin');
  await page.goto('/app/admin/usuarios');
  await abrirContaPelaLista(page, nome);
  await expect(page.getByLabel(GRUPO)).not.toBeChecked();

  // Inclui a pessoa no grupo pela tela de Grupos, sem recarregar o app.
  await lateral(page).getByRole('link', { name: 'Grupos de permissões' }).click();
  await page.getByRole('link', { name: `Editar o grupo ${GRUPO}` }).click();
  await page.locator(`#grupo-membro-${id}`).check();
  await page.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect
    .poll(() => valor<number>('SELECT COUNT(*) AS n FROM user_group_members WHERE user_id = ?', [id]))
    .toBe(1);

  // Volta à conta (reaberta): o grupo aparece marcado; salva só o nome.
  await abrirContaPelaLista(page, nome);
  await expect(page.getByLabel(GRUPO)).toBeChecked();
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel(GRUPO)).toBeChecked();
  await page.locator('#usuario-nome').fill(`${nome} 2`);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.usuarioSalvo)).toBeVisible();
  expect(await valor<number>('SELECT COUNT(*) AS n FROM user_group_members WHERE user_id = ?', [id])).toBe(1);
  const detalhes = await valor<string>(
    "SELECT details FROM audit_log WHERE action = 'user.update' AND entity_id = ? ORDER BY id DESC LIMIT 1",
    [String(id)],
  );
  // só o nome mudou: nenhum grupo entrou nem saiu (antes: "saiu": [<grupo>])
  expect(JSON.parse(detalhes ?? '{}')).toEqual({ campos: ['name'] });
  expect(g.insertId).toBeGreaterThan(0);
  vigia.conferir();
});

test('web1-02: a conta desativada noutra aba aparece desativada ao ser reaberta', async ({
  page,
  context,
}) => {
  const nome = 'Caio Revisao Abas (e2e)';
  const id = await criarConta(`${P}abas`, nome);
  await entrar(page, 'admin');
  await page.goto('/app/admin/usuarios');
  await abrirContaPelaLista(page, nome);
  await expect(page.getByLabel('Ativo')).toBeChecked();
  await page.getByRole('link', { name: 'Cancelar' }).click();

  const outra = await context.newPage();
  await outra.goto(`/app/admin/usuarios/${id}`);
  outra.once('dialog', (d) => void d.accept());
  await outra.getByRole('button', { name: 'Desativar usuário' }).click();
  await expect.poll(() => valor<number>('SELECT active FROM users WHERE id = ?', [id])).toBe(0);
  await outra.close();

  await page.bringToFront();
  await abrirContaPelaLista(page, nome);
  await expect(page.getByLabel('Ativo')).not.toBeChecked();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('E-mail').fill(`${P.replace(/_/g, '.')}abas.novo@example.com`);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.usuarioSalvo)).toBeVisible();
  expect(await valor<number>('SELECT active FROM users WHERE id = ?', [id])).toBe(0);
});

test('web1-03: voltar à aba não apaga o telefone digitado quando o perfil mudou noutra aba', async ({
  page,
  context,
}) => {
  await criarConta(`${P}perfil`, 'Duda Revisao Perfil (e2e)');
  await entrarCom(page, `${P}perfil`);
  await page.goto('/app/perfil');
  const telefone = page.getByLabel('Telefone');
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Duda Revisao Perfil (e2e)');
  await telefone.fill('(00) 0000-0001');

  const outra = await context.newPage();
  await outra.goto('/app/perfil');
  await outra.getByLabel('Nome', { exact: true }).fill('Duda Revisao Corrigida (e2e)');
  await outra.getByRole('button', { name: 'Salvar' }).click();
  await expect(outra.getByText(M.perfilAtualizado)).toBeVisible();
  await outra.close();

  await page.bringToFront();
  // a volta à aba recarrega o perfil (refetchOnWindowFocus): espera a resposta
  // chegar e a tela ser refeita antes de conferir os campos
  const recarga = page.waitForResponse(
    (r) => r.url().endsWith('/app/api/conta/perfil') && r.request().method() === 'GET',
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await recarga;
  await page.waitForTimeout(500);
  await expect(telefone).toHaveValue('(00) 0000-0001');
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Duda Revisao Perfil (e2e)');
});

test('web1-04: no celular, a lista junta os módulos numa linha de selos', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'admin');
  await page.goto('/app/admin/usuarios');
  const linhas = page.locator('[data-teste="lista-usuarios"] tbody tr');
  await expect(linhas.first()).toBeVisible();
  const medida = await page.evaluate(() => {
    const trs = [...document.querySelectorAll<HTMLTableRowElement>('[data-teste="lista-usuarios"] tbody tr')];
    const alturas = trs.map((tr) => tr.getBoundingClientRect().height);
    const visiveis = trs[0]
      ? [...trs[0].querySelectorAll('td')].filter((td) => getComputedStyle(td).display !== 'none').length
      : 0;
    return { media: alturas.reduce((a, b) => a + b, 0) / Math.max(1, alturas.length), visiveis };
  });
  // antes: uma linha "MÓDULO / valor" por módulo (~560 px por conta, 8 módulos)
  expect(medida.media).toBeLessThan(260);
  expect(medida.visiveis).toBeLessThanOrEqual(5);
  await expect(page.locator('[data-teste="acessos-celular"]').first()).toBeVisible();
});

test(
  'web1-05: Enter em "Próxima" até a última página mantém o foco; a troca é anunciada; página além do total cai na última',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    for (let i = 0; i < 55; i++) {
      await criarConta(
        `${P}pag${String(i).padStart(2, '0')}`,
        `Zz Revisao Pagina ${String(i).padStart(2, '0')} (e2e)`,
      );
    }
    await entrar(page, 'admin');
    await page.goto(`/app/admin/usuarios?busca=${P}pag`);
    await expect(page.locator('[data-teste="total-usuarios"]')).toHaveText('55 usuário(s)');
    const proxima = page.getByRole('button', { name: 'Próxima' });
    await proxima.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Página 2 de 2', { exact: true }).last()).toBeVisible();
    await expect(proxima).toBeFocused();
    await expect(proxima).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('[data-teste="anuncio-pagina"]')).toHaveText('Página 2 de 2');
    // Enter de novo no botão da última página: nada muda, o foco fica
    await page.keyboard.press('Enter');
    await expect(proxima).toBeFocused();
    await expect(page).toHaveURL(/pagina=2/);

    await page.goto(`/app/admin/usuarios?busca=${P}pag&pagina=99`);
    await expect(page).toHaveURL(/pagina=2$/);
    await expect(page.getByText('Nenhum usuário encontrado.')).toHaveCount(0);
    await expect(page.locator('[data-teste="lista-usuarios"] tbody tr')).toHaveCount(5);
  },
);

test('web1-06: "Configurar 2FA" leva o foco ao passo 1', async ({ page }) => {
  await criarConta(`${P}dois`, 'Edu Revisao 2FA (e2e)');
  await entrarCom(page, `${P}dois`);
  await page.goto('/app/perfil/seguranca');
  const configurar = page.getByRole('button', { name: 'Configurar 2FA' });
  await configurar.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-teste="chave-2fa"]')).toBeVisible();
  await expect(page.locator('[data-teste="passo1-2fa"]')).toBeFocused();
});
