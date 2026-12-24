/**
 * Administração do sistema (docs/porte-administracao.md AD46–AD65 e
 * AD93–AD107) contra o build de produção, pelo admin global:
 *
 *  - Grupos: criar com filtro de membros e "Marcar tudo" num módulo; o membro
 *    vê a permissão herdada na ficha dele; editar, voltar e reabrir; excluir
 *    com confirmação;
 *  - Módulos: nome no sistema e "Ativo" gravados (o /me passa a listar o
 *    módulo como desativado) e devolvidos;
 *  - Configurações: a unidade padrão gravada e devolvida; "Simular" conta;
 *    "Limpar agora" sem o backup do dia é recusado e só simula (XA16);
 *  - Visão geral com os números; Atualizações de banco com o aviso do topo
 *    quando falta uma migração (o "Ver atualizações" leva à tela com o comando;
 *    nada de "Aplicar agora", que o app não faz — web2-02);
 *    Checkup; Backup com o status lido do estado.json e sem backup (DA1);
 *  - celular (390 px), console e CSP limpos.
 */
import { expect, test } from '@playwright/test';
import { Administracao } from '@unificar/shared';
import {
  esperarTituloFocado,
  esquecerAvisoDeMigracoes,
  gravarEstadoDoBackup,
  idDoUsuario,
} from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const banco = abrirBanco();

test.afterAll(async () => {
  await banco.pool.query("DELETE FROM user_groups WHERE name LIKE 'E2E %'");
  if (!EXTERNO) gravarEstadoDoBackup(null);
  await banco.encerrar();
});

/** "AAAA-MM-DD hh:mm:ss" no fuso de São Paulo (o formato do estado.json). */
function agoraSaoPaulo(): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

test('grupos: criar com membro filtrado e módulo marcado; herdada na ficha do membro; reabrir; excluir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const nome = unico('Grupo');
  // Uma conta só deste teste: o grupo dá permissões a ela enquanto outros
  // arquivos rodam ao lado (a semAcesso é a "sem acesso" deles).
  const membro = CONTAS.admGrupo;
  await entrar(page, 'admin');
  await page.goto('/app/admin');
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await lateral.getByRole('link', { name: 'Grupos de permissões' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos$/);
  await expect(page.getByRole('heading', { level: 1, name: M.grupos })).toBeVisible();
  await page.getByRole('link', { name: 'Novo grupo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos\/novo$/);
  await esperarTituloFocado(page);

  await page.getByLabel('Nome *').pressSequentially(nome);
  await page.getByLabel('Descrição').fill('Grupo criado pelo e2e');
  // O filtro esconde quem não casa; a pessoa marca o membro achado.
  await page.getByLabel('Filtrar membros').pressSequentially('Gil Grupo');
  const membros = page.locator('[data-teste="membros-do-grupo"]');
  await expect(membros.getByRole('checkbox', { name: membro.nome })).toBeVisible();
  await expect(membros.getByRole('checkbox', { name: /Administrador/ })).toBeHidden();
  await membros.getByRole('checkbox', { name: membro.nome }).check();
  const planejamento = page.getByRole('region', { name: 'Planejamento' });
  await planejamento.getByRole('button', { name: M.marcarTudo }).click();
  await page.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos\/\d+$/);
  await expect(page.getByText(M.grupoSalvo)).toBeVisible();

  // A ficha do membro mostra a permissão herdada do grupo.
  if (!EXTERNO) {
    const id = await idDoUsuario(banco.pool, membro.usuario);
    await page.goto(`/app/admin/usuarios/${id}/permissoes`);
    await expect(page.getByText(nome)).toBeVisible();
    const herdada = page.getByRole('region', { name: 'Planejamento' }).locator('input[data-inherited="1"]');
    expect(await herdada.count()).toBeGreaterThan(0);
    await expect(herdada.first()).toBeChecked();
    await page.goBack();
  }

  // Lista → editar: voltar e reabrir mostra o que ficou gravado.
  await page.goto('/app/admin/grupos');
  const lista = page.locator('[data-teste="lista-grupos"]');
  await expect(lista.getByRole('row').filter({ hasText: nome })).toContainText('1');
  await lista.getByRole('link', { name: `Editar o grupo ${nome}` }).click();
  await expect(page.getByLabel('Descrição')).toHaveValue('Grupo criado pelo e2e');
  await page.getByLabel('Descrição').fill('Descrição trocada');
  await page.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect(page.getByText(M.grupoSalvo)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Descrição')).toHaveValue('Descrição trocada');
  await expect(
    page.locator('[data-teste="membros-do-grupo"]').getByRole('checkbox', { name: membro.nome }),
  ).toBeChecked();

  // Excluir: cancelar mantém; confirmar exclui e volta à lista.
  page.once('dialog', (d) => {
    expect(d.message()).toBe(M.confirmarExcluirGrupo);
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Excluir grupo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos\/\d+$/);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Excluir grupo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos$/);
  await expect(page.getByText(M.grupoExcluido)).toBeVisible();
  await expect(page.locator('[data-teste="lista-grupos"]').getByText(nome)).toHaveCount(0);
  vigia.conferir();
});

test(
  'módulos: nome e "Ativo" gravados (o /me lista o módulo desativado) e devolvidos',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    await page.goto('/app/admin/modulos');
    await expect(page.getByRole('heading', { level: 1, name: 'Módulos' })).toBeVisible();
    const nome = page.getByLabel('Nome no sistema: Planejamento');
    const ativo = page.getByLabel('Ativo: Planejamento');
    const original = await nome.inputValue();
    await nome.fill('Planejamento E2E');
    await ativo.uncheck();
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(M.modulosAtualizados)).toBeVisible();
    const me = (await chamarApi(page, 'GET', '/auth/me')).json as { modulosDesativados: string[] };
    expect(me.modulosDesativados).toContain('planejamento');
    await page.reload();
    await expect(nome).toHaveValue('Planejamento E2E');
    await expect(ativo).not.toBeChecked();

    await nome.fill(original);
    await ativo.check();
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(M.modulosAtualizados)).toBeVisible();
    const depois = (await chamarApi(page, 'GET', '/auth/me')).json as { modulosDesativados: string[] };
    expect(depois.modulosDesativados).not.toContain('planejamento');
    vigia.conferir();
  },
);

