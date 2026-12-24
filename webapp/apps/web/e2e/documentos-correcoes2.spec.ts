/**
 * Documentos (parte 1) — correções da 2ª verificação (docs/porte-documentos.md,
 * §18), com o gesto da pessoa na tela:
 *  - fid-07: trocar o "Setor em foco" com o formulário novo aberto leva o
 *    campo Setor junto (enquanto a pessoa não escolheu um setor ela mesma);
 *  - fid-08: editar documento do editor sem layout de página ativo dá a
 *    mensagem do PHP ("Envie o arquivo do documento.");
 *  - fid-09: validade com dia zero aparece como o format_date do PHP;
 *  - carga2-01: a visualização mostra as versões mais recentes e o total;
 *  - web-07: janela de Setor/Categoria mexida não passa para outra pessoa;
 *  - web-08: a capa editada conta como "algo por salvar";
 *  - web-09: as caixas dos usuários do setor sobrevivem ao Salvar sem sessão;
 *  - web-10: o selo de usuários do setor com contraste de leitura;
 *  - web-11: arquivo movido depois de escolhido: a causa certa;
 *  - web-12: progresso do envio, anunciado, e o foco fora do <body>;
 *  - web-13: o aviso da impressão pelo menu cita o botão que existe.
 * Dados fictícios; os documentos e setores levam o prefixo "E2E".
 */
import { renameSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { hojeSP, idDoSetor, pdfDeTeste, somarDias, TRAVA_SETOR_ENFERMAGEM } from './apoio/documentos';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento, focarSetor } from './apoio/telasDocumentos';

const VALIDADE = somarDias(hojeSP(), 400);

async function consultar<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, args)) as unknown as [T[]];
    return linhas;
  } finally {
    await banco.encerrar();
  }
}

async function setor(nome: string): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoSetor(banco.pool, nome);
  } finally {
    await banco.encerrar();
  }
}

async function ultimaAuditoria(): Promise<number> {
  const [l] = await consultar<{ id: number | null }>('SELECT MAX(id) AS id FROM audit_log');
  return Number(l?.id ?? 0);
}

/** Na outra aba (o mesmo cookie): quem está sai e o admin entra. */
async function outraPessoaEntra(page: Page): Promise<Page> {
  const outra = await page.context().newPage();
  await outra.goto('/app/');
  expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
  await entrar(outra, 'admin');
  return outra;
}

// ---------------------------------------------------------------------------
// fid-07
// ---------------------------------------------------------------------------

