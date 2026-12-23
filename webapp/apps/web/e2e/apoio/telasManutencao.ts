/**
 * Apoio dos e2e da Manutenção: o aviso do topo, o banco por fora da tela (ler
 * ids e conferir o que foi gravado), colar texto como a pessoa cola (Ctrl+V
 * com a área de transferência de verdade) e uma foto PNG pequena.
 */
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './banco';

export { aviso } from './telasDocumentos';

/**
 * O aviso que aparece junto da ação, dentro do cartão ou da linha (web2-02):
 * peças, assinatura em branco, link anônimo e o status aplicado na lista.
 */
export function avisoDaAcao(onde: Page | Locator, texto: string | RegExp): Locator {
  return onde.locator('.man-aviso-da-acao').filter({ hasText: texto });
}

type Pool = ReturnType<typeof abrirBanco>['pool'];

/** Roda `fn` com o banco do e2e aberto e fecha no fim. */
export async function comBanco<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const banco = abrirBanco();
  try {
    return await fn(banco.pool);
  } finally {
    await banco.encerrar();
  }
}

/** Uma linha da consulta (ou undefined). */
export async function linha<T>(sql: string, valores: unknown[]): Promise<T | undefined> {
  return comBanco(async (pool) => {
    const [linhas] = (await pool.query(sql, valores)) as unknown as [T[]];
    return linhas[0];
  });
}

/**
 * Cola `texto` no campo como a pessoa faz: põe na área de transferência e
 * tecla Ctrl+V (o navegador dispara o paste e o input de verdade).
 */
export async function colarTexto(
  contexto: BrowserContext,
  page: Page,
  campo: Locator,
  texto: string,
): Promise<void> {
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(page.url()).origin,
  });
  await page.evaluate((t) => navigator.clipboard.writeText(t), texto);
  await campo.focus();
  await page.keyboard.press('ControlOrMeta+V');
}

/** PNG 1×1 válido (a API confere o tipo real do arquivo). */
export const FOTO_PNG = {
  name: 'foto-e2e.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
};

/** Texto que não é imagem com extensão de imagem (a foto é recusada, o registro não). */
export const FOTO_FALSA = {
  name: 'nao-e-foto.png',
  mimeType: 'image/png',
  buffer: Buffer.from('isto não é uma imagem'),
};

/** Abre o módulo pelo topo (o gesto da pessoa no Início): a entrada leva ao primeiro item do menu. */
export async function abrirModulo(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('link', { name: 'Manutenção' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/.+/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
