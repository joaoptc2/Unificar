// Ensaio da contingência R2 (webapp/docs/virada.md V39; migracao-total.md
// §8.12, passo 8): um navegador que usou o app no D cai no PHP depois do R2.
//
//   node r2-navegador.mjs instalar <url-base> <pasta-do-perfil>
//       no D (modo sem PHP): abre /app/ e um favorito (/app/rh/ferias) até o
//       service worker do app ficar ativo e controlando a aba
//   node r2-navegador.mjs conferir <url-base> <pasta-do-perfil>
//       depois do R2 (modo PHP com os acréscimos): o MESMO perfil abre o
//       favorito; o service worker de desregistro tem de levar a aba ao PHP
//
// Rodado de dentro de webapp/apps/web (o Playwright é resolvido de lá). O
// nome do portal do ensaio vai para 127.0.0.1 pelo próprio Chromium. A saída
// é uma linha JSON, só com estados e o caminho final (nada de conteúdo).
import { createRequire } from 'node:module';

const require = createRequire(`${process.cwd()}/`);
const { chromium } = require('@playwright/test');

const [fase, base, perfil] = process.argv.slice(2);
if (!['instalar', 'conferir'].includes(fase) || !base || !perfil) {
  console.error('uso: node r2-navegador.mjs instalar|conferir <url-base> <pasta-do-perfil>');
  process.exit(2);
}
const nome = new URL(base).hostname;
const contexto = await chromium.launchPersistentContext(perfil, {
  headless: true,
  ignoreHTTPSErrors: true,
  args: [`--host-resolver-rules=MAP ${nome} 127.0.0.1`, '--ignore-certificate-errors'],
});
const pagina = contexto.pages()[0] ?? (await contexto.newPage());
const favorito = `${base}/app/rh/ferias`;
const caminho = () => {
  try {
    return new URL(pagina.url()).pathname;
  } catch {
    return '';
  }
};
const controlada = () => pagina.evaluate(() => Boolean(navigator.serviceWorker?.controller)).catch(() => false);

try {
  if (fase === 'instalar') {
    await pagina.goto(`${base}/app/`, { waitUntil: 'load' });
    await pagina.waitForFunction(
      async () => Boolean((await navigator.serviceWorker.getRegistration('/app/'))?.active),
      null,
      { timeout: 60_000 },
    );
    await pagina.reload({ waitUntil: 'load' });
    const naRaiz = await controlada();
    await pagina.goto(favorito, { waitUntil: 'load' });
    const noFavorito = await controlada();
    console.log(JSON.stringify({ fase, controlada: naRaiz && noFavorito, caminho: caminho() }));
    process.exitCode = naRaiz && noFavorito ? 0 : 1;
  } else {
    const noPhp = async () => {
      if (caminho().startsWith('/app/')) return false;
      const html = await pagina.content().catch(() => '');
      return /name="_csrf_token"|m=auth/.test(`${pagina.url()} ${html}`);
    };
    const inicio = Date.now();
    await pagina.goto(favorito, { waitUntil: 'load' }).catch(() => undefined);
    const primeiraControlada = await controlada();
    let chegou = false;
    let tentativas = 1;
    while (Date.now() - inicio < 60_000) {
      if (await noPhp()) {
        chegou = true;
        break;
      }
      await pagina.waitForTimeout(1_000);
      // A pessoa tenta de novo pelo favorito, a cada 10 s.
      if ((Date.now() - inicio) % 10_000 < 1_000 && caminho().startsWith('/app/')) {
        tentativas++;
        await pagina.goto(favorito, { waitUntil: 'load' }).catch(() => undefined);
      }
    }
    const registros = await pagina
      .evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
      .catch(() => -1);
    console.log(
      JSON.stringify({
        fase,
        noPhp: chegou,
        caminho: caminho(),
        primeiraControlada,
        registros,
        tentativas,
        segundos: Math.round((Date.now() - inicio) / 1000),
      }),
    );
    process.exitCode = chegou ? 0 : 1;
  }
} finally {
  await contexto.close();
}