test('fid-07: trocar o setor em foco com o formulário novo aberto leva o campo Setor junto; a escolha da pessoa fica', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const enf = await setor('Enfermagem');
  try {
    await page.goto('/app/documentos/novo');
    const campo = page.locator('#doc-setor');
    await expect(campo).toHaveValue('');
    await focarSetor(page, 'Enfermagem (ENF)');
    await expect(campo).toHaveValue(String(enf));
    // Cadastrar grava no setor do foco, como o PHP (que desenha a página de novo).
    const titulo = unico('Foco no novo');
    await page.getByLabel('Título').fill(titulo);
    await page.locator('#doc-categoria').selectOption({ index: 1 });
    await page.getByLabel('Validade').fill(VALIDADE);
    await page.getByLabel('Arquivo', { exact: true }).setInputFiles(pdfDeTeste('foco'));
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
    const [d] = await consultar<{ s: number | null }>(
      'SELECT sector_id AS s FROM doc_documents WHERE title = ?',
      [titulo],
    );
    expect(d!.s).toBe(enf);

    // O inverso: com o foco na Enfermagem, "Todos os setores" volta o campo para "— Sem setor —".
    await page.goto('/app/documentos/novo');
    await expect(campo).toHaveValue(String(enf));
    await focarSetor(page, 'Todos os setores');
    await expect(campo).toHaveValue('');
    // Escolhido pela pessoa, o campo não segue mais o foco.
    const qualidade = await setor('Qualidade');
    await campo.selectOption(String(qualidade));
    await focarSetor(page, 'Enfermagem (ENF)');
    await expect(campo).toHaveValue(String(qualidade));
  } finally {
    await focarSetor(page, 'Todos os setores');
  }
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// fid-08
// ---------------------------------------------------------------------------

// Exclusivo: desliga todos os layouts, e o "Escrever no sistema" de quem
// estiver no formulário ao lado fica desabilitado (operador de
// documentos-permissoes).
test(
  'fid-08: editar documento do editor sem layout ativo — "Envie o arquivo do documento.", como o PHP, e nada gravado',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    test.skip(EXTERNO, 'desliga os layouts do banco do e2e');
    const vigia = vigiar(page);
    vigia.permitir(/status of 422/);
    await entrar(page, 'docQualidade');
    const titulo = unico('Editor sem layout');
    const id = await criarDocumento(page, { titulo, validade: VALIDADE, setorId: '' });
    const ativos = await consultar<{ id: number }>('SELECT id FROM intra_layouts WHERE active = 1');
    try {
      await consultar('UPDATE intra_layouts SET active = 0');
      await page.goto(`/app/documentos/${id}/editar`);
      await expect(page.locator('#doc-origem-editor')).toBeDisabled();
      const envio = page.waitForRequest(
        (r) => r.url().endsWith(`/documentos/documentos/${id}`) && r.method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Atualizar' }).click();
      const corpo = (await envio).postDataBuffer()?.toString('latin1') ?? '';
      // O rádio desabilitado não vai no envio (o navegador não manda campo desabilitado).
      expect(corpo).not.toContain('name="origem"');
      await expect(aviso(page, 'Envie o arquivo do documento.')).toBeVisible();
    } finally {
      if (ativos.length)
        await consultar('UPDATE intra_layouts SET active = 1 WHERE id IN (?)', [ativos.map((a) => a.id)]);
    }
    const [d] = await consultar<{ v: number; s: string }>(
      'SELECT current_version AS v, source AS s FROM doc_documents WHERE id = ?',
      [id],
    );
    expect(d).toEqual({ v: 1, s: 'editor' });
    vigia.conferir();
  },
);

// ---------------------------------------------------------------------------
// fid-09 e carga2-01
// ---------------------------------------------------------------------------

test('fid-09 e carga2-01: validade com dia zero como o PHP; a visualização com as versões mais recentes e o total', async ({
  page,
}) => {
  test.skip(EXTERNO, 'grava direto no banco do e2e');
  await entrar(page, 'docQualidade');
  const titulo = unico('Dia zero');
  const id = await criarDocumento(page, { titulo, validade: VALIDADE, setorId: '' }, pdfDeTeste('zero'));
  await consultar(
    "UPDATE doc_documents SET expiration_date = '2027-08-00', current_version = 206 WHERE id = ?",
    [id],
  );
  await consultar(
    "INSERT INTO doc_document_versions (document_id, version, notes) SELECT ?, seq, CONCAT('Nota ', seq) FROM seq_1_to_205",
    [id],
  );
  await page.goto(`/app/documentos/controlados?busca=${encodeURIComponent(titulo)}`);
  await expect(page.locator('table.tabela-empilhada tbody tr').first()).toContainText('31/07/2027');
  await page.goto(`/app/documentos/${id}`);
  await expect(page.getByText('205 versões anteriores')).toBeVisible();
  await expect(page.locator('[data-testid="versoes-cortadas"]')).toHaveText(
    'Mostrando as 200 versões mais recentes de 205.',
  );
});

// ---------------------------------------------------------------------------
// web-07
// ---------------------------------------------------------------------------

test.describe('sessão: outra pessoa entra no mesmo navegador (web-07, web-08)', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(EXTERNO, 'muda contas e sessões do banco do e2e');

  for (const aba of ['setores', 'categorias'] as const) {
    test(
      `web-07 (${aba}): a janela mexida não passa para a outra pessoa — nada gravado nem auditado em nome dela`,
      { tag: EXCLUSIVO_TAG },
      async ({ page }) => {
        const vigia = vigiar(page.context());
        vigia.permitir(/status of 401|status of 403/);
        await entrar(page, 'docQualidade');
        await page.goto(`/app/admin/documentos/${aba}`);
        const nome = unico(aba === 'setores' ? 'Setor digitado' : 'Categoria digitada');
        await page.getByRole('button', { name: aba === 'setores' ? 'Novo setor' : 'Nova categoria' }).click();
        await page.locator(aba === 'setores' ? '#sec-nome' : '#cat-nome').fill(nome);
        if (aba === 'setores') await page.locator('#sec-sigla').fill('SDG');
        const marco = await ultimaAuditoria();
        const outra = await outraPessoaEntra(page);
        const janela = page.getByRole('dialog');
        await janela.getByRole('button', { name: 'Salvar' }).click();
        await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
        await expect(page.locator('[data-teste="outra-pessoa"]')).toContainText(CONTAS.admin.nome);
        // A janela continua com o que foi digitado; o segundo Salvar também não grava.
        await expect(janela.locator(aba === 'setores' ? '#sec-nome' : '#cat-nome')).toHaveValue(nome);
        await janela.getByRole('button', { name: 'Salvar' }).click();
        await page.waitForTimeout(500);
        const tabela = aba === 'setores' ? 'doc_sectors' : 'doc_document_categories';
        expect(await consultar(`SELECT id FROM ${tabela} WHERE name = ?`, [nome])).toEqual([]);
        expect(
          await consultar(
            "SELECT id FROM audit_log WHERE id > ? AND action IN ('sector_created', 'category_created')",
            [marco],
          ),
        ).toEqual([]);
        await outra.close();
        vigia.conferir();
      },
    );
  }

  test('web-08: só a capa editada também segura a tela para quem a abriu (faixa "Outra pessoa entrou"), e a capa fica', async ({
    page,
  }) => {
    const vigia = vigiar(page.context());
    vigia.permitir(/status of 401|status of 403/);
    await entrar(page, 'docQualidade');
    // Um modelo de capa só deste teste (o preparo apaga os layouts "E2E ...").
    const banco = abrirBanco();
    const [r] = (await banco.pool
      .query(
        "INSERT INTO intra_layouts (name, kind, cover_html, active) VALUES (?, 'cover', '<h1>{{titulo}}</h1>', 1)",
        [unico('capa web-08')],
      )
      .finally(() => banco.encerrar())) as unknown as [{ insertId: number }];
    const capa = { id: Number(r.insertId) };
    const titulo = unico('Capa editada');
    const id = await criarDocumento(page, {
      titulo,
      validade: VALIDADE,
      setorId: '',
      capaLayoutId: String(capa.id),
      capaHtml: '<p>Capa original</p>',
    });
    await page.goto(`/app/documentos/${id}/editar`);
    const editorCapa = page.getByRole('textbox', { name: 'Conteúdo da capa' });
    await editorCapa.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' MARCA-DA-CAPA');
    const outra = await outraPessoaEntra(page);
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
    await expect(editorCapa).toContainText('MARCA-DA-CAPA');
    const [d] = await consultar<{ c: string }>('SELECT cover_html AS c FROM doc_documents WHERE id = ?', [
      id,
    ]);
    expect(d!.c).toBe('<p>Capa original</p>');
    await outra.close();
    vigia.conferir();
  });
});

