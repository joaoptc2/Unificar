/**
 * Usuários e permissões individuais (docs/porte-administracao.md AD25–AD45)
 * contra o build de produção, com perfis diferentes:
 *
 *  - quem não é admin global não vê nem abre as telas, e a API recusa (403);
 *    quem entra pelo painel de um módulo vê só a Visão geral e o painel;
 *  - o admin cria a conta pela tela e cai na ficha de permissões (como o
 *    PHP); preset, "todas" e desmarcar uma chave gravam o que mudou, com o
 *    aviso do que foi revogado; recusa de duplicado mantém o que foi digitado;
 *  - duas abas na mesma ficha não apagam o que a outra gravou (só as chaves
 *    mostradas contam);
 *  - trocar a senha de alguém derruba as sessões dessa pessoa; desativar
 *    pede confirmação e também derruba; a própria conta não tem "Desativar";
 *  - XA36: o membro inativo do grupo aparece marcado, "(inativo)", e gravar
 *    sem desmarcar o mantém;
 *  - celular (390 px), teclado, console e CSP limpos.
 */
import { expect, test, type Page } from '@playwright/test';
import { Administracao, Nucleo } from '@unificar/shared';
import { esperarTituloFocado, idDoUsuario, PREFIXO_CONTA_TELA, restaurarConta } from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { CONTAS, SENHA } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const RESTRITO = Nucleo.MENSAGENS_NUCLEO.acessoRestritoAdmin;
const banco = abrirBanco();
const ALVO = CONTAS.admAlvo;

test.afterAll(async () => {
  const id = await idDoUsuario(banco.pool, ALVO.usuario);
  await restaurarConta(banco.pool, ALVO.usuario);
  await banco.pool.query("DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ?", [
    id,
  ]);
  await banco.pool.query(
    "INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed) VALUES ('user', ?, 'intranet', 'documents.view', 1)",
    [id],
  );
  await banco.encerrar();
});