test(
  'configurações: unidade padrão gravada e devolvida; simular conta; "Limpar agora" sem backup só simula',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 409/);
    await entrar(page, 'admin');
    await page.goto('/app/admin/configuracoes');
    await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
    const unidade = page.getByLabel('ID da unidade padrão (módulos multi-unidade legados)');
    const original = await unidade.inputValue();
    await unidade.fill('7');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByText(M.configuracoesSalvas)).toBeVisible();
    await page.reload();
    await expect(unidade).toHaveValue('7');
    await unidade.fill(original);
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByText(M.configuracoesSalvas)).toBeVisible();

    await page.getByRole('button', { name: 'Simular (só contar)' }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: /simula|prazo/i })
        .first(),
    ).toBeVisible();
    page.once('dialog', (d) => {
      expect(d.message()).toBe(M.confirmarLimpar);
      void d.accept();
    });
    await page.getByRole('button', { name: 'Limpar agora' }).click();
    await expect(page.getByText(M.limpezaSemBackup)).toBeVisible();
    vigia.conferir();
  },
);

test(
  'visão geral com os números; aviso de migração pendente leva às Atualizações; checkup',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    test.skip(EXTERNO, 'mexe em schema_migrations e no Redis do e2e');
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    await page.goto('/app/admin');
    await expect(page.locator('[data-teste="numeros-da-plataforma"]')).toBeVisible();
    await expect(page.locator('[data-teste="atividade-recente"]')).toBeVisible();

    const [linhas] = (await banco.pool.query(
      'SELECT filename, applied_at, notes FROM schema_migrations ORDER BY filename DESC LIMIT 1',
    )) as unknown as [{ filename: string; applied_at: Date; notes: string | null }[]];
    const ultima = linhas[0]!;
    await banco.pool.query('DELETE FROM schema_migrations WHERE filename = ?', [ultima.filename]);
    esquecerAvisoDeMigracoes();
    try {
      await page.goto('/app/');
      const aviso = page.locator('.alert-warning').filter({ hasText: M.pendentesNoTopo });
      await expect(aviso).toBeVisible();
      // web2-02: o rótulo não promete o que o app não faz; a faixa já diz o comando.
      await expect(aviso.getByText('Aplicar agora')).toHaveCount(0);
      await expect(aviso).toContainText(Administracao.COMANDO_APLICAR);
      await aviso.getByRole('link', { name: M.verAtualizacoes }).click();
      await expect(page).toHaveURL(/\/app\/admin\/atualizacoes$/);
      await expect(page.getByRole('heading', { level: 1, name: M.atualizacoesTitulo })).toBeVisible();
      await expect(page.locator('[data-teste="migracoes-pendentes"]')).toContainText(
        Administracao.COMANDO_APLICAR,
      );
      await expect(
        page.locator('[data-teste="tabela-migracoes"]').getByRole('row').filter({ hasText: ultima.filename }),
      ).toContainText(/pendente/i);
    } finally {
      await banco.pool.query('INSERT INTO schema_migrations (filename, applied_at, notes) VALUES (?, ?, ?)', [
        ultima.filename,
        ultima.applied_at,
        ultima.notes,
      ]);
      esquecerAvisoDeMigracoes();
    }
    await page.goto('/app/admin/atualizacoes');
    await expect(page.locator('[data-teste="migracoes-pendentes"]')).toHaveCount(0);
    await expect(page.locator('.alert-warning').filter({ hasText: M.pendentesNoTopo })).toHaveCount(0);

    await page.getByRole('link', { name: 'Checkup do sistema' }).click();
    await expect(page.getByRole('heading', { level: 1, name: M.checkupTitulo })).toBeVisible();
    await expect(page.locator('[data-teste="resumo-checkup"]')).toBeVisible();
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect(page.locator('[data-teste="resumo-checkup"]')).toBeVisible();
    vigia.conferir();
  },
);