// ---------------------------------------------------------------------------
// web-09
// ---------------------------------------------------------------------------

// Exclusivo: grava a Rita nos usuários da Enfermagem (e tira no fim), o que
// muda o contador que o web-04 (documentos-correcoes) e o DOC-28 leem; segura
// também a trava TRAVA_SETOR_ENFERMAGEM (apoio/documentos.ts), a mesma do
// web-04 e do DOC-29.
test(
  'web-09: Salvar os usuários do setor sem sessão — as caixas ficam; entrar de novo, Continuar e o Salvar grava',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    test.skip(EXTERNO, 'muda sessões e vínculos do banco do e2e');
    const vigia = vigiar(page.context());
    vigia.permitir(/status of 401|status of 403/);
    await entrar(page, 'docQualidade');
    const enfermagem = await setor('Enfermagem');
    const vinculoDaRita = () =>
      consultar(
        `SELECT 1 FROM doc_user_sectors dus JOIN users u ON u.id = dus.user_id
        WHERE u.username = ? AND dus.sector_id = ?`,
        [CONTAS.docRh.usuario, enfermagem],
      );
    test.setTimeout(120_000);
    await comTrava(TRAVA_SETOR_ENFERMAGEM, async () => {
      try {
        await page.goto(`/app/admin/documentos/setores/${enfermagem}/usuarios`);
        const rita = page.getByLabel('Rita RH (e2e)', { exact: true });
        await rita.check();
        await page.getByLabel('Filtrar usuários').fill('Rita');
        // A sessão acaba em outra aba.
        const outra = await page.context().newPage();
        await outra.goto('/app/');
        expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
        await page.getByRole('button', { name: 'Salvar usuários do setor' }).click();
        await expect(page.locator('[data-teste="sessao-encerrada"]')).toBeVisible();
        // As caixas, o filtro e o contador ficam (antes, a lista virava "Sessão encerrada").
        await expect(rita).toBeChecked();
        await expect(page.getByLabel('Filtrar usuários')).toHaveValue('Rita');
        expect(await vinculoDaRita()).toEqual([]);
        // A própria pessoa entra de novo e continua daqui.
        await entrar(outra, 'docQualidade');
        await page.getByRole('button', { name: 'Continuar' }).click();
        await expect(page.locator('[data-teste="sessao-encerrada"]')).toHaveCount(0);
        await expect(rita).toBeChecked();
        await page.getByRole('button', { name: 'Salvar usuários do setor' }).click();
        await expect(aviso(page, /Usuários do setor atualizados \(1 incluído/)).toBeVisible();
        expect(await vinculoDaRita()).toHaveLength(1);
        await outra.close();
      } finally {
        await consultar(
          'DELETE dus FROM doc_user_sectors dus JOIN users u ON u.id = dus.user_id WHERE u.username = ? AND dus.sector_id = ?',
          [CONTAS.docRh.usuario, enfermagem],
        );
      }
    });
    vigia.conferir();
  },
);

