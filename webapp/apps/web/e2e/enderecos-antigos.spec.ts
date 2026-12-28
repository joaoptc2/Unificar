/**
 * Endereços antigos do PHP depois da virada (etapa 11; webapp/docs/virada.md
 * V28; migracao-total.md §7.5 e §7.3): cada padrão do gabarito do tradutor
 * completo (apps/api/test/diferencial/gabaritos/enderecos-antigos.json),
 * com os valores fictícios do gabarito, passa pela rota pública do tradutor
 * e leva ao destino esperado; cada destino abre a tela do app sem erro
 * (logado); deslogado, o endereço antigo vai à entrada e volta ao destino.
 * Mais os casos de verdade: um link de notificação gravado no formato antigo
 * aberto pela tela de notificações, um link de e-mail tirado da fila, o QR de
 * um equipamento (o código de 12 dígitos) e as páginas públicas da OS.
 *
 * Sem o Nginx (o e2e de sempre), o pedido vai direto à rota que o Nginx sem
 * PHP chama para `/index.php?...` (/app/api/publico/endereco-antigo); contra
 * o ensaio no modo sem PHP (E2E_SEM_PHP=1), vai a `/index.php?...` de
 * verdade, pelo Nginx do ensaio.
 */
import { expect, test, type Page } from '@playwright/test';
import { consultaDoPadrao, lerGabarito } from '../../api/test/diferencial/gabaritos/enderecos';
import { ESPERADOS } from '../../api/test/diferencial/gabaritos/enderecos-esperados';
import { abrirBanco } from './apoio/banco';
import { CONTAS, SENHA, type NomeConta } from './apoio/contas';
import { SEM_PHP } from './apoio/externo';
import { CODIGOS, MAN, TOKENS, idDoEquipamento } from './apoio/manutencao';
import { idDoPop, limparNucleo, linkAntigoDoDocumento, MARCA, notificarPeloNucleo } from './apoio/nucleo';
import { entrar } from './apoio/telas';

