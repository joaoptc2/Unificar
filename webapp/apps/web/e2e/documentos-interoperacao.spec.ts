/**
 * Documentos (parte 1) — interoperação com o PHP VIVO no mesmo banco e na
 * mesma pasta de uploads (docs/porte-documentos.md, §7.4): a mesma pessoa,
 * logada nas duas telas, cria um documento num lado, abre, edita e aprova no
 * outro e volta ao primeiro; o arquivo enviado num lado é baixado no outro
 * com os mesmos bytes (o atual e o de uma versão); a ciência dada num lado
 * aparece no ciclo do outro, e o ciclo novo vale para os dois; as
 * notificações que o cron do PHP grava (cron/check_expiring.php, que continua
 * no PHP — §5.2) são lidas e tratadas nos dois lados; categoria e setor
 * cadastrados de um lado aparecem no outro; remover num lado some do outro.
 *
 * O PHP é o portal de verdade (`php -S` numa raiz pública temporária cujo
 * uploads/ é o UPLOADS_DIR da API — playwright.config.ts). Depois de cada
 * passo, as duas visualizações do mesmo documento são lidas lado a lado
 * (título, selos, Informações, ciência, histórico de modificações, versão e
 * histórico de versões) e têm de ter o MESMO texto: qualquer diferença é
 * defeito ou divergência registrada (§4).
 *
 * Em série: cada teste continua os documentos do anterior. Tudo fictício.
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import {
  dataBr,
  hojeSP,
  pdfDeTeste,
  somarDias,
  somarMeses,
  txtDeTeste,
  type ArquivoDeTeste,
} from './apoio/documentos';
import { EXTERNO } from './apoio/externo';
import { avisosDoPhp, entrarNoPhp, PHP, RAIZ_PHP, servirArquivosDoPhp } from './apoio/php';
import { entrar, unico, vigiar, type Vigia } from './apoio/telas';
import { aviso, literal } from './apoio/telasDocumentos';
import { ambienteDoPhp, RAIZ_PUBLICA_E2E } from './apoio/uploads';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
let php: Page;
let app: Page;
let enfPhp: Page;
let vigia: Vigia;
/** Notificações e cadastros que este arquivo cria e apaga no fim (o de listas conta as da Qualidade). */
let ultimaNotificacao = 0;
const criados = { setor: '', categoria: '' };

const doc = {
  /** Nasce no PHP com arquivo; editado (arquivo novo) e aprovado no app novo. */
  php: { titulo: unico('Interop arquivo nascido no PHP'), id: 0 },
  /** Nasce no app novo pelo editor (capa e lista); editado e aprovado no PHP. */
  app: { titulo: unico('Interop editor nascido no app'), id: 0 },
};
const arquivoA = pdfDeTeste('interop-a');
const arquivoB = txtDeTeste('interop-b');
const hoje = hojeSP();
const umAno = somarMeses(hoje, 12);

const phpDoc = (rota: string) => `${PHP}/index.php?m=documentos&url=${rota}`;

// ---------------------------------------------------------------------------
// As duas visualizações, lidas do mesmo jeito
// ---------------------------------------------------------------------------

interface Visualizacao {
  titulo: string;
  selos: string[];
  informacoes: string[][];
  cienciaCabecalho: string | null;
  ciencia: string[][];
  cienciaAnteriores: string[];
  historicoCabecalho: string | null;
  historico: string[];
  versao: string | null;
  versoes: string[][];
  arquivo: string | null;
  /** Os botões e links do topo e do quadro Ações (o que a pessoa pode fazer). */
  botoesDoTopo: string[];
  acoes: string[];
  /** O texto do quadro de ciência fora da tabela (o botão, "Você já confirmou...", a redefinição). */
  cienciaTexto: string | null;
}

/**
 * Lê a visualização do documento (as views do PHP e as telas do app novo
 * montam os mesmos quadros: `.card` com `.card-header`). O texto é o
 * `innerText` com os espaços juntados — o que aparece na tela, sem as
 * diferenças de quebra de linha do HTML de cada lado. As ciências dos ciclos
 * anteriores ficam recolhidas nos dois: abre-se o quadro como a pessoa faria.
 */