// ---------------------------------------------------------------------------
// web-10
// ---------------------------------------------------------------------------

test('web-10: o selo com o número de usuários do setor tem contraste de leitura (>= 4,5:1), como no PHP', async ({
  page,
}) => {
  await entrar(page, 'docQualidade');
  await page.goto('/app/admin/documentos/setores');
  const selo = page.locator('a.badge.bg-info').first();
  await expect(selo).toBeVisible();
  const contraste = await selo.evaluate((el) => {
    const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const est = getComputedStyle(el);
    const [a, b] = [lum(rgb(est.color)), lum(rgb(est.backgroundColor))].sort((x, y) => y - x);
    return (a! + 0.05) / (b! + 0.05);
  });
  expect(contraste).toBeGreaterThanOrEqual(4.5);
});

// ---------------------------------------------------------------------------
// web-11 e web-12
// ---------------------------------------------------------------------------

test('web-11: arquivo movido depois de escolhido — a causa certa, o campo limpo e nada gravado', async ({
  page,
}) => {
  await entrar(page, 'docQualidade');
  const pasta = mkdtempSync(join(tmpdir(), 'e2e-movido-'));
  try {
    const caminho = join(pasta, 'arquivo-ficticio.txt');
    writeFileSync(caminho, 'Texto fictício do e2e.\n');
    const titulo = unico('Arquivo movido');
    await page.goto('/app/documentos/novo?tipo=nao-controlado');
    await page.getByLabel('Título').fill(titulo);
    await page.locator('#doc-categoria').selectOption({ index: 1 });
    await page.getByLabel('Arquivo', { exact: true }).setInputFiles(caminho);
    renameSync(caminho, join(pasta, 'movido.txt'));
    const envios: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/documentos/documentos') && r.method() === 'POST') envios.push(r.url());
    });
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(
      aviso(
        page,
        'Não foi possível ler o arquivo escolhido (ele pode ter sido movido ou apagado). Escolha o arquivo de novo.',
      ),
    ).toBeVisible();
    await expect(aviso(page, 'Sem conexão com o servidor')).toHaveCount(0);
    await expect(page.getByLabel('Arquivo', { exact: true })).toHaveValue('');
    expect(envios).toEqual([]);
    expect(await consultar('SELECT id FROM doc_documents WHERE title = ?', [titulo])).toEqual([]);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('web-12: envio do arquivo com progresso anunciado (role=status) e o foco no estado do envio', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const titulo = unico('Envio com progresso');
  await page.goto('/app/documentos/novo?tipo=nao-controlado');
  await page.getByLabel('Título').fill(titulo);
  await page.locator('#doc-categoria').selectOption({ index: 1 });
  const grande = pdfDeTeste('progresso');
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles({
    ...grande,
    // ~1,5 MB a 100 KB/s: o estado do envio fica na tela uns 15 s, com folga
    // para as conferências abaixo mesmo com a máquina carregada (com 500 KB,
    // o envio às vezes acabava antes de o foco ser olhado, e a tela já tinha
    // ido para o documento).
    buffer: Buffer.concat([grande.buffer, Buffer.alloc(1536 * 1024, 0x20)]),
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: 100 * 1024,
  });
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  const estado = page.locator('[data-testid="progresso-do-envio"]');
  await expect(estado).toBeVisible();
  // O foco vai para o estado do envio logo depois do clique (com a máquina
  // carregada, um instante depois): olhado primeiro, enquanto o envio anda.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid')))
    .toBe('progresso-do-envio');
  await expect(estado).toHaveAttribute('role', 'status');
  await expect(estado).toContainText(/Enviando o arquivo… \d+% — não feche esta tela/);
  // A porcentagem anda.
  await expect
    .poll(() => page.locator('#doc-progresso-envio').evaluate((e) => (e as HTMLProgressElement).value), {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/app\/documentos\/\d+$/, { timeout: 30_000 });
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  vigia.conferir();
});

test('web-12: o foco vai ao estado do envio mesmo quando o quadro do navegador chega antes de o React desenhar', async ({
  page,
}) => {
  // Com a máquina carregada, o requestAnimationFrame que pedia o foco às vezes
  // rodava antes de o React pôr o estado do envio na tela (o arquivo é lido
  // antes, fora do evento do envio): o foco ficava no <body> e o web-12 caía.
  // Aqui o próximo quadro roda na hora, de propósito.
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/novo?tipo=nao-controlado');
  await page.getByLabel('Título').fill(unico('Envio com foco'));
  await page.locator('#doc-categoria').selectOption({ index: 1 });
  const grande = pdfDeTeste('foco');
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles({
    ...grande,
    buffer: Buffer.concat([grande.buffer, Buffer.alloc(500 * 1024, 0x20)]),
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: 100 * 1024,
  });
  await page.evaluate(() => {
    const original = window.requestAnimationFrame.bind(window);
    let armado = true;
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      if (!armado) return original(cb);
      armado = false;
      cb(performance.now());
      return 0;
    };
  });
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.locator('[data-testid="progresso-do-envio"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null), {
      timeout: 3_000,
    })
    .toBe('progresso-do-envio');
  await expect(page).toHaveURL(/\/app\/documentos\/\d+$/, { timeout: 30_000 });
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web-13
// ---------------------------------------------------------------------------

test('web-13: o aviso da impressão pelo menu cita o botão da barra; sem o botão (sem exportar), só o Ctrl+P', async ({
  page,
}) => {
  await entrar(page, 'docQualidade');
  const id = await criarDocumento(page, {
    titulo: unico('Aviso da impressão'),
    validade: VALIDADE,
    setorId: '',
  });
  await page.goto(`/app/documentos/${id}/papel`);
  await expect(page.getByRole('button', { name: 'Imprimir / Salvar em PDF' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  const avisoDaImpressao = page.locator('[data-teste="aviso-impressao"]');
  await expect(avisoDaImpressao).toBeVisible();
  await expect(avisoDaImpressao).toContainText(
    'use o botão “Imprimir / Salvar em PDF” da barra do documento',
  );

  // Quem não tem documents.export não tem o botão: o aviso cita só o Ctrl+P.
  await page.emulateMedia({ media: 'screen' });
  expect((await chamarApi(page, 'POST', '/auth/logout')).status).toBe(200);
  await entrar(page, 'docEnfermagem');
  await page.goto(`/app/documentos/${id}/papel`);
  await expect(page.getByRole('link', { name: 'Voltar' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Imprimir/ })).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(avisoDaImpressao).toContainText('use Ctrl+P na tela do documento');
  await expect(avisoDaImpressao).not.toContainText('use o botão');
});