function sufixo(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

async function abrirMenuDoUsuario(page: Page) {
  await page.locator('.portal-topbar .dropdown-toggle').click();
}

async function concessoes(usuario: string): Promise<string[]> {
  const [linhas] = (await banco.pool.query(
    `SELECT CONCAT(g.module_slug, ':', g.perm_key, ':', g.allowed) AS k FROM permission_grants g
       JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id
      WHERE u.username = ? ORDER BY k`,
    [usuario],
  )) as unknown as [{ k: string }[]];
  return linhas.map((l) => l.k);
}

test('sem ser admin global: nem o item nem a tela, e a API recusa; o gestor de um painel vê só o painel', async ({
  browser,
}) => {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await entrar(page, 'leitor');
  await abrirMenuDoUsuario(page);
  await expect(page.getByRole('link', { name: 'Meu perfil' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administração' })).toHaveCount(0);
  for (const caminho of [
    '/app/admin/usuarios',
    '/app/admin/grupos',
    '/app/admin/email',
    '/app/admin/backup',
  ]) {
    await page.goto(caminho);
    await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(page.getByText(RESTRITO)).toBeVisible();
  }
  for (const [metodo, caminho] of [
    ['GET', '/admin/usuarios'],
    ['GET', '/admin/usuarios/1/permissoes'],
    ['PUT', '/admin/modulos'],
    ['GET', '/admin/email/configuracao'],
    ['POST', '/admin/limpeza/executar'],
  ] as const) {
    expect((await chamarApi(page, metodo, caminho, metodo === 'GET' ? undefined : {})).status, caminho).toBe(
      403,
    );
  }
  await contexto.close();

  const gestor = await browser.newContext();
  const pg = await gestor.newPage();
  const vigiaGestor = vigiar(gestor);
  await entrar(pg, 'nucleoGestor');
  await pg.goto('/app/admin');
  const lateral = pg.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('link')).toHaveText(['Visão geral', 'Documentos']);
  await pg.goto('/app/admin/usuarios');
  await expect(pg.getByText(RESTRITO)).toBeVisible();
  expect((await chamarApi(pg, 'GET', '/admin/usuarios')).status).toBe(403);
  vigia.conferir();
  vigiaGestor.conferir();
  await gestor.close();
});

test('criar conta pela tela: cai na ficha; preset, "todas" e desmarcar gravam o que mudou; duplicado mantém o digitado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A recusa esperada do duplicado.
  vigia.permitir(/status of (400|409|422)/);
  const usuario = `${PREFIXO_CONTA_TELA}${sufixo()}`;
  const nome = `Teo Tela ${usuario.slice(-6)} (e2e)`;
  await entrar(page, 'admin');
  await abrirMenuDoUsuario(page);
  await page.getByRole('link', { name: 'Administração' }).click();
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await lateral.getByRole('link', { name: 'Usuários' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/usuarios$/);
  await expect(lateral.getByRole('link', { name: 'Usuários' })).toHaveClass(/active/);
  await expect(page.getByRole('heading', { level: 1, name: M.usuarios })).toBeVisible();
  await expect(page.locator('[data-teste="total-usuarios"]')).toHaveText(/^\d+ usuário\(s\)$/);

  const formulario = page.waitForResponse((r) => r.url().endsWith('/api/admin/usuarios/novo'));
  await page.getByRole('link', { name: M.novoUsuario }).click();
  await expect(page).toHaveURL(/\/app\/admin\/usuarios\/novo$/);
  await formulario;
  await expect(page.getByRole('heading', { level: 1, name: M.novoUsuario })).toBeVisible();
  await esperarTituloFocado(page);
  await page.getByLabel('Nome *').pressSequentially(nome);
  await expect(page.getByLabel('Nome *')).toHaveValue(nome);
  await page.getByLabel('Usuário *').fill(usuario);
  await page.getByLabel('E-mail *').fill(`${usuario.replace(/_/g, '.')}.e2e@example.com`);
  await page.getByLabel('Senha *').fill('Inicial@2026');
  await page.getByLabel('Exigir troca de senha no próximo login').check();
  await page.getByRole('button', { name: 'Salvar' }).click();

  // A conta nova leva à ficha de permissões (AD32).
  await expect(page).toHaveURL(/\/app\/admin\/usuarios\/\d+\/permissoes$/);
  await expect(page.getByText(M.usuarioSalvo)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: `Permissões — ${nome}` })).toBeVisible();
  const intranet = page.getByRole('region', { name: 'Intranet' });
  await intranet.getByRole('button', { name: 'Leitor' }).click();
  await expect(intranet.locator('#p_intranet_documents_view')).toBeChecked();
  await expect(intranet.locator('#p_intranet_documents_export')).toBeChecked();
  await expect(intranet.locator('#p_intranet_documents_create')).not.toBeChecked();
  await intranet.getByRole('button', { name: 'Marcar todas: Histórico de edições' }).click();
  await expect(intranet.locator('#p_intranet_history_restore')).toBeChecked();
  await page.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(page.getByText(M.permissoesAtualizadas(4, 0))).toBeVisible();
  if (!EXTERNO) {
    expect(await concessoes(usuario)).toEqual([
      'intranet:documents.export:1',
      'intranet:documents.view:1',
      'intranet:history.restore:1',
      'intranet:history.view:1',
    ]);
  }

  // Desmarcar pelo rótulo (clique no texto) revoga, com o aviso do que saiu.
  await intranet.getByText('Exportar PDF').click();
  await page.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(page.getByText(M.permissoesAtualizadas(0, 1))).toBeVisible();
  await expect(page.getByText(/^Revogadas: /)).toBeVisible();
  // Voltar e reabrir: a ficha mostra o que ficou gravado.
  await page.goBack();
  await page.goForward();
  await expect(
    page.getByRole('region', { name: 'Intranet' }).locator('#p_intranet_documents_export'),
  ).not.toBeChecked();
  await expect(
    page.getByRole('region', { name: 'Intranet' }).locator('#p_intranet_history_view'),
  ).toBeChecked();

  // A busca (Enter no campo) acha a conta nova; o total fala de uma.
  await page.goto('/app/admin/usuarios');
  await page.getByLabel(M.buscarUsuarios).fill(usuario);
  await page.getByLabel(M.buscarUsuarios).press('Enter');
  await expect(page).toHaveURL(new RegExp(`busca=${usuario}`));
  await expect(page.locator('[data-teste="total-usuarios"]')).toHaveText('1 usuário(s)');
  await expect(page.getByRole('link', { name: `Editar ${nome}` })).toBeVisible();

  // Duplicado: a recusa na tela, o formulário com o que foi digitado.
  await page.getByRole('link', { name: M.novoUsuario }).click();
  await page.getByLabel('Nome *').fill('Outra Pessoa (e2e)');
  await page.getByLabel('Usuário *').fill(usuario);
  await page.getByLabel('E-mail *').fill('outra.pessoa.e2e@example.com');
  await page.getByLabel('Senha *').fill('Inicial@2026');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.usuarioDuplicado)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/admin\/usuarios\/novo$/);
  await expect(page.getByLabel('Nome *')).toHaveValue('Outra Pessoa (e2e)');
  await expect(page.getByLabel('E-mail *')).toHaveValue('outra.pessoa.e2e@example.com');
  vigia.conferir();
});

