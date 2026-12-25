/**
 * Apoio dos testes de tela: entrar com uma conta do e2e, vigiar o console
 * (nenhum erro, nenhuma recusa de CSP), interceptar a impressão e chamar a
 * API com o token CSRF da sessão — para provar que a ação escondida na tela
 * também é recusada pelo servidor.
 */
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { CONTAS, SENHA, type NomeConta } from './contas';

export async function entrar(page: Page, conta: NomeConta): Promise<void> {
  await page.goto('/app/entrar');
  const usuario = page.getByLabel('CPF, e-mail ou usuário');
  // A tela de entrada pode se redesenhar logo depois de abrir e apagar o que
  // foi digitado ("Informe usuário e senha.", a instabilidade anotada no §29.5
  // de docs/porte-rh.md): confere o campo antes de enviar e tenta de novo.
  await expect(async () => {
    if (!/\/app\/entrar/.test(page.url())) return;
    await usuario.fill(CONTAS[conta].usuario);
    await page.getByLabel('Senha').fill(SENHA);
    await expect(usuario).toHaveValue(CONTAS[conta].usuario, { timeout: 1_000 });
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/app\/?$/, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/app\/?$/);
}

export interface Vigia {
  /** Erros de console e de página (exceto os que `permitir` aceita). */
  erros: string[];
  /** Aceita erros de console que casem com o padrão (ex.: o 404 esperado de um link público fechado). */
  permitir(padrao: RegExp): void;
  conferir(): void;
}

/**
 * Junta erros de console, exceções de página e recusas de CSP de todas as
 * abas e quadros do contexto. Recusa de CSP nunca é permitida.
 */
export function vigiar(alvo: Page | BrowserContext): Vigia {
  const erros: string[] = [];
  const csp: string[] = [];
  const permitidos: RegExp[] = [];
  const ouvir = (page: Page) => {
    page.on('console', (m) => {
      if (m.type() !== 'error' && !/Content Security Policy|Refused to/i.test(m.text())) return;
      if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text());
      else erros.push(`${m.text()} @ ${m.location().url}`);
    });
    page.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`));
  };
  if ('pages' in alvo) {
    alvo.pages().forEach(ouvir);
    alvo.on('page', ouvir);
  } else {
    ouvir(alvo);
  }
  // A violação que a página captura (o eval num try/catch) não chega ao
  // console sozinha (web2-06): o evento securitypolicyviolation a escreve lá.
  void alvo
    .addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        console.error(
          `Content Security Policy (securitypolicyviolation): ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
        );
      });
    })
    .catch(() => undefined);
  return {
    erros,
    permitir: (p) => permitidos.push(p),
    conferir() {
      expect(csp, 'recusas de CSP').toEqual([]);
      expect(
        erros.filter((e) => !permitidos.some((p) => p.test(e))),
        'erros de console',
      ).toEqual([]);
    },
  };
}

/**
 * Troca o window.print de toda página e quadro do contexto por um contador
 * no topo (o iframe do papel é da mesma origem): a impressão automática e o
 * botão "Salvar em PDF / Imprimir" ficam verificáveis sem abrir o diálogo.
 */
export async function interceptarImpressao(contexto: BrowserContext): Promise<void> {
  await contexto.addInitScript(() => {
    window.print = function () {
      const topo = window.top as unknown as { __impressoes?: string[] };
      (topo.__impressoes ??= []).push(window.location.pathname);
    };
  });
}

export async function impressoes(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __impressoes?: string[] }).__impressoes ?? []);
}

/** Chamada à API com a sessão da página e o token CSRF do /me — como a tela faria. */
export async function chamarApi(
  page: Page,
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE',
  caminho: string,
  corpo?: unknown,
): Promise<{ status: number; json: unknown }> {
  const me = await page.request.get('/app/api/auth/me');
  const { csrf } = (await me.json()) as { csrf: string };
  const r = await page.request.fetch(`/app/api${caminho}`, {
    method: metodo,
    headers: { 'x-csrf-token': csrf, origin: new URL(page.url()).origin },
    ...(corpo === undefined ? {} : { data: corpo }),
  });
  return { status: r.status(), json: await r.json().catch(() => null) };
}

/** A página não rola de lado (largura de celular). */
export async function semRolagemHorizontal(page: Page): Promise<void> {
  const { largura, visivel } = await page.evaluate(() => ({
    largura: document.documentElement.scrollWidth,
    visivel: document.documentElement.clientWidth,
  }));
  expect(largura, 'rolagem horizontal da página').toBeLessThanOrEqual(visivel);
}

/** Título único por execução (o preparar.ts apaga os "E2E " da execução anterior). */
export function unico(prefixo: string): string {
  return `E2E ${prefixo} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
