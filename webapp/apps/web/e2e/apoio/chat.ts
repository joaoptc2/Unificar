/**
 * Apoio dos e2e da Comunicação (docs/porte-chat.md, §13): limpar o que um
 * e2e anterior deixou (canais "e2e-", conversas diretas e mensagens das
 * contas do chat, categorias "E2E ", emojis "e2e_", a janela de exclusão e
 * os avisos do chat dessas contas), entrar com uma conta numa página nova e
 * as ações da pessoa na tela do chat.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import type { abrirBanco } from './banco';
import { CONTAS, type NomeConta } from './contas';
import { EXTERNO } from './externo';
import { chamarApi, entrar } from './telas';
import { UPLOADS_E2E } from './uploads';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const CONTAS_DO_CHAT: NomeConta[] = ['chatAna', 'chatBia', 'chatMod', 'chatLeitor', 'chatConsulta'];

async function idsDe(pool: Pool, contas: NomeConta[]): Promise<number[]> {
  const [linhas] = (await pool.query('SELECT id FROM users WHERE username IN (?)', [
    contas.map((c) => CONTAS[c].usuario),
  ])) as unknown as [{ id: number }[]];
  return linhas.map((l) => l.id);
}

export async function idDe(pool: Pool, conta: NomeConta): Promise<number> {
  const [id] = await idsDe(pool, [conta]);
  if (!id) throw new Error(`A conta ${conta} não existe no banco do e2e.`);
  return id;
}

export async function limparChat(pool: Pool): Promise<void> {
  const ids = await idsDe(pool, CONTAS_DO_CHAT);
  const todos = [...ids, ...(await idsDe(pool, ['admin']))];
  await pool.query("DELETE FROM chat_channels WHERE name LIKE 'e2e-%'");
  if (ids.length > 0) {
    await pool.query(
      `DELETE c FROM chat_channels c
        WHERE c.type = 'direct'
          AND EXISTS (SELECT 1 FROM chat_channel_members m WHERE m.channel_id = c.id AND m.user_id IN (?))`,
      [ids],
    );
  }
  if (todos.length > 0) {
    await pool.query('DELETE FROM chat_messages WHERE user_id IN (?)', [todos]);
    await pool.query("DELETE FROM notifications WHERE module = 'chat' AND user_id IN (?)", [todos]);
    await pool.query('DELETE FROM chat_presence WHERE user_id IN (?)', [todos]);
    await pool.query('DELETE FROM chat_channel_favorites WHERE user_id IN (?)', [todos]);
  }
  await pool.query("DELETE FROM chat_custom_emojis WHERE name LIKE 'e2e\\_%'");
  await pool.query("DELETE FROM chat_channel_categories WHERE name LIKE 'E2E %'");
  await pool.query(
    "DELETE FROM settings WHERE setting_key IN ('chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')",
  );
  await pool.query("UPDATE modules SET active = 1 WHERE slug = 'chat'");
}

/**
 * Uma página nova (contexto próprio) com a conta já dentro e os confirm()
 * aceitos. Sem service worker por padrão: o route do Playwright não vê os
 * pedidos que um service worker atende (os emojis de /uploads); o teste do
 * service worker pede `serviceWorker: true`.
 */
export async function abrirComo(
  browser: Browser,
  conta: NomeConta,
  opcoes: { largura?: number; altura?: number; serviceWorker?: boolean } = {},
): Promise<{ page: Page; contexto: BrowserContext }> {
  const contexto = await browser.newContext({
    viewport: { width: opcoes.largura ?? 1280, height: opcoes.altura ?? 800 },
    deviceScaleFactor: 1,
    serviceWorkers: opcoes.serviceWorker ? 'allow' : 'block',
  });
  if (!opcoes.serviceWorker && !EXTERNO) await servirUploadsDoChat(contexto);
  const page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  await entrar(page, conta);
  return { page, contexto };
}

/**
 * Em produção o Nginx serve /uploads (os emojis personalizados são
 * públicos); no e2e quem responde é a pasta de uploads do e2e — só a pasta
 * dos emojis: os anexos (uploads/chat/attachments) continuam sem caminho
 * direto, como o Nginx nega.
 */
export async function servirUploadsDoChat(contexto: BrowserContext): Promise<void> {
  await contexto.route(/\/uploads\/chat\/(emojis|avatars)\/[A-Za-z0-9_.-]+$/, async (rota) => {
    const caminho = new URL(rota.request().url()).pathname.replace(/^\/uploads\//, '');
    try {
      await rota.fulfill({ body: readFileSync(join(UPLOADS_E2E, caminho)), contentType: 'image/png' });
    } catch {
      await rota.fulfill({ status: 404, body: '' });
    }
  });
}

/** Cria um canal pela API, com a sessão da página. */
export async function criarCanal(
  page: Page,
  nome: string,
  corpo: { tipo?: 'public' | 'private'; descricao?: string; membros?: number[] } = {},
): Promise<number> {
  const r = await chamarApi(page, 'POST', '/chat/canais', { nome, ...corpo });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

/** Sufixo único por execução para os nomes dos canais "e2e-". */
export function sufixo(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function compositor(page: Page) {
  return page.locator('#messageForm textarea');
}

/** Digita e envia com Enter, como a pessoa. */
export async function enviar(page: Page, texto: string): Promise<void> {
  const caixa = compositor(page);
  await caixa.click();
  await caixa.pressSequentially(texto);
  await caixa.press('Enter');
}

/** A mensagem (não a de sistema) que tem o texto. */
export function mensagem(page: Page, texto: string) {
  return page.locator('.message').filter({ hasText: texto });
}

/**
 * As ações da mensagem aparecem ao passar o mouse (ou com o foco dentro); a
 * primeira mensagem com o texto (uma citação repete o trecho).
 */
export async function acaoDaMensagem(page: Page, texto: string, acao: string): Promise<void> {
  const m = mensagem(page, texto).first();
  await m.hover();
  await m.getByRole('button', { name: acao, exact: true }).click();
}

/** Abre o canal pelo nome na lista da esquerda. */
export async function abrirCanal(page: Page, nome: string): Promise<void> {
  await page
    .locator('#chatSidebar')
    .getByRole('link', { name: new RegExp(nome) })
    .first()
    .click();
  await expect(page.locator('.channel-title')).toContainText(nome);
}

/** Um PNG de 8×8 válido (o mesmo do e2e dos layouts). */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);

/** O aviso de canto do chat (comum.tsx, AvisoDoChat). */
export function avisoDoChat(page: Page) {
  return page.locator('[data-teste="aviso-do-chat"]');
}

/** Espera a imagem carregar de verdade (sob a CSP). */
export async function imagemCarregada(img: Locator): Promise<void> {
  await expect
    .poll(() => img.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0)), {
      message: 'imagem carregada',
    })
    .toBeGreaterThan(0);
}