test('backup: o status do estado.json (DA1) e, sem ele, "nenhum backup registrado"', async ({ page }) => {
  test.skip(EXTERNO, 'grava o estado.json lido pela API do e2e');
  const vigia = vigiar(page);
  const fim = agoraSaoPaulo();
  gravarEstadoDoBackup({
    backup: {
      fim,
      snapshot: '0a1b2c3d4e5f6a7b',
      bytesBanco: 1_048_576,
      arquivos: 12,
      bytesAdicionados: 2048,
    },
    conferencia: { fim, ok: true },
  });
  await entrar(page, 'admin');
  await page.goto('/app/admin');
  await page
    .getByRole('complementary', { name: 'Menu: Administração' })
    .getByRole('link', { name: 'Backup' })
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/backup$/);
  const status = page.locator('[data-teste="status-backup"]');
  await expect(status).toContainText('0a1b2c3d');
  await expect(page.getByText('unificar-restaurar', { exact: false }).first()).toBeVisible();

  gravarEstadoDoBackup(null);
  await page.reload();
  await expect(page.locator('[data-teste="sem-backup"]')).toContainText(M.semBackupRegistrado);
  vigia.conferir();
});

test('celular: as telas do sistema sem rolagem de lado; nada de /api no cache do service worker', async ({
  browser,
}) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await entrar(page, 'admin');
  for (const caminho of [
    '/app/admin',
    '/app/admin/grupos',
    '/app/admin/grupos/novo',
    '/app/admin/modulos',
    '/app/admin/configuracoes',
    '/app/admin/atualizacoes',
    '/app/admin/checkup',
    '/app/admin/backup',
  ]) {
    await page.goto(caminho);
    await expect(page.locator('h1').first()).toBeVisible();
    await semRolagemHorizontal(page);
  }
  // O service worker guarda o shell, nunca uma resposta de /api (as telas da
  // Administração leem dados de conta, e-mail e sistema).
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.length).toBeGreaterThan(0);
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);
  vigia.conferir();
  await contexto.close();
});