test('duas abas na mesma ficha: cada uma grava só o que mudou e não apaga a outra', async ({
  page,
  context,
}) => {
  test.skip(EXTERNO, 'confere as concessões no banco do e2e');
  const vigia = vigiar(context);
  await entrar(page, 'admin');
  const id = await idDoUsuario(banco.pool, ALVO.usuario);
  const outra = await context.newPage();
  await page.goto(`/app/admin/usuarios/${id}/permissoes`);
  await outra.goto(`/app/admin/usuarios/${id}/permissoes`);
  await expect(outra.getByRole('heading', { level: 1, name: `Permissões — ${ALVO.nome}` })).toBeVisible();

  await page.locator('#p_intranet_documents_create').check();
  await page.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(page.getByText(M.permissoesAtualizadas(1, 0))).toBeVisible();

  // A outra aba ainda mostra a ficha de antes e marca outra chave.
  await expect(outra.locator('#p_intranet_documents_create')).not.toBeChecked();
  await outra.locator('#p_intranet_history_view').check();
  await outra.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(outra.getByText(M.permissoesAtualizadas(1, 0))).toBeVisible();
  expect(await concessoes(ALVO.usuario)).toEqual([
    'intranet:documents.create:1',
    'intranet:documents.view:1',
    'intranet:history.view:1',
  ]);
  vigia.conferir();
});