const banco = abrirBanco();
const ENTRADA = SEM_PHP ? '/index.php' : '/app/api/publico/endereco-antigo';
const padroes = Object.keys(lerGabarito().padroes);
const comDestino = padroes.filter((p) => /^~?\//.test(ESPERADOS[p] ?? ''));
const AVISO = 'aviso=endereco-antigo';

/** O Location esperado de um padrão com destino (a tela mais próxima leva o aviso). */
function localEsperado(padrao: string): string {
  const e = ESPERADOS[padrao]!;
  if (!e.startsWith('~')) return e;
  const caminho = e.slice(1);
  const i = caminho.indexOf('#');
  const sem = i >= 0 ? caminho.slice(0, i) : caminho;
  return `${sem}${sem.includes('?') ? '&' : '?'}${AVISO}${i >= 0 ? caminho.slice(i) : ''}`;
}

/**
 * Pelo Nginx sem PHP (o ensaio), a query que casa com o desvio do canal de
 * denúncias ($unificar_denuncia do unificar.conf) nem chega ao tradutor: o
 * Nginx responde sozinho, para a tela nova do canal e sem a query (V29).
 */
const DESVIO_DO_CANAL = /complaint|denuncia|%(?:4[1-9a-f]|5[0-9af]|6[1-9a-f]|7[0-9a])/i;
function localDoCanal(consulta: string): string | null {
  if (!SEM_PHP || !DESVIO_DO_CANAL.test(consulta)) return null;
  return /track/i.test(consulta) ? '/app/canal/acompanhar' : '/app/canal/denuncia';
}

const ERRO_DA_TELA = 'Não foi possível abrir esta tela';
/** As páginas "desconhecida" dos módulos (rota que o app não tem). */
const PAGINA_DESCONHECIDA = /Página não encontrada (?:no|na|neste|nesta|em)\b/;

/** A tela abriu: dentro de /app/, não na entrada, sem a tela de erro, sem exceção na página. */
async function conferirTela(page: Page, rotulo: string, destino: string, excecoes: string[]): Promise<void> {
  await page.waitForLoadState('load');
  await expect
    .poll(() => page.evaluate(() => document.querySelector('#raiz')?.childElementCount ?? 0), {
      message: rotulo,
    })
    .toBeGreaterThan(0);
  await page.waitForTimeout(250);
  const url = new URL(page.url());
  expect(url.pathname, rotulo).toMatch(/^\/app(?:\/|$)/);
  // A entrada só vale quando o destino é ela (m=auth&a=login): fora disso, a sessão se perdeu.
  if (!destino.startsWith('/app/entrar')) {
    expect(url.pathname, `${rotulo}: caiu na entrada (sessão perdida?)`).not.toMatch(/^\/app\/entrar/);
  }
  const corpo = await page.locator('body').innerText();
  expect(corpo, `${rotulo}: a tela de erro`).not.toContain(ERRO_DA_TELA);
  expect(corpo, `${rotulo}: rota que o app não tem`).not.toMatch(PAGINA_DESCONHECIDA);
  expect(excecoes, rotulo).toEqual([]);
}

async function entrarNaTela(page: Page, conta: NomeConta): Promise<void> {
  await page.getByLabel('CPF, e-mail ou usuário', { exact: true }).fill(CONTAS[conta].usuario);
  await page.getByLabel('Senha', { exact: true }).fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test.afterAll(async () => {
  await banco.pool.query("DELETE FROM mail_queue WHERE to_email = 'enderecos-antigos@example.com'");
  await limparNucleo(banco.pool);
  await banco.encerrar();
});

test('cada padrão do gabarito: o redirecionamento leva ao destino esperado, sempre dentro de /app/', async ({
  request,
}) => {
  const divergentes: string[] = [];
  let destinos = 0;
  for (const p of padroes) {
    const r = await request.get(`${ENTRADA}?${consultaDoPadrao(p)}`, { maxRedirects: 0 });
    const local = r.headers()['location'] ?? '';
    const esperado = ESPERADOS[p] ?? '';
    const canal = localDoCanal(consultaDoPadrao(p));
    if (canal !== null) {
      // O "return" do Nginx sai absoluto (absolute_redirect), sem a query.
      if (r.status() !== 302 || local.replace(/^https?:\/\/[^/]+/, '') !== canal) {
        divergentes.push(`${p}: ${r.status()} ${local}`);
      } else if (/^~?\//.test(esperado)) destinos++;
    } else if (/^~?\//.test(esperado)) {
      if (r.status() !== 302 || local !== localEsperado(p)) divergentes.push(`${p}: ${r.status()} ${local}`);
      else destinos++;
    } else if (r.status() === 401) {
      // O chat.js antigo (CH46): JSON, sem Location.
      if (local !== '' || !(await r.text()).includes('"success":false'))
        divergentes.push(`${p}: 401 ${local}`);
    } else if (
      r.status() !== 302 ||
      !/^\/app\/(?:endereco-mudou|css-livre\.css|manifest\.webmanifest)$/.test(local)
    ) {
      divergentes.push(`${p}: ${r.status()} ${local}`);
    }
    expect(r.headers()['cache-control'] ?? '', p).toContain('no-store');
  }
  console.info(
    `Endereços antigos: ${padroes.length} padrões do gabarito, ${destinos} com destino conferido.`,
  );
  expect(divergentes).toEqual([]);
  expect(destinos).toBe(comDestino.length);
});

test('cada destino do gabarito abre a tela do app sem erro (logado)', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const excecoes: string[] = [];
  page.on('pageerror', (e) => excecoes.push(e.message));
  // As telas de impressão chamam window.print(): aqui ele não abre nada.
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await entrar(page, 'admin');
  // Um destino por tela: os padrões que levam ao mesmo endereço abrem uma vez.
  const porDestino = new Map<string, string>();
  for (const p of comDestino) if (!porDestino.has(localEsperado(p))) porDestino.set(localEsperado(p), p);
  let abertos = 0;
  for (const [destino, p] of porDestino) {
    excecoes.length = 0;
    // Destino na API (os dados de um indicador, que o PHP servia pelo index.php): não é
    // tela; com a sessão, responde sem erro de servidor.
    if (destino.startsWith('/app/api/')) {
      const r = await page.request.get(destino);
      expect(r.status(), `${p} → ${destino}`).toBeLessThan(500);
      abertos++;
      continue;
    }
    try {
      // O navegador segue o 302 da rota do tradutor.
      await page.goto(`${ENTRADA}?${consultaDoPadrao(p)}`, { waitUntil: 'commit' });
    } catch (e) {
      // Um destino que baixa um arquivo (CSV, PDF) não fica numa tela: conta como aberto.
      if (/Download is starting|net::ERR_ABORTED/.test(String(e))) {
        abertos++;
        continue;
      }
      throw e;
    }
    await conferirTela(page, `${p} → ${destino}`, destino, excecoes);
    abertos++;
  }
  console.info(`Telas abertas: ${abertos} destinos distintos, de ${comDestino.length} padrões com destino.`);
  expect(abertos).toBe(porDestino.size);
});

test('deslogado: o endereço antigo (o QR de 12 dígitos de um equipamento) vai à entrada e volta ao destino', async ({
  page,
}) => {
  const excecoes: string[] = [];
  page.on('pageerror', (e) => excecoes.push(e.message));
  await page.goto(`${ENTRADA}?m=manutencao&page=equipment&action=lookup&code=${CODIGOS.gerador}`);
  await expect(page).toHaveURL(/\/app\/entrar\?volta=/);
  await entrarNaTela(page, 'manVisualizador');
  const gerador = await idDoEquipamento(banco.pool, MAN.equipamentos.gerador);
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/equipamentos/${gerador}$`));
  await expect(page.getByRole('heading', { name: MAN.equipamentos.gerador })).toBeVisible();
  expect(excecoes).toEqual([]);
});

test('as páginas públicas da OS pelo endereço antigo, sem sessão: abrir chamado e rastrear', async ({
  page,
}) => {
  await page.goto(`${ENTRADA}?m=manutencao&page=anonymous-os&token=${TOKENS.local}`);
  await expect(page).toHaveURL(new RegExp(`/app/publico/manutencao/os\\?token=${TOKENS.local}$`));
  await expect(page.locator('body')).not.toContainText(ERRO_DA_TELA);
  await page.goto(`${ENTRADA}?m=manutencao&page=qr-scan&token=${TOKENS.local}`);
  await expect(page.getByRole('heading', { name: MAN.locais.ativo })).toBeVisible();
  await page.goto(`${ENTRADA}?m=manutencao&page=track-os&token=${TOKENS.rastreio}`);
  await expect(page).toHaveURL(new RegExp(`/app/publico/manutencao/rastrear\\?token=${TOKENS.rastreio}$`));
  await expect(page.getByText('OS OS-E2E-0005')).toBeVisible();
});

test('o link de uma notificação gravada no formato antigo, aberto pela tela de notificações', async ({
  page,
}) => {
  const pop = await idDoPop(banco.pool);
  await notificarPeloNucleo(banco, 'admin', {
    modulo: 'documentos',
    tipo: 'info',
    titulo: 'Endereço antigo no sino',
    link: linkAntigoDoDocumento(pop),
  });
  await entrar(page, 'admin');
  await page.goto('/app/notificacoes');
  await page
    .locator('[data-teste="lista-de-notificacoes"] > .list-group-item')
    .filter({ hasText: `Endereço antigo no sino ${MARCA}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
});

test('o link de um e-mail tirado da fila (absoluto, no formato do PHP) abre a tela do documento', async ({
  page,
  baseURL,
}) => {
  const pop = await idDoPop(banco.pool);
  const origem = new URL(baseURL!).origin;
  // O corpo como a rotina de vencimento grava (o link absoluto pelo APP_URL, com &amp;).
  const corpo = `<p>Documento vencendo.</p><p><a href="${origem}/${linkAntigoDoDocumento(pop).replace(/&/g, '&amp;')}">Abrir</a></p>`;
  await banco.pool.query(
    `INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts)
     VALUES ('enderecos-antigos@example.com', 'Endereço antigo', ?, 'documentos', 'failed', 5)`,
    [corpo],
  );
  const [linhas] = (await banco.pool.query(
    "SELECT body_html FROM mail_queue WHERE to_email = 'enderecos-antigos@example.com' ORDER BY id DESC LIMIT 1",
  )) as unknown as [{ body_html: string }[]];
  const href = /href="([^"]+)"/.exec(linhas[0]!.body_html)![1]!.replace(/&amp;/g, '&');
  const link = new URL(href);
  expect(link.pathname).toBe('/index.php');
  await entrar(page, 'admin');
  // O que o Nginx sem PHP faz com /index.php (no e2e sem Nginx, a rota direto).
  await page.goto(`${ENTRADA}${link.search}`);
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  await expect(page.locator('body')).not.toContainText(ERRO_DA_TELA);
});

