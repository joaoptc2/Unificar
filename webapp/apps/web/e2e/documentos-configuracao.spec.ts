/**
 * Documentos (parte 1) — Configurações do módulo (roteiro DOC-28 e DOC-29;
 * docs/porte-documentos.md, D102–D116): setores com as contagens, a janela
 * de novo/editar setor (erros dentro dela, Esc fecha e devolve o foco),
 * inativar e remover; categorias oferecidas no formulário; usuários do
 * setor com o contador e o efeito no que a pessoa enxerga.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { SEMEADOS, TRAVA_SETOR_ENFERMAGEM } from './apoio/documentos';
import { entrar, unico, vigiar } from './apoio/telas';
import { aviso, titulosDaLista } from './apoio/telasDocumentos';

function linhaDe(page: Page, nome: string) {
  return page.locator('table.tabela-empilhada tbody tr').filter({
    has: page.locator('td', { hasText: new RegExp(`^${nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }),
  });
}

test('DOC-28: setores — contagens, novo (erro na janela, Esc), inativar e remover', async ({ page }) => {
  test.setTimeout(120_000);
  await comTrava(TRAVA_SETOR_ENFERMAGEM, async () => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 422/);
    const nome = unico('Setor');
    await entrar(page, 'docQualidade');
    await page.goto('/app/documentos/controlados');
    await page
      .getByRole('complementary', { name: 'Menu: Documentos' })
      .getByRole('link', { name: 'Configurações do módulo' })
      .click();
    await expect(page).toHaveURL(/\/app\/admin\/documentos\/setores$/);
    await expect(page).toHaveTitle(/^Administração — Setores — /);
    await expect(page.getByRole('heading', { level: 2, name: 'Setores da unidade' })).toBeVisible();
    const cabecalho = page.locator('table.tabela-empilhada thead th');
    await expect(cabecalho).toContainText([
      'Setor',
      'Sigla',
      'Descrição',
      'Documentos',
      'Indicadores',
      'Usuários',
      'Status',
    ]);
    const setores = await page
      .locator('table.tabela-empilhada tbody td[data-rotulo="Setor"]')
      .allInnerTexts();
    for (const s of ['CCIH', 'Enfermagem', 'Geral', 'Manutenção', 'Qualidade']) expect(setores).toContain(s);
    // As contagens de cada linha (a correção do id sem tabela na subconsulta).
    const enfermagem = linhaDe(page, 'Enfermagem');
    await expect(enfermagem.locator('td[data-rotulo="Documentos"]')).toHaveText('2');
    await expect(enfermagem.getByRole('link', { name: '2 usuário(s) do setor Enfermagem' })).toBeVisible();
    await expect(linhaDe(page, 'Qualidade').locator('td[data-rotulo="Documentos"]')).toHaveText('1');
    await expect(linhaDe(page, 'Manutenção').locator('td[data-rotulo="Documentos"]')).toHaveText('1');

    // Novo setor: Esc fecha a janela e o foco volta ao botão.
    const novo = page.getByRole('button', { name: 'Novo setor' });
    await novo.click();
    const janela = page.getByRole('dialog', { name: 'Novo Setor' });
    await expect(janela).toBeVisible();
    await expect(janela.getByLabel('Nome')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(janela).toBeHidden();
    await expect(novo).toBeFocused();
    // Nome só com espaços: a recusa do servidor aparece dentro da janela, que continua aberta.
    await novo.click();
    await janela.getByLabel('Nome').fill('   ');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(janela.getByRole('alert')).toHaveText('Nome do setor é obrigatório.');
    await janela.getByLabel('Nome').fill(nome);
    // Digitando letra a letra, o foco fica no campo (a janela não o devolve ao primeiro).
    await janela.getByLabel('Sigla').click();
    await page.keyboard.type('E2X');
    await expect(janela.getByLabel('Sigla')).toBeFocused();
    await expect(janela.getByLabel('Sigla')).toHaveValue('E2X');
    await janela.getByLabel('Descrição').fill('Setor fictício criado pelo e2e');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(aviso(page, 'Setor criado com sucesso!')).toBeVisible();
    await expect(janela).toBeHidden();
    const linha = linhaDe(page, nome);
    await expect(linha.locator('td[data-rotulo="Sigla"]')).toHaveText('E2X');
    await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Ativo');
    await expect(linha.getByRole('link', { name: `0 usuário(s) do setor ${nome}` })).toHaveAttribute(
      'title',
      'Nenhum usuário enxerga este setor',
    );
    // Oferecido no formulário de documento e no setor em foco.
    await page.goto('/app/documentos/novo');
    await expect(page.getByLabel('Setor', { exact: true }).locator('option', { hasText: nome })).toHaveCount(
      1,
    );

    // Inativar: sai do formulário.
    await page.goto('/app/admin/documentos/setores');
    await linhaDe(page, nome)
      .getByRole('button', { name: `Editar o setor ${nome}` })
      .click();
    const edicao = page.getByRole('dialog', { name: 'Editar Setor' });
    await expect(edicao.getByLabel('Nome')).toHaveValue(nome);
    await edicao.getByLabel('Status').selectOption('Inativo');
    await edicao.getByRole('button', { name: 'Salvar' }).click();
    await expect(aviso(page, 'Setor atualizado.')).toBeVisible();
    await expect(linhaDe(page, nome).locator('td[data-rotulo="Status"]')).toHaveText('Inativo');
    await page.goto('/app/documentos/novo');
    await expect(page.getByLabel('Setor', { exact: true }).locator('option', { hasText: nome })).toHaveCount(
      0,
    );

    // Remover, com a confirmação do PHP.
    await page.goto('/app/admin/documentos/setores');
    page.once('dialog', (d) => {
      expect(d.message()).toBe(
        'Remover este setor? Documentos e indicadores vinculados ficam sem setor (institucionais, visíveis a todos) e os usuários perdem o vínculo.',
      );
      void d.accept();
    });
    await linhaDe(page, nome)
      .getByRole('button', { name: `Remover o setor ${nome}` })
      .click();
    await expect(aviso(page, 'Setor removido.')).toBeVisible();
    await expect(linhaDe(page, nome)).toHaveCount(0);
    vigia.conferir();
  });
});

test('DOC-28: categorias — nova (oferecida no formulário), duplicada recusada, inativar e remover', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 500/);
  const nome = unico('Categoria de teste');
  await entrar(page, 'docQualidade');
  await page.goto('/app/admin/documentos/setores');
  await page
    .getByRole('navigation', { name: 'Abas da configuração' })
    .getByRole('link', { name: 'Categorias' })
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/documentos\/categorias$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Categorias de documentos' })).toBeVisible();
  const nova = page.getByRole('button', { name: 'Nova categoria' });
  await nova.click();
  const janela = page.getByRole('dialog', { name: 'Nova Categoria' });
  // Nome repetido: "nome duplicado?" dentro da janela.
  await janela.getByLabel('Nome').fill('POPs');
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(janela.getByRole('alert')).toHaveText('Erro ao criar categoria (nome duplicado?).');
  await janela.getByLabel('Nome').fill(nome);
  await janela.getByLabel('Ícone (Bootstrap Icons)').fill('bi-list-check');
  await janela.getByLabel('Ordem').fill('50');
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Categoria criada com sucesso!')).toBeVisible();
  const linha = linhaDe(page, nome);
  await expect(linha.locator('td[data-rotulo="Ordem"]')).toHaveText('50');
  await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Ativa');
  await expect(linha.locator('td[data-rotulo="Ícone"] i')).toHaveClass(/bi-list-check/);

  await page.goto('/app/documentos/novo');
  await expect(page.getByLabel('Categoria').locator('option', { hasText: nome })).toHaveCount(1);
  await page.goto('/app/documentos/novo?tipo=nao-controlado');
  await expect(page.getByLabel('Categoria').locator('option', { hasText: nome })).toHaveCount(1);

  await page.goto('/app/admin/documentos/categorias');
  await linhaDe(page, nome)
    .getByRole('button', { name: `Editar a categoria ${nome}` })
    .click();
  const edicao = page.getByRole('dialog', { name: 'Editar Categoria' });
  await edicao.getByLabel('Status').selectOption('Inativa');
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Categoria atualizada.')).toBeVisible();
  await expect(linhaDe(page, nome).locator('td[data-rotulo="Status"]')).toHaveText('Inativa');
  await page.goto('/app/documentos/novo');
  await expect(page.getByLabel('Categoria').locator('option', { hasText: nome })).toHaveCount(0);

  await page.goto('/app/admin/documentos/categorias');
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Remover esta categoria? Documentos existentes mantêm o nome da categoria.');
    void d.accept();
  });
  await linhaDe(page, nome)
    .getByRole('button', { name: `Remover a categoria ${nome}` })
    .click();
  await expect(aviso(page, 'Categoria removida.')).toBeVisible();
  await expect(linhaDe(page, nome)).toHaveCount(0);
  vigia.conferir();
});

// Exclusivo: inclui e tira a Rita dos usuários da Enfermagem, o que muda o
// contador que o web-04 (documentos-correcoes) e o DOC-28 leem ao mesmo tempo;
// segura também a trava TRAVA_SETOR_ENFERMAGEM (apoio/documentos.ts).
test(
  'DOC-29: usuários do setor — contador, filtro, incluir o RH na Enfermagem e ele passa a ver o POP',
  { tag: EXCLUSIVO_TAG },
  async ({ page, browser }) => {
    test.setTimeout(120_000);
    await comTrava(TRAVA_SETOR_ENFERMAGEM, async () => {
      const vigia = vigiar(page);
      await entrar(page, 'docQualidade');
      try {
        await page.goto('/app/admin/documentos/setores');
        await linhaDe(page, 'Enfermagem')
          .getByRole('link', { name: '2 usuário(s) do setor Enfermagem' })
          .click();
        await expect(page).toHaveURL(/\/app\/admin\/documentos\/setores\/\d+\/usuarios$/);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('Usuários do setor Enfermagem');
        await expect(
          page
            .getByRole('navigation', { name: 'Abas da configuração' })
            .getByRole('link', { name: 'Usuários do setor' }),
        ).toHaveAttribute('aria-current', 'page');
        const contador = page.locator('[data-teste="contador-usuarios"]');
        await expect(contador).toHaveText('2');
        await expect(page.getByLabel('Enzo Enfermagem (e2e)', { exact: true })).toBeChecked();
        await expect(page.getByLabel('Ana Primeiro Acesso (e2e)', { exact: true })).toBeChecked();
        const rita = page.getByLabel('Rita RH (e2e)', { exact: true });
        await expect(rita).not.toBeChecked();

        // Filtro: "Desmarcar visíveis" só mexe nas linhas que aparecem.
        await page.getByLabel('Filtrar usuários').fill('Enzo');
        await expect(page.getByLabel('Ana Primeiro Acesso (e2e)', { exact: true })).toBeHidden();
        await page.getByRole('button', { name: 'Desmarcar visíveis', exact: true }).click();
        await expect(contador).toHaveText('1');
        await page.getByRole('button', { name: 'Marcar visíveis', exact: true }).click();
        await expect(contador).toHaveText('2');
        await page.getByLabel('Filtrar usuários').fill('');

        // Pelo teclado: a caixa da Rita e o salvar.
        await rita.focus();
        await page.keyboard.press('Space');
        await expect(rita).toBeChecked();
        await expect(contador).toHaveText('3');
        await page.getByRole('button', { name: 'Salvar usuários do setor' }).click();
        await expect(
          aviso(page, 'Usuários do setor atualizados (1 incluído(s), 0 removido(s)).'),
        ).toBeVisible();

        // O RH passa a ver o POP da Enfermagem.
        const rh = await browser.newContext();
        const pagRh = await rh.newPage();
        const vigiaRh = vigiar(pagRh);
        await entrar(pagRh, 'docRh');
        await pagRh.goto('/app/documentos/controlados?busca=exemplo');
        expect(await titulosDaLista(pagRh)).toEqual([SEMEADOS.pop, SEMEADOS.protocolo]);
        await expect(pagRh.getByText('2 setor(es) atribuído(s) a você')).toBeVisible();
        vigiaRh.conferir();
        await rh.close();

        // Desfazer pela tela.
        await page.reload();
        await page.getByLabel('Rita RH (e2e)', { exact: true }).uncheck();
        await page.getByRole('button', { name: 'Salvar usuários do setor' }).click();
        await expect(
          aviso(page, 'Usuários do setor atualizados (0 incluído(s), 1 removido(s)).'),
        ).toBeVisible();
        await page.getByRole('link', { name: 'Voltar aos setores' }).click();
        await expect(
          linhaDe(page, 'Enfermagem').getByRole('link', { name: '2 usuário(s) do setor Enfermagem' }),
        ).toBeVisible();
      } finally {
        // Garante o estado do preparo para os outros testes, mesmo se algo acima falhar.
        const banco = abrirBanco();
        try {
          await banco.pool.query(
            `DELETE dus FROM doc_user_sectors dus
             JOIN users u ON u.id = dus.user_id
             JOIN doc_sectors s ON s.id = dus.sector_id
            WHERE u.username = 'e2e_doc_rh' AND s.name = 'Enfermagem'`,
          );
        } finally {
          await banco.encerrar();
        }
      }
      vigia.conferir();
    });
  },
);

test('setor inexistente nos usuários do setor: volta aos setores com "Setor não encontrado."', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 404/);
  await entrar(page, 'docQualidade');
  await page.goto('/app/admin/documentos/setores/999999/usuarios');
  await expect(page).toHaveURL(/\/app\/admin\/documentos\/setores$/);
  await expect(aviso(page, 'Setor não encontrado.')).toBeVisible();
  await page.goto('/app/admin/documentos/inventada');
  await expect(page.getByText('Aba de configuração desconhecida.')).toBeVisible();
  vigia.conferir();
});
