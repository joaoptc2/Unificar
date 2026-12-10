/**
 * Regressões do ensaio do roteiro de testes (10/12/2026) que só aparecem no
 * navegador: o PHP de verdade (php -S) aberto no Chromium, com o Bootstrap e
 * os ícones servidos do node_modules do app (mesma série do CDN da produção).
 * Cada caso falha no código de antes da correção:
 *
 *  - Chat: o chat.js tinha dois métodos parseDate (o segundo, de milissegundos,
 *    sobrescrevia o que devolve Date); toda mensagem nova parava em
 *    "d.getFullYear is not a function" e NÃO era enviada. Defeito presente na
 *    produção (2c89a41, antes de c9c8ac2);
 *  - Barra do portal: com muitos módulos (o administrador vê todos), a barra
 *    passava da tela em 1366 px e o sino e o menu do nome (Administração,
 *    Sair) ficavam fora da tela;
 *  - RH, ficha do funcionário: o endereço com #tabVacinas (o "voltar" de um
 *    registro de vacina) abria na aba Dados — o script rodava antes de o
 *    Bootstrap carregar;
 *  - Minha Área no celular: o nome do hospital no topo não quebrava linha e
 *    alargava a página (rolagem para o lado em 390 px).
 *
 * Dados fictícios (prefixo dnvg_, CPF 000.000.097-33), apagados no fim.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { RAIZ, ServidorPhp } from '../apoio/servidorPhp';

// Tipos mínimos do DOM para o código que roda dentro do navegador (o tsconfig da API não tem a lib DOM).
interface ElementoDom {
  getBoundingClientRect(): { left: number; right: number; width: number };
  classList: { contains(c: string): boolean };
}
declare const document: {
  documentElement: { scrollWidth: number };
  querySelector(s: string): ElementoDom | null;
};
declare const window: { innerWidth: number };

const P = 'dnvg_';
const SENHA = 'Senha@Forte1';
const CPF = '00000009733';
const NOME_HOSPITAL = 'Hospital Fictício de Testes — AMBIENTE DE TESTES';
const NODE_MODULES_WEB = resolve(RAIZ, 'webapp/apps/web/node_modules');
const DO_CDN: [RegExp, string][] = [
  [/^\/npm\/bootstrap@5\.[^/]+\/(dist\/.+)$/, 'bootstrap'],
  [/^\/npm\/bootstrap-icons@1\.[^/]+\/(font\/.+)$/, 'bootstrap-icons'],
];
const TIPOS: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

let amb: AmbienteTeste;
let php: ServidorPhp;
let hash: string;
let pastaDados: string;
let navegador: Browser;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

/** Contexto novo com o CDN respondido do node_modules; junta os erros da página. */
async function contexto(
  opcoes: Parameters<Browser['newContext']>[0] = {},
): Promise<{ ctx: BrowserContext; page: Page; erros: string[] }> {
  const ctx = await navegador.newContext({
    locale: 'pt-BR',
    viewport: { width: 1366, height: 768 },
    ...opcoes,
  });
  await ctx.route('https://cdn.jsdelivr.net/**', async (rota) => {
    const caminho = new URL(rota.request().url()).pathname;
    for (const [re, pacote] of DO_CDN) {
      const m = re.exec(caminho);
      if (!m) continue;
      const arquivo = join(NODE_MODULES_WEB, pacote, m[1]!);
      try {
        await rota.fulfill({
          body: await readFile(arquivo),
          contentType: TIPOS[extname(arquivo)] ?? 'application/octet-stream',
        });
      } catch {
        await rota.fulfill({ status: 404, body: '' });
      }
      return;
    }
    await rota.fulfill({ status: 404, body: '' });
  });
  await ctx.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (r) =>
    r.fulfill({ status: 200, body: '', contentType: 'text/css' }),
  );
  const page = await ctx.newPage();
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  return { ctx, page, erros };
}

async function entrar(page: Page, login: string): Promise<void> {
  await page.goto(`${php.url}/index.php?m=auth&a=login`);
  await page.locator('input[name="login"]').fill(login);
  await page.locator('input[name="password"]').fill(SENHA);
  await Promise.all([page.waitForURL(/index\.php/), page.locator('form[action*="do_login"] button').click()]);
}

async function conta(nome: string, grants: Record<string, string[]>, admin = false): Promise<number> {
  const id = await criarUsuario(amb.deps.banco.db, {
    username: `${P}${nome}`,
    hash,
    admin,
    nome: `${P}Pessoa ${nome}`,
  });
  for (const [m, k] of Object.entries(grants)) await conceder(amb.deps.banco.db, 'user', id, m, k);
  return id;
}

async function limpar(): Promise<void> {
  await consulta(
    sql`DELETE m FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE u.username LIKE ${`${P}%`}`,
  );
  await consulta(
    sql`DELETE p FROM rh_user_profile p JOIN rh_employees e ON e.id = p.employee_id WHERE e.cpf = ${CPF}`,
  );
  await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF}`);
  await consulta(sql`DELETE FROM settings WHERE setting_key = 'brand.name'`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limpar();
  [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-ensaio-nav-'));
  mkdirSync(join(pastaDados, 'logs'));
  mkdirSync(join(pastaDados, 'cache'));
  writeFileSync(
    join(pastaDados, 'config.php'),
    `<?php