async function lerVisualizacao(page: Page): Promise<Visualizacao> {
  await page.locator('.card-header').filter({ hasText: 'Informações' }).first().waitFor();
  const anteriores = page.getByRole('button', { name: /Histórico de ciências anteriores/ });
  if (await anteriores.count()) {
    await anteriores.click();
    await page.locator('.card .border.rounded').first().waitFor({ state: 'visible' });
  }
  return page.evaluate(() => {
    const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const texto = (e: Element | null | undefined) => norm((e as HTMLElement | null)?.innerText);
    const quadro = (titulo: string) =>
      Array.from(document.querySelectorAll('.card')).find((c) => {
        const h = c.querySelector(':scope > .card-header');
        return h !== null && norm(h.textContent).startsWith(titulo);
      }) ?? null;
    const cabecalho = (c: Element | null) => (c ? texto(c.querySelector(':scope > .card-header')) : null);
    /** Células de cada linha; `semUltima` tira a coluna de ações. */
    const linhas = (c: Element | null, seletor: string, semUltima = false) =>
      c
        ? Array.from(c.querySelectorAll(seletor)).map((tr) => {
            const cels = Array.from(tr.children).map((td) => texto(td));
            return semUltima ? cels.slice(0, -1) : cels;
          })
        : [];
    const ciencia = quadro('Ciência do documento');
    const historico = quadro('Histórico de modificações');
    const versao = Array.from(document.querySelectorAll('.card > .card-header'))
      .map((h) => texto(h))
      .find((t) => /^Versão v\d+$/.test(t));
    return {
      titulo: texto(document.querySelector('.page-header h1')),
      selos: Array.from(document.querySelectorAll('.page-header + div .badge')).map((b) => texto(b)),
      informacoes: linhas(quadro('Informações'), 'tr'),
      cienciaCabecalho: cabecalho(ciencia),
      // A tabela das leituras do ciclo atual (a dos ciclos anteriores não tem thead).
      ciencia: ciencia ? linhas(ciencia.querySelector('table:has(thead)'), 'tbody tr') : [],
      cienciaAnteriores: ciencia
        ? Array.from(ciencia.querySelectorAll('.border.rounded')).map((b) => texto(b))
        : [],
      historicoCabecalho: cabecalho(historico),
      historico: historico
        ? Array.from(historico.querySelectorAll('ol.doc-timeline > li')).map((li) => texto(li))
        : [],
      versao: versao ?? null,
      versoes: linhas(quadro('Histórico de versões'), 'tbody tr', true),
      arquivo: (() => {
        const c = quadro('Arquivo') ?? quadro('Documento');
        return c ? texto(c.querySelector('.card-body')) : null;
      })(),
      botoesDoTopo: Array.from(document.querySelectorAll('.page-header a, .page-header button')).map((b) =>
        texto(b),
      ),
      acoes: Array.from(quadro('Ações')?.querySelectorAll('a, button, p') ?? []).map((b) => texto(b)),
      cienciaTexto: (() => {
        const corpo = ciencia?.querySelector(':scope > .card-body');
        if (!corpo) return null;
        return Array.from(corpo.children)
          .filter((e) => !e.matches('.table-responsive, .mt-3'))
          .map((e) => texto(e))
          .join(' | ');
      })(),
    };
  });
}

async function verNoPhp(id: number): Promise<Visualizacao> {
  await php.goto(phpDoc(`documents/view&id=${id}`));
  return lerVisualizacao(php);
}

async function verNoApp(id: number): Promise<Visualizacao> {
  await app.goto(`/app/documentos/${id}`);
  await expect(app.getByRole('heading', { level: 1 })).toBeVisible();
  return lerVisualizacao(app);
}

/** O valor de uma linha do quadro Informações (o rótulo aparece em maiúsculas nos dois lados, pelo CSS). */
function linhaDeInformacoes(v: Visualizacao, rotulo: string): string | undefined {
  return v.informacoes.find((l) => l[0]!.toLowerCase() === rotulo.toLowerCase())?.[1];
}

/** As duas visualizações do documento, iguais em todos os quadros. Devolve a do PHP. */
async function mesmasVisualizacoes(id: number): Promise<Visualizacao> {
  const doPhp = await verNoPhp(id);
  const doApp = await verNoApp(id);
  // Quadro a quadro, para a mensagem da falha dizer qual difere.
  for (const k of Object.keys(doPhp) as (keyof Visualizacao)[]) {
    expect(doApp[k], `quadro "${k}" do documento ${id}`).toEqual(doPhp[k]);
  }
  return doPhp;
}

/** A linha do documento na lista dos controlados, nas duas telas (sem a coluna de ações). */
async function mesmaLinhaNasListas(titulo: string): Promise<string[]> {
  const busca = encodeURIComponent(titulo);
  await php.goto(phpDoc(`documents&search=${busca}`));
  const doPhp = await linhaDaLista(php.locator('table tbody tr').filter({ hasText: titulo }));
  await app.goto(`/app/documentos/controlados?busca=${busca}`);
  const doApp = await linhaDaLista(
    app.locator('table.tabela-empilhada tbody tr').filter({ hasText: titulo }),
  );
  expect(doApp).toEqual(doPhp);
  return doPhp;
}

