// Apoio de tests/ambiente/testar.php: abre e salva documentos no navegador
// (Chromium do Playwright do webapp), sem mexer em nada, como um testador.
//
//   node tests/ambiente/navegador.mjs <base-url> '<pedido JSON>'
//
// Pedido: { "login": "...", "senha": "...", "alvos": [{"modulo": "intranet"|"documentos", "id": 1, "vezes": 2}],
//           "novo_intranet": true }
// Saída (uma linha JSON): { "resultados": [{modulo, id, abertura, quill, fonte, tamanho, aviso}],
//   "novo": {quill, fonte, tamanho} | null, "erros_da_pagina": [...] }
// Sai 3 (com {"erro": ...}) quando o Playwright ou o Quill do webapp não estão instalados.
//
// O editor do PHP carrega o Quill 2.0.3 do CDN; aqui ele vem do node_modules
// do webapp (a mesma versão), e qualquer outro endereço de fora responde
// vazio: o teste não depende de internet nem manda nada para fora.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// O comando que instala o que falta, numa máquina nova da TI (o --offline só
// serve onde o pnpm já tem os pacotes guardados). Vai no começo da mensagem:
// o erro do Playwright é longo e a dica dele ("npx playwright install")
// ficava depois do corte.
const INSTALAR = 'cd webapp && pnpm install --frozen-lockfile && pnpm --filter @unificar/web exec playwright install chromium';
const sair = (erro) => {
  console.log(JSON.stringify({ erro }));
  process.exit(3);
};
let chromium;
let quillDist;
try {
  const require = createRequire(join(RAIZ, 'webapp', 'apps', 'web', 'package.json'));
  ({ chromium } = require('@playwright/test'));
  quillDist = join(dirname(require.resolve('quill/package.json')), 'dist');
} catch (e) {
  sair('Playwright ou Quill do webapp não encontrados. Rode: ' + INSTALAR + ' — detalhe: ' + String(e).split('\n')[0].slice(0, 200));
}
if (!existsSync(join(quillDist, 'quill.js'))) {
  sair('quill.js não encontrado em ' + quillDist);
}

const [base, pedidoTxt] = process.argv.slice(2);
const pedido = JSON.parse(pedidoTxt || '{}');
let browser;
try {
  browser = await chromium.launch();
} catch (e) {
  const msg = String(e);
  const faltaNavegador = /Executable doesn't exist|playwright install/i.test(msg);
  sair('Chromium do Playwright não abriu'
    + (faltaNavegador ? ' (o navegador do Playwright não está instalado nesta máquina). Rode: ' + INSTALAR : '')
    + ' — detalhe: ' + msg.split('\n')[0].slice(0, 200));
}
const page = await browser.newPage();
const errosDaPagina = [];
page.on('pageerror', (e) => errosDaPagina.push(String(e).slice(0, 200)));
await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => {
  const m = route.request().url().match(/\/npm\/quill@2\.0\.3\/dist\/([\w.]+)$/);
  const arq = m ? join(quillDist, m[1]) : null;
  if (arq && existsSync(arq)) {
    return route.fulfill({ status: 200, body: readFileSync(arq), contentType: arq.endsWith('.js') ? 'application/javascript' : 'text/css' });
  }
  return route.fulfill({ status: 204, body: '' });
});

const estado = () => page.evaluate(() => ({
  quill: typeof window.Quill !== 'undefined' && !!document.querySelector('.ql-editor'),
  fonte: document.getElementById('fontSelect')?.value ?? null,
  tamanho: document.getElementById('sizeSelect')?.value ?? null,
}));

await page.goto(base + '/index.php?m=auth&a=login');
await page.fill('input[name=login]', pedido.login);
await page.fill('input[name=password]', pedido.senha);
await Promise.all([page.waitForLoadState('load'), page.locator('form button').first().click()]);

const resultados = [];
for (const alvo of pedido.alvos || []) {
  for (let i = 1; i <= (alvo.vezes || 1); i++) {
    const url = alvo.modulo === 'intranet'
      ? `${base}/index.php?m=intranet&page=editor&id=${alvo.id}`
      : `${base}/index.php?m=documentos&url=documents/edit&id=${alvo.id}`;
    await page.goto(url);
    await page.waitForFunction(() => !!document.querySelector('.ql-editor'), null, { timeout: 15000 }).catch(() => {});
    const e = await estado();
    await Promise.all([page.waitForLoadState('load'), page.locator('#docForm button[type=submit], #docForm button.btn-primary').last().click()]);
    const aviso = ((await page.locator('.alert').first().textContent().catch(() => '')) || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    resultados.push({ modulo: alvo.modulo, id: alvo.id, abertura: i, ...e, aviso });
  }
}

let novo = null;
if (pedido.novo_intranet) {
  await page.goto(`${base}/index.php?m=intranet&page=editor`);
  await page.waitForFunction(() => !!document.querySelector('.ql-editor'), null, { timeout: 15000 }).catch(() => {});
  novo = await estado();
}

console.log(JSON.stringify({ resultados, novo, erros_da_pagina: errosDaPagina }));
await browser.close();