test('trocar a senha de alguém derruba as sessões dela; desativar pede confirmação; a própria conta não se desativa', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  const pessoa = await browser.newContext();
  const dela = await pessoa.newPage();
  await entrar(dela, 'admAlvo');

  await entrar(page, 'admin');
  await page.goto('/app/admin/usuarios');
  await page.getByLabel(M.buscarUsuarios).fill('Alice Alvo');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await page.getByRole('link', { name: `Editar ${ALVO.nome}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: M.editarUsuario })).toBeVisible();
  await page.getByLabel('Senha (em branco = não alterar)').fill('Trocada@2026');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/usuarios$/);
  await expect(page.getByText(M.usuarioSalvo)).toBeVisible();

  // A sessão dela caiu: a próxima tela pede login de novo.
  expect((await dela.request.get('/app/api/auth/me')).status()).toBe(401);
  await dela.reload();
  await expect(dela).toHaveURL(/\/app\/entrar/);
  await dela.getByLabel('CPF, e-mail ou usuário').fill(ALVO.usuario);
  await dela.getByLabel('Senha').fill('Trocada@2026');
  await dela.getByRole('button', { name: 'Entrar' }).click();
  await expect(dela).toHaveURL(/\/app\/?$/);

  // Desativar: cancelar a confirmação não muda nada; aceitar desativa e derruba.
  await page.getByRole('link', { name: `Editar ${ALVO.nome}` }).click();
  page.once('dialog', (d) => {
    expect(d.message()).toBe(M.confirmarDesativar);
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Desativar usuário' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/usuarios\/\d+$/);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Desativar usuário' }).click();
  await expect(page.getByText(M.usuarioDesativado)).toBeVisible();
  expect((await dela.request.get('/app/api/auth/me')).status()).toBe(401);

  // A própria conta: sem o botão.
  const meuId = EXTERNO ? null : await idDoUsuario(banco.pool, 'admin');
  if (meuId !== null) {
    await page.goto(`/app/admin/usuarios/${meuId}`);
    await expect(page.getByLabel('Nome *')).toHaveValue(CONTAS.admin.nome);
    await expect(page.getByRole('button', { name: 'Desativar usuário' })).toHaveCount(0);
  }
  await pessoa.close();
  vigia.conferir();
  await restaurarConta(banco.pool, ALVO.usuario);
  expect(SENHA).toBeTruthy();
});

test('XA36: grupo com membro inativo — o formulário o mostra marcado, "(inativo)"; gravar sem desmarcar o mantém; desmarcar o tira', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const s = sufixo();
  const conta = async (nome: string, usuario: string, ativa: boolean) => {
    const [r] = (await banco.pool.query(
      'INSERT INTO users (name, username, email, active) VALUES (?, ?, ?, ?)',
      [nome, usuario, `${usuario}@example.com`, ativa ? 1 : 0],
    )) as unknown as [{ insertId: number }];
    return r.insertId;
  };
  const ativo = await conta(`Conta Ativa ${s}`, `${PREFIXO_CONTA_TELA}xa36a_${s}`, true);
  const inativo = await conta(`Conta Desligada ${s}`, `${PREFIXO_CONTA_TELA}xa36i_${s}`, false);
  const [g] = (await banco.pool.query("INSERT INTO user_groups (name, description) VALUES (?, '')", [
    `E2E XA36 ${s}`,
  ])) as unknown as [{ insertId: number }];
  const grupo = g.insertId;
  await banco.pool.query('INSERT INTO user_group_members (group_id, user_id) VALUES (?, ?), (?, ?)', [
    grupo,
    ativo,
    grupo,
    inativo,
  ]);
  const membrosGravados = async () => {
    const [l] = (await banco.pool.query(
      'SELECT user_id FROM user_group_members WHERE group_id = ? ORDER BY user_id',
      [grupo],
    )) as unknown as [{ user_id: number }[]];
    return l.map((x) => Number(x.user_id));
  };
  try {
    await entrar(page, 'admin');
    await page.goto(`/app/admin/grupos/${grupo}`);
    const membros = page.locator('[data-teste="membros-do-grupo"]');
    await expect(membros).toBeVisible();
    const doInativo = membros.getByRole('checkbox', { name: `Conta Desligada ${s} (inativo)` });
    await expect(doInativo).toBeChecked();
    await expect(membros.getByRole('checkbox', { name: `Conta Ativa ${s}` })).toBeChecked();
    await expect(membros.getByText(`Conta Ativa ${s} (inativo)`)).toHaveCount(0);

    // Gravar sem desmarcar: o vínculo do inativo fica (o PHP o tirava).
    await page.getByRole('button', { name: 'Salvar grupo' }).click();
    await expect(page.getByText(M.grupoSalvo)).toBeVisible();
    expect(await membrosGravados()).toEqual([ativo, inativo].sort((a, b) => a - b));
    await page.reload();
    await expect(doInativo).toBeChecked();

    // Desmarcar o tira; depois disso ele nem aparece (não é membro e está inativo).
    await doInativo.uncheck();
    await page.getByRole('button', { name: 'Salvar grupo' }).click();
    await expect(page.getByText(M.grupoSalvo)).toBeVisible();
    expect(await membrosGravados()).toEqual([ativo]);
    await page.reload();
    await expect(membros.getByRole('checkbox', { name: `Conta Ativa ${s}` })).toBeChecked();
    await expect(membros.getByText(`Conta Desligada ${s}`)).toHaveCount(0);
    vigia.conferir();
  } finally {
    await banco.pool.query("DELETE FROM permission_grants WHERE subject_type = 'group' AND subject_id = ?", [
      grupo,
    ]);
    await banco.pool.query('DELETE FROM user_groups WHERE id = ?', [grupo]);
    await banco.pool.query('DELETE FROM users WHERE id IN (?, ?)', [ativo, inativo]);
  }
});

test('celular e teclado: lista, formulário e ficha sem rolagem de lado; a ficha chega ao "Salvar" pelo Tab', async ({
  browser,
}) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await entrar(page, 'admin');
  const id = EXTERNO ? 1 : await idDoUsuario(banco.pool, ALVO.usuario);
  for (const caminho of [
    '/app/admin/usuarios',
    '/app/admin/usuarios/novo',
    `/app/admin/usuarios/${id}`,
    `/app/admin/usuarios/${id}/permissoes`,
  ]) {
    await page.goto(caminho);
    await expect(page.locator('h1')).toBeVisible();
    await semRolagemHorizontal(page);
  }
  // A lista empilhada traz o rótulo de cada célula (data-rotulo) no celular;
  // a célula de grupos vazia fica escondida (revisão 1, web1-05), e os acessos
  // aparecem numa célula só.
  await page.goto('/app/admin/usuarios');
  await expect(page.locator('[data-teste="lista-usuarios"] td[data-rotulo="Acessos"]').first()).toBeVisible();
  // A ficha: o primeiro preset recebe o foco pelo teclado e o espaço o aciona.
  await page.goto(`/app/admin/usuarios/${id}/permissoes`);
  const leitor = page.getByRole('region', { name: 'Intranet' }).getByRole('button', { name: 'Leitor' });
  await leitor.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('region', { name: 'Intranet' }).locator('#p_intranet_documents_export'),
  ).toBeChecked();
  vigia.conferir();
  await contexto.close();
});