async function linhaDaLista(tr: Locator): Promise<string[]> {
  await expect(tr).toHaveCount(1);
  return tr.evaluate((linha) =>
    Array.from(linha.children)
      .slice(0, -1)
      .map((td) => (td as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
  );
}

// ---------------------------------------------------------------------------
// Gestos
// ---------------------------------------------------------------------------

async function avisoDoPhp(page: Page, texto: string): Promise<void> {
  await expect(avisosDoPhp(page).filter({ hasText: texto })).toBeVisible();
  await expect(avisosDoPhp(page).filter({ hasText: texto })).toHaveText(texto);
}

async function avisoDoApp(texto: string): Promise<void> {
  await expect(aviso(app, texto)).toBeVisible();
  await expect(aviso(app, texto)).toHaveText(texto);
}

/**
 * Clica num botão das Ações da visualização do PHP (os formulários POST do
 * view.php). O nome acessível dos botões do PHP começa pelo glifo do ícone
 * (o `::before` do Bootstrap Icons): casa-se o fim do nome.
 */
async function acaoNoPhp(page: Page, botao: string, esperado: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`(^|\\s)${literal(botao)}$`) }).click();
  await avisoDoPhp(page, esperado);
}

async function acaoNoApp(botao: string, esperado: string): Promise<void> {
  await app
    .getByRole('region', { name: 'Ações', exact: true })
    .getByRole('button', { name: botao, exact: true })
    .click();
  await avisoDoApp(esperado);
}

/** Baixa pelo link e devolve o nome sugerido e os bytes. */
async function baixar(page: Page, link: Locator): Promise<{ nome: string; bytes: Buffer }> {
  const espera = page.waitForEvent('download');
  await link.click();
  const d = await espera;
  return { nome: d.suggestedFilename(), bytes: await readFile(await d.path()) };
}

function mesmoArquivo(baixado: { nome: string; bytes: Buffer }, esperado: ArquivoDeTeste): void {
  expect(baixado.nome).toBe(esperado.name);
  expect(Buffer.compare(baixado.bytes, esperado.buffer), `bytes de ${esperado.name}`).toBe(0);
}

/** O link "Baixar" do quadro Arquivo do PHP. */
const baixarNoPhp = (page: Page) =>
  page
    .locator('.card')
    .filter({ has: page.locator('.card-header', { hasText: /^\s*Arquivo\s*$/ }) })
    .getByRole('link', { name: 'Baixar' });

const baixarNoApp = () =>
  app
    .getByRole('region', { name: 'Arquivo', exact: true })
    .getByRole('link', { name: 'Baixar', exact: true });