test('o POST de um formulário antigo cai em "o portal foi atualizado", e o sem destino em "este endereço mudou"', async ({
  page,
}) => {
  await page.goto('/app/entrar');
  // Um formulário aberto antes da virada, enviado depois (o navegador segue o 303 com GET).
  await page.evaluate((acao) => {
    const f = document.createElement('form');
    f.method = 'post';
    f.action = acao;
    const campo = document.createElement('input');
    campo.name = 'nome';
    campo.value = 'Pessoa Ficticia';
    f.appendChild(campo);
    document.body.appendChild(f);
    f.submit();
  }, `${ENTRADA}?m=rh&page=employees&action=store`);
  await expect(page).toHaveURL(/\/app\/portal-atualizado$/);
  await expect(page.getByRole('heading', { level: 1, name: 'O portal foi atualizado' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Pessoa Ficticia');
  await page.goto(`${ENTRADA}?m=auth&a=do_login`);
  await expect(page).toHaveURL(/\/app\/endereco-mudou$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Este endereço mudou' })).toBeVisible();
  // Sem equivalente exato: a tela mais próxima com o aviso, e o parâmetro sai do endereço.
  await page.goto(`${ENTRADA}?m=rh&page=public_recruitment&action=track&token=x`);
  await expect(page).toHaveURL(/\/app\/publico\/rh\/vagas\/acompanhar/);
  await expect(page.locator('[data-aviso-endereco-antigo]')).toBeVisible();
  await expect(page).not.toHaveURL(/aviso=/);
});
