/**
 * Documentos (parte 1) — correções da 1ª verificação (docs/porte-documentos.md,
 * §17), com o gesto da pessoa na tela:
 *  - seg-01: abrir (ou editar) um documento com <img> para rotas que auditam
 *    não faz o navegador pedir nada nem gravar auditoria em nome de quem abre;
 *  - fid-02/web-06: documento de setor inativo — o campo mostra o setor que
 *    a gravação mantém, e "— Sem setor —" passa a ser um gesto de verdade;
 *  - fid-03: a ordem da categoria digitada "05" grava 0, como o PHP;
 *  - fid-05: a página "Acesso negado" do módulo sem o seletor do setor;
 *  - web-01: Cancelar durante o envio cancela o envio;
 *  - web-02: "Baixar" sem sessão leva à entrada, não ao JSON do erro;
 *  - web-03: o setor em foco trocado em outra aba chega ao seletor do topo;
 *  - web-04: as caixas marcadas dos usuários do setor sobrevivem à rede cair e voltar;
 *  - web-05: a lista mostra que está atualizando enquanto a busca nova não chega.
 * Dados fictícios; os documentos levam o prefixo "E2E" (apagados no preparo).
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { hojeSP, idDoSetor, pdfDeTeste, somarDias, TRAVA_SETOR_ENFERMAGEM } from './apoio/documentos';
import { entrar, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento, filtrar, focarSetor, titulosDaLista } from './apoio/telasDocumentos';
import { UPLOADS_E2E } from './apoio/uploads';

const VALIDADE = somarDias(hojeSP(), 400);

async function idDoUsuario(usuario: string): Promise<number> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query('SELECT id FROM users WHERE username = ?', [
      usuario,
    ])) as unknown as [{ id: number }[]];
    return Number(linhas[0]!.id);
  } finally {
    await banco.encerrar();
  }
}

async function consultar<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, args)) as unknown as [T[]];
    return linhas;
  } finally {
    await banco.encerrar();
  }
}

async function inserir(sql: string, args: unknown[]): Promise<number> {
  const banco = abrirBanco();
  try {
    const [r] = (await banco.pool.query(sql, args)) as unknown as [{ insertId: number }];
    return Number(r.insertId);
  } finally {
    await banco.encerrar();
  }
}

async function ultimaAuditoria(): Promise<number> {
  const [l] = await consultar<{ id: number | null }>('SELECT MAX(id) AS id FROM audit_log');
  return Number(l?.id ?? 0);
}

test('seg-01: abrir e editar o documento-isca não pede as rotas que auditam nem grava auditoria', async ({
  page,
}) => {
  await entrar(page, 'docQualidade');
  const alvo = await criarDocumento(
    page,
    { titulo: unico('Alvo da isca'), validade: VALIDADE, setorId: '' },
    pdfDeTeste('alvo'),
  );
  const iscas = [
    `/app/api/documentos/documentos/${alvo}/arquivo`,
    '/app/api/documentos/controlados/csv?busca=exemplo',
    `/app/api/documentos/documentos/${alvo}/papel/pagina?imprimir=1`,
    `/app/api/documentos/documentos/${alvo}/pdf`,
  ];
  const isca = await criarDocumento(page, {
    titulo: unico('Isca'),
    controlado: '0',
    conteudoHtml: `<p>Texto da isca.</p>${iscas.map((u) => `<img src="${u}">`).join('')}`,
  });
  // As <img> continuam no HTML gravado (o sanitizador aceita caminho relativo, como o do PHP).
  const [gravado] = await consultar<{ c: string }>(
    'SELECT content_html AS c FROM doc_documents WHERE id = ?',
    [isca],
  );
  expect(gravado!.c).toContain(`/app/api/documentos/documentos/${alvo}/arquivo`);

  const imagensDaApi: string[] = [];
  page.on('response', (r) => {
    if (r.request().resourceType() === 'image' && r.url().includes('/app/api/')) imagensDaApi.push(r.url());
  });
  // A recusa da CSP chega como evento "securitypolicyviolation" no documento (o console do
  // navegador não passa pelo Playwright); guardado em cada página/quadro carregado.
  await page.addInitScript(() => {
    const w = window as unknown as { __recusas: string[] };
    w.__recusas = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      w.__recusas.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
  const quem = await idDoUsuario(CONTAS.docQualidade.usuario);
  const marco = await ultimaAuditoria();

  // A visualização (o papel no iframe carrega sozinho) e o formulário de edição (o Quill na própria tela).
  await page.goto(`/app/documentos/${isca}`);
  await page.locator('iframe.doc-preview-frame').scrollIntoViewIfNeeded();
  await expect(page.frameLocator('iframe.doc-preview-frame').locator('body')).toContainText('Texto da isca.');
  await page.goto(`/app/documentos/${isca}/editar`);
  await expect(page.locator('.ql-editor').getByText('Texto da isca.')).toBeVisible();
  await page.waitForTimeout(1_000);
  const recusasDeImagem = await page.evaluate(() => (window as unknown as { __recusas: string[] }).__recusas);

  expect(imagensDaApi, 'nenhuma imagem da API chegou a ser pedida').toEqual([]);
  // A CSP recusou as <img> do Quill antes de o navegador pedir (as do papel, a CSP do papel).
  expect(recusasDeImagem.some((r) => r.startsWith('img-src') && r.includes('/app/api/documentos/'))).toBe(
    true,
  );
  // Só as linhas que as iscas gravariam (download, impressão e PDF do alvo ou
  // da isca; a exportação CSV): com --workers=2 outro arquivo de teste usa a
  // mesma conta ao mesmo tempo (categorias, setores, outros documentos).
  const auditadas = await consultar<{ action: string }>(
    `SELECT action FROM audit_log WHERE id > ? AND user_id = ? AND module = 'documentos'
       AND (action = 'documents_exported' OR details REGEXP ?)`,
    [marco, quem, `^(id|doc)=(${alvo}|${isca})(,|$)`],
  );
  expect(auditadas.map((a) => a.action)).toEqual([]);
});

test('fid-02/web-06: setor inativo — o campo mostra o setor mantido; "— Sem setor —" tira o setor', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const nomeSetor = unico('Setor inativo');
  const setor = await inserir(
    "INSERT INTO doc_sectors (hospital_id, name, code, description, is_active) VALUES (1, ?, 'INA', '', 1)",
    [nomeSetor],
  );
  try {
    await entrar(page, 'docQualidade');
    const id = await criarDocumento(
      page,
      { titulo: unico('Documento do setor inativo'), validade: VALIDADE, setorId: String(setor) },
      pdfDeTeste('inativo'),
    );
    await consultar('UPDATE doc_sectors SET is_active = 0 WHERE id = ?', [setor]);
    const setorDoDoc = async () =>
      (
        await consultar<{ s: number | null }>('SELECT sector_id AS s FROM doc_documents WHERE id = ?', [id])
      )[0]!.s;

    await page.goto(`/app/documentos/${id}/editar`);
    const campo = page.getByLabel('Setor', { exact: true });
    await expect(campo.locator('option:checked')).toHaveText(`${nomeSetor} (INA) (inativo)`);
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(aviso(page, 'Documento atualizado com sucesso!')).toBeVisible();
    expect(await setorDoDoc()).toBe(setor);

    // Agora "— Sem setor —" é uma escolha de verdade (o change acontece) e o setor sai.
    await page.goto(`/app/documentos/${id}/editar`);
    await page.getByLabel('Setor', { exact: true }).selectOption({ label: '— Sem setor —' });
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(aviso(page, 'Documento atualizado com sucesso!')).toBeVisible();
    expect(await setorDoDoc()).toBeNull();
    await page.goto(`/app/documentos/${id}/editar`);
    await expect(
      page.getByLabel('Setor', { exact: true }).locator('option', { hasText: '(inativo)' }),
    ).toHaveCount(0);
  } finally {
    await consultar('UPDATE doc_documents SET sector_id = NULL WHERE sector_id = ?', [setor]);
    await consultar('DELETE FROM doc_sectors WHERE id = ?', [setor]);
  }
  vigia.conferir();
});

test('fid-03: a ordem da categoria digitada "05" grava 0, como o sanitize_int do PHP', async ({ page }) => {
  const vigia = vigiar(page);
  const nome = unico('Categoria ordem');
  try {
    await entrar(page, 'docQualidade');
    await page.goto('/app/admin/documentos/categorias');
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const janela = page.getByRole('dialog', { name: 'Nova Categoria' });
    await janela.getByLabel('Nome').fill(nome);
    await janela.getByLabel('Ordem').pressSequentially('05');
    await janela.getByRole('button', { name: 'Salvar' }).click();
    await expect(aviso(page, 'Categoria criada com sucesso!')).toBeVisible();
    const [c] = await consultar<{ o: number }>(
      'SELECT sort_order AS o FROM doc_document_categories WHERE name = ?',
      [nome],
    );
    expect(c!.o).toBe(0);
  } finally {
    await consultar('DELETE FROM doc_document_categories WHERE name = ?', [nome]);
  }
  vigia.conferir();
});

test('fid-05: "Acesso negado" do módulo sem o seletor do setor em foco, como a página de erro do PHP', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docEnfermagem');
  for (const url of [
    '/app/documentos/novo',
    '/app/documentos/novo?tipo=nao-controlado',
    '/app/documentos/1/editar',
  ]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Acesso negado' }), url).toBeVisible();
    await expect(page.getByLabel('Setor em foco:'), url).toHaveCount(0);
  }
  await page.goto('/app/documentos/pagina/que/nao/existe');
  await expect(page.getByText('Página não encontrada neste módulo.')).toBeVisible();
  await expect(page.getByLabel('Setor em foco:')).toHaveCount(0);
  // Nas telas que a pessoa pode abrir, o seletor volta.
  await page.goto('/app/documentos/controlados');
  await expect(page.getByLabel('Setor em foco:')).toBeVisible();
  vigia.conferir();
});

test('web-01: Cancelar durante o envio cancela — nada é gravado e a tela não é levada ao documento', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const titulo = unico('Envio cancelado');
  // A pasta dos arquivos só é vista daqui com a API do próprio e2e; contra o
  // ensaio (E2E_URL) ela é a do servidor, e valem o banco e a tela.
  const pasta = EXTERNO ? null : join(UPLOADS_E2E, 'documentos', 'hospital_1');
  const arquivos = async () => (pasta ? readdir(pasta).catch(() => [] as string[]) : []);
  const temporarios = async () => (await arquivos()).filter((n) => n.startsWith('.envio-'));
  const gravados = async () => (await arquivos()).filter((n) => !n.startsWith('.'));
  // Com --workers=2 outro arquivo de teste envia arquivos para a mesma pasta ao
  // mesmo tempo: conta-se o temporário DESTE envio e, no fim, só o que não é de
  // nenhum documento gravado.
  const antes = new Set(await gravados());
  const meus = new Set<string>();
  await page.goto('/app/documentos/novo?tipo=nao-controlado');
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  // 600 KB a 100 KB/s: o envio leva uns 6 s.
  const grande = pdfDeTeste('cancelado');
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles({
    ...grande,
    buffer: Buffer.concat([grande.buffer, Buffer.alloc(600 * 1024, 0x20)]),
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
  // O envio está andando: o temporário do arquivo existe na pasta.
  if (pasta) {
    await expect
      .poll(async () => {
        for (const t of await temporarios()) meus.add(t);
        return meus.size;
      })
      .toBeGreaterThan(0);
  }
  await page.waitForTimeout(pasta ? 1_000 : 2_000);
  await page.getByRole('link', { name: 'Cancelar' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/nao-controlados$/);
  // O servidor viu a conexão fechar: o temporário sai na hora.
  if (pasta) await expect.poll(async () => (await temporarios()).filter((t) => meus.has(t))).toEqual([]);
  // Bem depois de o envio terminar (uns 6 s), se ainda estivesse andando. A
  // limitação continua ligada: desligá-la aqui faz o Chromium reenviar o
  // pedido já cancelado (um efeito da emulação de rede, não da tela).
  await page.waitForTimeout(8_000);
  await expect(page).toHaveURL(/\/app\/documentos\/nao-controlados$/);
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toHaveCount(0);
  expect(await consultar('SELECT id FROM doc_documents WHERE title = ?', [titulo])).toEqual([]);
  // Nenhum arquivo órfão: a pasta é a de todo o e2e, e os outros arquivos de
  // teste enviam documentos ao mesmo tempo (--workers=2); todo arquivo novo
  // tem de ser de um documento gravado (o envio cancelado não grava nenhum).
  // O poll dá tempo ao envio de outro arquivo de gravar a linha dele.
  await expect
    .poll(
      async () => {
        const novos = (await gravados()).filter((n) => !antes.has(n));
        if (novos.length === 0) return [];
        const deDocumentos = new Set(
          (
            await consultar<{ f: string }>(
              `SELECT file_path AS f FROM doc_documents WHERE file_path IN (?)
               UNION SELECT file_path FROM doc_document_versions WHERE file_path IN (?)`,
              [novos, novos],
            )
          ).map((l) => l.f),
        );
        return novos.filter((n) => !deDocumentos.has(n));
      },
      { timeout: 15_000 },
    )
    .toEqual([]);
  vigia.conferir();
});

test('web-02: "Baixar" com a sessão vencida leva à entrada, com a volta para o documento', async ({
  page,
}) => {
  await entrar(page, 'docQualidade');
  const titulo = unico('Baixar sem sessão');
  const id = await criarDocumento(page, { titulo, validade: VALIDADE, setorId: '' }, pdfDeTeste('baixar'));
  await page.goto(`/app/documentos/controlados?busca=${encodeURIComponent(titulo)}`);
  expect(await titulosDaLista(page)).toEqual([titulo]);
  await page.context().clearCookies();
  await page.getByRole('link', { name: `Baixar ${titulo}` }).click();
  await expect(page).toHaveURL(new RegExp(`/app/entrar\\?volta=${encodeURIComponent(`/documentos/${id}`)}$`));
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('"erro"');
});

test('web-03: o setor em foco trocado em outra aba chega ao seletor do topo desta', async ({ context }) => {
  const a = await context.newPage();
  await entrar(a, 'docQualidade');
  const b = await context.newPage();
  const enfermagem = await (async () => {
    const banco = abrirBanco();
    try {
      return await idDoSetor(banco.pool, 'Enfermagem');
    } finally {
      await banco.encerrar();
    }
  })();
  try {
    await a.goto('/app/documentos/controlados?busca=exemplo');
    await b.goto('/app/documentos/controlados?busca=exemplo');
    await expect(b.getByLabel('Setor em foco:')).toHaveValue('0');
    await focarSetor(a, 'Enfermagem (ENF)');
    await expect(a.getByText('Filtrando por: Enfermagem')).toBeVisible();
    // Na outra aba, sem trocar de aba nem esperar o tempo do cache: filtrar já traz a lista do foco novo.
    await filtrar(b, { validade: 'Vencidos' });
    await expect(b.getByLabel('Setor em foco:')).toHaveValue(String(enfermagem));
    await expect(b.getByText('Filtrando por: Enfermagem')).toBeVisible();
  } finally {
    await focarSetor(a, 'Todos os setores');
    await a.close();
    await b.close();
  }
});

test('web-04: usuários do setor — caixas marcadas e filtro sobrevivem à rede cair e voltar', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await comTrava(TRAVA_SETOR_ENFERMAGEM, async () => {
    await entrar(page, 'docQualidade');
    const enfermagem = await (async () => {
      const banco = abrirBanco();
      try {
        return await idDoSetor(banco.pool, 'Enfermagem');
      } finally {
        await banco.encerrar();
      }
    })();
    await page.goto(`/app/admin/documentos/setores/${enfermagem}/usuarios`);
    const contador = page.locator('[data-teste="contador-usuarios"]');
    await expect(contador).toHaveText('2');
    const rita = page.getByLabel('Rita RH (e2e)', { exact: true });
    await rita.check();
    await expect(contador).toHaveText('3');
    await page.getByLabel('Filtrar usuários').fill('Rita');
    const pedidos: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes(`/setores/${enfermagem}/usuarios`) && r.method() === 'GET') pedidos.push(r.url());
    });
    await context.setOffline(true);
    await page.waitForTimeout(500);
    await context.setOffline(false);
    await page.waitForTimeout(1_500);
    expect(pedidos, 'a volta da rede não busca a lista de novo').toEqual([]);
    await expect(rita).toBeChecked();
    await expect(contador).toHaveText('3');
    await expect(page.getByLabel('Filtrar usuários')).toHaveValue('Rita');
    // Nada foi salvo: o vínculo continua como estava.
    const vinculos = await consultar(
      `SELECT 1 FROM doc_user_sectors dus JOIN users u ON u.id = dus.user_id
      WHERE u.username = ? AND dus.sector_id = ?`,
      [CONTAS.docRh.usuario, enfermagem],
    );
    expect(vinculos).toEqual([]);
    await rita.uncheck();
  });
});

test.describe('web-05 (sem service worker, para atrasar a resposta da lista)', () => {
  test.use({ serviceWorkers: 'block' });

  test('a lista mostra "Atualizando…" e marca a tabela como ocupada até a busca nova chegar', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'docQualidade');
    await page.goto('/app/documentos/controlados?busca=exemplo');
    expect(await titulosDaLista(page)).toHaveLength(4);
    let soltar: () => void = () => undefined;
    const solta = new Promise<void>((ok) => (soltar = ok));
    await page.route(/\/app\/api\/documentos\/controlados\?.*filtro=expired/, async (rota) => {
      await solta;
      await rota.continue();
    });
    await filtrar(page, { validade: 'Vencidos' });
    const status = page.getByRole('status').filter({ hasText: 'Atualizando…' });
    await expect(status).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(1);
    await expect(page.locator('.card-footer')).toContainText('Total: …');
    soltar();
    await expect(status).toBeHidden();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    expect(await titulosDaLista(page)).toHaveLength(1);
    await expect(page.locator('.card-footer')).toContainText('Total: 1');
    vigia.conferir();
  });
});