/** As notificações do módulo da pessoa nas duas telas: título → lida? */
async function notificacoesNoPhp(): Promise<Map<string, boolean>> {
  await php.goto(phpDoc('notifications'));
  await php.locator('.page-header h1').waitFor();
  const itens = await php.locator('.list-group-item').evaluateAll((lis) =>
    lis.map((li) => ({
      titulo: (li.querySelector('h6')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      lida: !li.textContent?.includes('Marcar como lida'),
      mensagem: (li.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
  return new Map(itens.map((i) => [`${i.titulo} | ${i.mensagem}`, i.lida]));
}

async function notificacoesNoApp(): Promise<Map<string, boolean>> {
  await app.goto('/app/documentos/notificacoes');
  await app
    .locator('.list-group-item')
    .first()
    .or(app.getByText('Nenhuma notificação encontrada.'))
    .waitFor();
  const itens = await app.locator('.list-group-item').evaluateAll((lis) =>
    lis.map((li) => ({
      // O título sem o "(não lida)" que só o leitor de tela ouve.
      titulo: (li.querySelector('h2')?.firstChild?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      lida: !li.textContent?.includes('Marcar como lida'),
      mensagem: (li.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
  return new Map(itens.map((i) => [`${i.titulo} | ${i.mensagem}`, i.lida]));
}

/**
 * Não lidas: as do módulo (o notifications/count do PHP e a contagem do
 * módulo no app novo) e as do sino do topo — no PHP e no app, o sino unificado
 * conta as de todos os módulos (m=auth&a=notifications_count; porte-nucleo.md NC12).
 */
async function mesmasNaoLidas(): Promise<number> {
  const r = await php.request.get(phpDoc('notifications/count'));
  const { count } = (await r.json()) as { count: number };
  const doModulo = (await app.request
    .get('/app/api/documentos/notificacoes/contagem')
    .then((x) => x.json())) as { naoLidas: number };
  expect(doModulo.naoLidas).toBe(count);
  const todas = (await php.request
    .get(`${PHP}/index.php?m=auth&a=notifications_count`)
    .then((x) => x.json())) as { count: number };
  await app.goto('/app/documentos/controlados');
  const sino = app.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName(
    todas.count === 0
      ? 'Notificações'
      : `Notificações: ${todas.count} não lida${todas.count === 1 ? '' : 's'}`,
  );
  return count;
}

// ---------------------------------------------------------------------------

test.beforeAll(async ({ browser }) => {
  const [n] = (await banco.pool.query('SELECT COALESCE(MAX(id), 0) AS id FROM notifications')) as unknown as [
    { id: number }[],
  ];
  ultimaNotificacao = Number(n[0]!.id);

  const ctxPhp = await browser.newContext();
  await servirArquivosDoPhp(ctxPhp);
  php = await ctxPhp.newPage();
  php.on('dialog', (d) => void d.accept());
  await entrarNoPhp(php, 'docQualidade');

  const ctxEnf = await browser.newContext();
  await servirArquivosDoPhp(ctxEnf);
  enfPhp = await ctxEnf.newPage();
  await entrarNoPhp(enfPhp, 'docEnfermagem');

  const ctxApp = await browser.newContext({ serviceWorkers: 'block' });
  vigia = vigiar(ctxApp);
  app = await ctxApp.newPage();
  app.on('dialog', (d) => void d.accept());
  await entrar(app, 'docQualidade');
});

test.afterAll(async () => {
  // O que este arquivo deixou e os seguintes contariam: as notificações que o
  // cron gravou (para todos os gestores), o setor e a categoria.
  await banco.pool.query("DELETE FROM notifications WHERE id > ? AND module = 'documentos'", [
    ultimaNotificacao,
  ]);
  if (criados.setor) await banco.pool.query('DELETE FROM doc_sectors WHERE name = ?', [criados.setor]);
  if (criados.categoria)
    await banco.pool.query('DELETE FROM doc_document_categories WHERE name = ?', [criados.categoria]);
  await php?.context().close();
  await enfPhp?.context().close();
  await app?.context().close();
  await banco.encerrar();
});

test('nascido no PHP com arquivo: aberto, baixado, editado com arquivo novo e aprovado no app; visto e baixado no PHP', async () => {
  // PHP: cadastro de um controlado com PDF, como rascunho.
  await php.goto(phpDoc('documents/create'));
  await php.locator('#docForm input[name="document_code"]').fill('INT-PHP-01');
  await php.locator('#docForm input[name="title"]').fill(doc.php.titulo);
  await php.locator('#docForm select[name="category"]').selectOption('POPs');
  await php.locator('#docForm select[name="sector_id"]').selectOption({ label: 'Enfermagem (ENF)' });
  await php.locator('#docForm input[name="responsible"]').fill('Equipe fictícia');
  await php.locator('#docForm input[name="expiration_date"]').fill(umAno);
  await php.locator('#docForm input[name="review_interval_months"]').fill('6');
  await php.locator('#docForm input[name="document_file"]').setInputFiles(arquivoA);
  await php.locator('#docForm select[name="status"]').selectOption('draft');
  await php.getByRole('button', { name: 'Cadastrar' }).click();
  await avisoDoPhp(php, 'Documento cadastrado com sucesso!');
  doc.php.id = Number(new URL(php.url()).searchParams.get('id'));
  expect(doc.php.id).toBeGreaterThan(0);

  // As duas visualizações e as duas listas iguais.
  const v1 = await mesmasVisualizacoes(doc.php.id);
  expect(v1.selos).toEqual([
    'Controlado',
    'Rascunho',
    expect.stringMatching(/^Válido \(\d+ dias\)$/),
    'Interno',
    'Arquivo enviado',
  ]);
  expect(v1.arquivo).toContain(arquivoA.name);
  await mesmaLinhaNasListas(doc.php.titulo);

  // App: o arquivo enviado pelo PHP baixa com os mesmos bytes e o nome original.
  await app.goto(`/app/documentos/${doc.php.id}`);
  mesmoArquivo(await baixar(app, baixarNoApp()), arquivoA);

  // App: edição com título e arquivo novos (versão nova), enviar e aprovar.
  await app.getByRole('region', { name: 'Ações', exact: true }).getByRole('link', { name: 'Editar' }).click();
  await expect(app.getByText(`Atual: ${arquivoA.name}`)).toBeVisible();
  doc.php.titulo = `${doc.php.titulo} (editado no app)`;
  await app.getByRole('textbox', { name: 'Título' }).fill(doc.php.titulo);
  await app.getByLabel('Arquivo', { exact: true }).setInputFiles(arquivoB);
  await app.getByLabel('Notas da alteração').fill('Arquivo trocado no app novo');
  await app.getByRole('button', { name: 'Atualizar' }).click();
  await avisoDoApp('Documento atualizado com sucesso! Nova versão registrada.');
  await acaoNoApp('Enviar para revisão', 'Documento enviado para revisão.');
  await acaoNoApp('Aprovar', 'Documento aprovado.');

  // PHP: tudo igual ao app — selos, "Aprovado por", histórico, versões.
  const v2 = await mesmasVisualizacoes(doc.php.id);
  expect(v2.titulo).toBe(`INT-PHP-01 ${doc.php.titulo}`);
  expect(v2.selos[1]).toBe('Aprovado');
  expect(linhaDeInformacoes(v2, 'Aprovado por')).toMatch(/^Quézia Qualidade \(e2e\) em /);
  expect(v2.versao).toBe('Versão v2');
  expect(v2.versoes).toHaveLength(1);
  expect(v2.versoes[0]![0]).toBe('v1');
  expect(v2.versoes[0]!.join(' ')).toContain(arquivoA.name);
  expect(v2.versoes[0]!.join(' ')).toContain('Arquivo trocado no app novo');
  expect(
    v2.historico.map((h) => h.split(' · ')[0]!.replace(/ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/, '')),
  ).toEqual(expect.arrayContaining([expect.stringContaining('Documento cadastrado')]));
  await mesmaLinhaNasListas(doc.php.titulo);

  // PHP: o arquivo enviado pelo app baixa com os mesmos bytes; a versão 1, com os do PHP.
  await php.goto(phpDoc(`documents/view&id=${doc.php.id}`));
  mesmoArquivo(await baixar(php, baixarNoPhp(php)), arquivoB);
  mesmoArquivo(await baixar(php, php.locator('a[title="Baixar arquivo desta versão"]')), arquivoA);
  // E o app baixa a versão 1 também (gravada pelo PHP antes da edição feita no app).
  await app.goto(`/app/documentos/${doc.php.id}`);
  mesmoArquivo(
    await baixar(
      app,
      app
        .getByRole('region', { name: 'Histórico de versões' })
        .getByRole('link', { name: 'Baixar o arquivo da versão v1' }),
    ),
    arquivoA,
  );
  vigia.conferir();
});

test('nascido no app pelo editor (capa e lista): reaberto sem mudar e editado no PHP, enviado e aprovado lá; visto no app', async () => {
  const [capas] = (await banco.pool.query(
    "SELECT name FROM intra_layouts WHERE active = 1 AND kind IN ('cover', 'both') ORDER BY name LIMIT 1",
  )) as unknown as [{ name: string }[]];
  const capa = capas[0]!.name;

  // App: cadastro pelo editor, como rascunho.
  await app.goto('/app/documentos/novo');
  await app.getByLabel('Código').fill('INT-APP-01');
  await app.getByRole('textbox', { name: 'Título' }).fill(doc.app.titulo);
  await app.getByLabel('Categoria').selectOption('POPs');
  await app.getByLabel('Setor', { exact: true }).selectOption({ label: 'Enfermagem (ENF)' });
  await app.getByLabel('Validade').fill(umAno);
  await app.getByLabel('Revisão a cada').fill('12');
  await app.getByText('Escrever no sistema', { exact: true }).click();
  await app.getByLabel('Fonte do texto').selectOption('Arial');
  await app.getByLabel('Tamanho', { exact: true }).selectOption('11pt');
  await app.getByLabel('Capa (opcional)').selectOption({ label: capa });
  const capaApp = app.getByRole('textbox', { name: 'Conteúdo da capa' });
  await capaApp.click();
  await app.keyboard.type('Capa fictícia de {{titulo}}');
  const texto = app.getByRole('textbox', { name: 'Texto do documento' });
  await texto.click();
  await app.keyboard.type('Objetivo fictício do procedimento.');
  await app.keyboard.press('Enter');
  await app
    .locator('.doc-editor-wrap')
    .filter({ has: texto })
    .locator('button.ql-list[value="ordered"]')
    .click();
  await app.keyboard.type('primeiro passo');
  await app.keyboard.press('Enter');
  await app.keyboard.type('segundo passo');
  await app.getByRole('combobox', { name: 'Status inicial' }).selectOption('draft');
  await app.getByRole('button', { name: 'Cadastrar' }).click();
  await avisoDoApp('Documento cadastrado com sucesso!');
  doc.app.id = Number(app.url().split('/').pop());
  expect(doc.app.id).toBeGreaterThan(0);
  const v1 = await mesmasVisualizacoes(doc.app.id);
  expect(v1.selos).toContain('Escrito no sistema');
  expect(linhaDeInformacoes(v1, 'Layout / fonte')).toContain(`capa: ${capa} · Arial 11pt`);

  // PHP: o editor do PHP abre o que o app gravou e salvar sem mexer não cria versão (R31 cruzado).
  await php.goto(phpDoc(`documents/edit&id=${doc.app.id}`));
  await expect(php.locator('#editor .ql-editor ol li')).toHaveText(['primeiro passo', 'segundo passo']);
  await expect(php.locator('#coverEditor .ql-editor')).toHaveText('Capa fictícia de {{titulo}}');
  await expect(php.locator('#fontSelect')).toHaveValue('Arial');
  await expect(php.locator('#sizeSelect')).toHaveValue('11pt');
  await php.getByRole('button', { name: 'Atualizar' }).click();
  await avisoDoPhp(php, 'Documento atualizado com sucesso!');

  // PHP: edição com texto e validade novos (versão nova), enviar e aprovar.
  await php.goto(phpDoc(`documents/edit&id=${doc.app.id}`));
  await php.locator('#editor .ql-editor ol li').last().click();
  await php.keyboard.press('End');
  await php.keyboard.press('Enter');
  await php.keyboard.type('terceiro passo, escrito no PHP');
  await php.locator('#docForm input[name="expiration_date"]').fill(somarMeses(hoje, 18));
  await php.locator('#docForm input[name="version_notes"]').fill('Editado no PHP');
  await php.getByRole('button', { name: 'Atualizar' }).click();
  await avisoDoPhp(php, 'Documento atualizado com sucesso! Nova versão registrada.');
  await acaoNoPhp(php, 'Enviar para revisão', 'Documento enviado para revisão.');
  await acaoNoPhp(php, 'Aprovar', 'Documento aprovado.');

  // App: tudo igual ao PHP.
  const v2 = await mesmasVisualizacoes(doc.app.id);
  expect(v2.selos[1]).toBe('Aprovado');
  expect(v2.versao).toBe('Versão v2');
  expect(v2.versoes[0]![0]).toBe('v1');
  expect(linhaDeInformacoes(v2, 'Validade')).toBe(`${dataBr(somarMeses(hoje, 18))} (aviso 30 dias antes)`);
  await mesmaLinhaNasListas(doc.app.titulo);

  // App: o papel da versão atual tem o texto do PHP; o da v1, não. E o editor
  // do app abre o que o PHP gravou e salvar sem mexer não cria versão.
  await app.goto(`/app/documentos/${doc.app.id}/papel`);
  await expect(app.frameLocator('iframe').locator('.doc-cell > .doc-content')).toContainText(
    'terceiro passo, escrito no PHP',
  );
  await app.goto(`/app/documentos/${doc.app.id}/papel?versao=1`);
  await expect(app.frameLocator('iframe').locator('.doc-cell > .doc-content')).toContainText('segundo passo');
  await expect(app.frameLocator('iframe').locator('.doc-cell > .doc-content')).not.toContainText(
    'terceiro passo',
  );
  await app.goto(`/app/documentos/${doc.app.id}/editar`);
  await expect(app.getByRole('textbox', { name: 'Texto do documento' }).locator('ol li')).toHaveText([
    'primeiro passo',
    'segundo passo',
    'terceiro passo, escrito no PHP',
  ]);
  await app.getByRole('button', { name: 'Atualizar' }).click();
  await avisoDoApp('Documento atualizado com sucesso!');
  expect((await mesmasVisualizacoes(doc.app.id)).versao).toBe('Versão v2');
  vigia.conferir();
});

test('ciência: dada no PHP aparece no app, dada no app aparece no PHP; a versão nova abre outro ciclo nos dois', async () => {
  const { id } = doc.app;
  // O ciclo em que o documento está (cada mudança de status ou versão abre um, D94/D98).
  const ciclo = Number(/ciclo (\d+)/.exec((await verNoApp(id)).cienciaCabecalho ?? '')?.[1]);
  expect(ciclo).toBeGreaterThan(1);

  // Enfermagem confirma no PHP.
  await enfPhp.goto(phpDoc(`documents/view&id=${id}`));
  await acaoNoPhp(enfPhp, 'Confirmar que li este documento', 'Ciência registrada.');
  await expect(enfPhp.getByText('Você já confirmou ciência deste documento.')).toBeVisible();

  // Qualidade vê a leitura no app e confirma lá.
  let v = await verNoApp(id);
  expect(v.cienciaCabecalho).toBe(`Ciência do documento ciclo ${ciclo} 1 leitura(s) neste ciclo`);
  expect(v.ciencia.map((l) => [l[0], l[2]])).toEqual([['Enzo Enfermagem (e2e)', 'v2']]);
  // A segunda confirmação num segundo depois da primeira: o acknowledged_at é
  // DATETIME e, no empate, o PHP não define a ordem (PD20; o app desempata
  // pelo id, X13) — a comparação das duas telas seria sorte.
  await app.waitForTimeout(1050 - (Date.now() % 1000));
  await app
    .getByRole('region', { name: /Ciência do documento/ })
    .getByRole('button', { name: 'Confirmar que li este documento' })
    .click();
  await avisoDoApp('Ciência registrada.');

  // As duas leituras nas duas telas, iguais.
  v = await mesmasVisualizacoes(id);
  expect(v.cienciaCabecalho).toBe(`Ciência do documento ciclo ${ciclo} 2 leitura(s) neste ciclo`);
  // A mais recente primeiro (ORDER BY acknowledged_at DESC, nos dois).
  expect(v.ciencia.map((l) => l[0])).toEqual(['Quézia Qualidade (e2e)', 'Enzo Enfermagem (e2e)']);
  await enfPhp.reload();
  await expect(enfPhp.getByText('2 leitura(s) neste ciclo')).toBeVisible();

  // Versão nova pelo PHP: ciclo novo, ninguém leu; o anterior nas ciências anteriores, nos dois lados.
  await php.goto(phpDoc(`documents/edit&id=${id}`));
  await php.locator('#docForm input[name="expiration_date"]').fill(somarMeses(hoje, 24));
  await php.getByRole('button', { name: 'Atualizar' }).click();
  await avisoDoPhp(php, 'Documento atualizado com sucesso! Nova versão registrada.');
  v = await mesmasVisualizacoes(id);
  expect(v.cienciaCabecalho).toBe(`Ciência do documento ciclo ${ciclo + 1} 0 leitura(s) neste ciclo`);
  expect(v.ciencia).toEqual([]);
  expect(v.cienciaAnteriores.some((c) => c.startsWith(`Ciclo ${ciclo} — 2 leitura(s)`))).toBe(true);

  // A Enfermagem confirma de novo (no PHP) e a Qualidade vê no app, na versão nova.
  await enfPhp.goto(phpDoc(`documents/view&id=${id}`));
  await acaoNoPhp(enfPhp, 'Confirmar que li este documento', 'Ciência registrada.');
  v = await mesmasVisualizacoes(id);
  expect(v.ciencia.map((l) => [l[0], l[2]])).toEqual([['Enzo Enfermagem (e2e)', 'v3']]);
  vigia.conferir();
});

// Exclusivo (apoio/exclusivo.ts): o cron notifica todos os gestores de Documentos, e as contagens
// de não lidas dos outros arquivos do e2e mudariam no meio deles.
test(
  'notificações do cron do PHP: lidas, marcadas e removidas dos dois lados',
  { tag: EXCLUSIVO_TAG },
  async () => {
    test.skip(EXTERNO, 'o cron roda na máquina do teste, com o banco local');
    test.setTimeout(300_000);
    // As notificações que o cron grava (para todos os gestores) são contadas
    // pelos testes de notificações de documentos-listas, em outro worker: a
    // mesma trava, e as do cron saem no fim deste teste, ainda com ela.
    await comTrava('notificacoes-documentos', async () => {
      const [m] = (await banco.pool.query(
        'SELECT COALESCE(MAX(id), 0) AS id FROM notifications',
      )) as unknown as [{ id: number }[]];
      try {
        await notificacoesDoCron();
      } finally {
        await banco.pool.query("DELETE FROM notifications WHERE id > ? AND module = 'documentos'", [
          Number(m[0]!.id),
        ]);
      }
    });
  },
);

async function notificacoesDoCron(): Promise<void> {
  // Um controlado aprovado que vence em 10 dias, cadastrado no app novo.
  const titulo = unico('Interop vence em 10 dias');
  const validade = somarDias(hoje, 10);
  await app.goto('/app/documentos/novo');
  await app.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await app.getByLabel('Categoria').selectOption('POPs');
  await app.getByLabel('Setor', { exact: true }).selectOption({ label: 'Qualidade (QUA)' });
  await app.getByLabel('Validade').fill(validade);
  await app.getByLabel('Arquivo', { exact: true }).setInputFiles(pdfDeTeste('interop-cron'));
  await app.getByRole('button', { name: 'Cadastrar' }).click();
  await avisoDoApp('Documento cadastrado com sucesso!');
  const id = Number(app.url().split('/').pop());

  const antes = await mesmasNaoLidas();
  // O cron do PHP, como no servidor (php cron.php --module=documentos), na
  // raiz pública do e2e: as notificações para os gestores.
  const saida = execFileSync(
    process.env.PHP_BIN ?? 'php',
    [join(RAIZ_PUBLICA_E2E, 'cron.php'), '--module=documentos'],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        ...ambienteDoPhp(RAIZ_PHP),
        UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
      },
    },
  );
  expect(saida).toMatch(/Notificações criadas: [1-9]/);

  const chave = `Documento vence em 10 dias: ${titulo} | O documento "${titulo}" (categoria: POPs) vence em ${dataBr(validade)}. [doc_id=${id}]`;
  const noPhp = await notificacoesNoPhp();
  const noApp = await notificacoesNoApp();
  expect(noPhp.get(chave)).toBe(false);
  expect(noApp).toEqual(noPhp);
  expect(await mesmasNaoLidas()).toBeGreaterThan(antes);

  // Marcar como lida no app → lida no PHP.
  await app.goto('/app/documentos/notificacoes');
  const item = app.locator('.list-group-item').filter({ hasText: titulo });
  await item.getByRole('button', { name: 'Marcar como lida' }).click();
  await expect(item.getByRole('button', { name: 'Marcar como lida' })).toHaveCount(0);
  expect((await notificacoesNoPhp()).get(chave)).toBe(true);
  expect(await notificacoesNoApp()).toEqual(await notificacoesNoPhp());
  await mesmasNaoLidas();

  // Remover no PHP → some do app.
  await php.goto(phpDoc('notifications'));
  await php
    .locator('.list-group-item')
    .filter({ hasText: titulo })
    .getByRole('button', { name: 'Remover' })
    .click();
  // O PHP remove sem aviso (notifications_delete) e volta para a lista.
  await expect(php.locator('.list-group-item').filter({ hasText: titulo })).toHaveCount(0);
  expect((await notificacoesNoApp()).has(chave)).toBe(false);
  expect(await notificacoesNoApp()).toEqual(await notificacoesNoPhp());
  vigia.conferir();
}

test('configuração: categoria criada no PHP aparece no formulário do app; setor criado no app aparece no PHP', async () => {
  criados.categoria = unico('Interop categoria');
  await php.goto(`${PHP}/index.php?m=admin&a=module&slug=documentos&tab=categories`);
  await php.getByRole('button', { name: /Nova categoria$/ }).click();
  await php.locator('#cat_name').fill(criados.categoria);
  await php.locator('#categoryForm').getByRole('button', { name: 'Salvar' }).click();
  await avisoDoPhp(php, 'Categoria criada com sucesso!');
  await app.goto('/app/documentos/novo');
  await expect(app.getByLabel('Categoria').locator('option', { hasText: criados.categoria })).toHaveCount(1);

  criados.setor = unico('Interop setor');
  await app.goto('/app/admin/documentos/setores');
  await app.getByRole('button', { name: 'Novo setor' }).click();
  const janela = app.getByRole('dialog');
  await janela.getByLabel('Nome', { exact: true }).fill(criados.setor);
  await janela.getByLabel('Sigla').fill('EIS');
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await avisoDoApp('Setor criado com sucesso!');
  await php.goto(phpDoc('documents/create'));
  await expect(
    php.locator('#docForm select[name="sector_id"] option', { hasText: `${criados.setor} (EIS)` }),
  ).toHaveCount(1);
  vigia.conferir();
});

test('remover num lado some do outro', async () => {
  // O nascido no PHP, removido no app.
  await app.goto(`/app/documentos/${doc.php.id}`);
  await acaoNoApp('Remover', 'Documento removido com sucesso.');
  await php.goto(phpDoc(`documents/view&id=${doc.php.id}`));
  await avisoDoPhp(php, 'Documento não encontrado.');
  await php.goto(phpDoc(`documents&search=${encodeURIComponent(doc.php.titulo)}`));
  await expect(php.locator('table tbody tr').filter({ hasText: doc.php.titulo })).toHaveCount(0);

  // O nascido no app, removido no PHP.
  await php.goto(phpDoc(`documents/view&id=${doc.app.id}`));
  await acaoNoPhp(php, 'Remover', 'Documento removido com sucesso.');
  await app.goto(`/app/documentos/${doc.app.id}`);
  await expect(app.getByText('Documento não encontrado.')).toBeVisible();
  await app.goto(`/app/documentos/controlados?busca=${encodeURIComponent(doc.app.titulo)}`);
  await expect(app.getByText(/^Nenhum documento controlado encontrado/)).toBeVisible();
  vigia.permitir(/404/);
  vigia.conferir();
});