$c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
$c['paths']['storage'] = ${JSON.stringify(pastaDados)};
return $c;
`,
  );
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {
    UNIFICAR_CONFIG: join(pastaDados, 'config.php'),
  });
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 60_000);

afterAll(async () => {
  await navegador?.close();
  await php?.parar();
  if (pastaDados) rmSync(pastaDados, { recursive: true, force: true });
  if (amb) {
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Chat: enviar mensagem pela tela', () => {
  it('a mensagem digitada sai, aparece na conversa e fica gravada (antes: erro no console e nada enviado)', async () => {
    const id = await conta('chat', { chat: ['chat.view', 'chat.create', 'channels.view'] });
    const { ctx, page, erros } = await contexto();
    await entrar(page, `${P}chat`);
    await page.goto(`${php.url}/index.php?m=chat`);
    const campo = page.locator('#messageInput');
    await campo.waitFor();
    const texto = `Mensagem fictícia do ensaio ${Date.now()}`;
    const resposta = page
      .waitForResponse((r) => /sendMessage/.test(r.url()), { timeout: 8000 })
      .catch(() => null);
    await campo.fill(texto);
    await campo.press('Enter');
    const r = await resposta;
    expect(erros).toEqual([]); // antes: "d.getFullYear is not a function"
    expect(r?.status()).toBe(200);
    await expect.poll(() => page.locator('#messagesList').innerText(), { timeout: 5000 }).toContain(texto);
    const gravadas = await consulta(sql`SELECT content FROM chat_messages WHERE user_id = ${id}`);
    expect(gravadas.map((l) => l.content)).toContain(texto);
    await ctx.close();
  });
});

describe('Barra do portal com todos os módulos', () => {
  for (const largura of [1366, 1440, 1600]) {
    it(`em ${largura} px o sino e o menu do nome ficam dentro da tela`, async () => {
      await conta(`admbarra${largura}`, {}, true);
      const { ctx, page } = await contexto({ viewport: { width: largura, height: 800 } });
      await entrar(page, `${P}admbarra${largura}`);
      await page.goto(`${php.url}/index.php`);
      const medidas = await page.evaluate(() => {
        const r = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
        return {
          menu: r('.portal-topbar a.dropdown-toggle[data-bs-toggle="dropdown"]'),
          sino: r('.portal-topbar .bi-bell'),
          pagina: document.documentElement.scrollWidth,
          tela: window.innerWidth,
        };
      });
      expect(medidas.menu).not.toBeNull();
      expect(medidas.menu!.right).toBeLessThanOrEqual(medidas.tela); // antes: passava da tela
      expect(medidas.sino!.right).toBeLessThanOrEqual(medidas.tela);
      expect(medidas.pagina).toBeLessThanOrEqual(medidas.tela);
      await ctx.close();
    });
  }
});

describe('RH, ficha do funcionário: aba pelo endereço', () => {
  it('#tabVacinas abre a aba Vacinas (antes: abria em Dados)', async () => {
    await conta('rhficha', { rh: ['employees.view', 'vaccines.view'] });
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}Funcionária Ficha`}, ${CPF}, '1990-05-17', 'F', '2026-12-01', 'ativo')`);
    const [{ id }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [
      { id: number },
    ];
    const { ctx, page } = await contexto();
    await entrar(page, `${P}rhficha`);
    await page.goto(`${php.url}/index.php?m=rh&page=employees&action=show&id=${id}#tabVacinas`);
    await page.waitForLoadState('load');
    await expect
      .poll(() =>
        page
          .locator('#tabVacinas')
          .evaluate((e) => (e as unknown as ElementoDom).classList.contains('active')),
      )
      .toBe(true);
    expect(
      await page
        .locator('a[href="#tabVacinas"]')
        .evaluate((e) => (e as unknown as ElementoDom).classList.contains('active')),
    ).toBe(true);
    await ctx.close();
  });
});

describe('Minha Área no celular', () => {
  it('nome comprido do hospital não alarga a página em 390 px', async () => {
    await consulta(sql`INSERT INTO settings (setting_key, setting_value) VALUES ('brand.name', ${NOME_HOSPITAL})
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
    const conta_ = await conta('minha', { rh: ['my.view'] });
    const [{ id: emp }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta_}, ${emp})`);
    const { ctx, page } = await contexto({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await entrar(page, `${P}minha`);
    await page.goto(`${php.url}/index.php?m=rh&page=my`);
    expect(await page.locator('.navbar-brand').innerText()).toContain('AMBIENTE DE TESTES');
    const m = await page.evaluate(() => ({
      pagina: document.documentElement.scrollWidth,
      tela: window.innerWidth,
      marca: document.querySelector('.navbar-brand')!.getBoundingClientRect().right,
    }));
    expect(m.tela).toBe(390);
    expect(m.pagina).toBeLessThanOrEqual(390); // antes: 446
    expect(m.marca).toBeLessThanOrEqual(390);
    await ctx.close();
  });
});
