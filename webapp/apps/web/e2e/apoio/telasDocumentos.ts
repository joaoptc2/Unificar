/**
 * Gestos repetidos nos e2e de Documentos: criar um documento pela API (o
 * mesmo multipart que a tela manda), o aviso do topo e o seletor de setor.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { ArquivoDeTeste } from './documentos';

/** Cria um documento pela API com a sessão da página (multipart, como o formulário). */
export async function criarDocumento(
  page: Page,
  campos: Record<string, string>,
  arquivo?: ArquivoDeTeste,
): Promise<number> {
  const me = await page.request.get('/app/api/auth/me');
  const { csrf } = (await me.json()) as { csrf: string };
  const padrao: Record<string, string> = {
    controlado: '1',
    categoria: 'POPs',
    revisaoMeses: '12',
    avisoDias: '30',
    confidencialidade: 'internal',
    status: 'approved',
    origem: arquivo ? 'upload' : 'editor',
    fonte: 'Arial',
    tamanho: '11pt',
    conteudoHtml: arquivo ? '' : '<p>Texto fictício do e2e.</p>',
  };
  const r = await page.request.post('/app/api/documentos/documentos', {
    headers: { 'x-csrf-token': csrf, origin: new URL(page.url()).origin },
    multipart: { ...padrao, ...campos, ...(arquivo ? { arquivo } : {}) },
  });
  expect(r.status(), await r.text()).toBe(200);
  return ((await r.json()) as { id: number }).id;
}

/** O aviso (flash) do topo com o texto. */
export function aviso(page: Page, texto: string | RegExp): Locator {
  return page.locator('.portal-avisos .alert').filter({ hasText: texto });
}

/** Escolhe o setor em foco no seletor do topo (aplica ao escolher). */
export async function focarSetor(page: Page, rotulo: string): Promise<void> {
  const seletor = page.getByLabel('Setor em foco:');
  const resposta = page.waitForResponse(
    (r) => r.url().endsWith('/api/documentos/setor-em-foco') && r.request().method() === 'PUT',
  );
  await seletor.selectOption({ label: rotulo });
  await resposta;
}

/** As linhas da tabela da lista: o título de cada documento (depois de a lista, ou o vazio, aparecer). */
export async function titulosDaLista(page: Page): Promise<string[]> {
  await page
    .locator('table.tabela-empilhada tbody tr')
    .or(page.getByText(/^Nenhum documento (não )?controlado encontrado/))
    .first()
    .waitFor();
  return page
    .locator('table.tabela-empilhada tbody tr td[data-rotulo="Documento"] a.fw-semibold')
    .allInnerTexts();
}

/** Texto como expressão regular literal (títulos com parênteses). */
export function literal(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Aplica os filtros da lista pelo formulário (o "Filtrar" do PHP). */
export async function filtrar(
  page: Page,
  f: { validade?: string; status?: string; categoria?: string; busca?: string },
): Promise<void> {
  if (f.validade !== undefined)
    await page.getByLabel('Validade', { exact: true }).selectOption({ label: f.validade });
  if (f.status !== undefined)
    await page.getByLabel('Status', { exact: true }).selectOption({ label: f.status });
  if (f.categoria !== undefined)
    await page.getByLabel('Categoria', { exact: true }).selectOption({ label: f.categoria });
  if (f.busca !== undefined) await page.getByLabel('Buscar', { exact: true }).fill(f.busca);
  await page.getByRole('button', { name: 'Filtrar' }).click();
}
