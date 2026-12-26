/**
 * RH parte (c), revisão 2 — o contraste das telas que a rodada 1 não media
 * (docs/porte-rh-parte-c.md, "Revisão, rodada 2"), no tema claro e no escuro:
 * - web2-01: o balão da comissão no acompanhamento já consultado (sem login)
 *   e na apuração da comissão. Antes: `bg-primary bg-opacity-10`, que o
 *   portal.css transforma na primária sólida (cabeçalho a 1,09:1 no claro,
 *   1,85:1 e corpo a 3,92:1 no escuro);
 * - web2-02: os resultados de uma pesquisa ativa (o "Encerrar" era
 *   btn-outline-dark, 1,16:1 no escuro — o mesmo do PHP);
 * - web2-03: a barra do cartaz A4 dos aniversariantes (a .intra-toolbar do
 *   papel: título a 3,92:1, "Imprimir" e "Voltar" a 2,96:1 no escuro).
 *
 * A denúncia é gravada direto no banco (protocolo e SHA-256 da chave, como o
 * canal grava), com uma mensagem de cada lado. Muda a marca do banco do e2e
 * (theme_mode): roda no projeto `exclusivos` (o nome começa por "aparencia"),
 * guarda a marca antes e a devolve no fim. Na junção da etapa 6c, o modo
 * automático com o aparelho escuro entrou no laço (os três modos, como no
 * aparencia-juncao.spec.ts).
 */
import { createHash } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { CONTAS_C, entrarC } from './apoio/rhParteC';
import { entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
const sufixo = Date.now().toString(36);
/** Protocolo no formato do canal (DEN-AAAA-XXXXXX, sem 0/1/I/O). */
const PROTOCOLO = `DEN-2026-R2${sufixo
  .toUpperCase()
  .replace(/[^2-9A-HJ-NP-Z]/g, 'K')
  .slice(-4)
  .padStart(4, 'K')}`;
const CHAVE = createHash('md5').update(`chave fictícia ${sufixo}`).digest('hex');
const ASSUNTO = `Assunto fictício do contraste ${sufixo}`;
const DA_COMISSAO = 'Mensagem fictícia da comissão para o contraste.';
const DO_DENUNCIANTE = 'Resposta fictícia do denunciante para o contraste.';
const PESQUISA = `E2E c Pesquisa do contraste ${sufixo}`;
let idDenuncia = 0;
let idPesquisa = 0;

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  const [d] = (await banco.pool.query(
    `INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
     VALUES (?, ?, 'outro', ?, 'Relato fictício com mais de vinte caracteres.', 'em_apuracao',
             DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'), DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`,
    [PROTOCOLO, createHash('sha256').update(CHAVE).digest('hex'), ASSUNTO],
  )) as unknown as [{ insertId: number }];
  idDenuncia = d.insertId;
  const [u] = (await banco.pool.query('SELECT id FROM users WHERE username = ?', [
    CONTAS_C.comissao.usuario,
  ])) as unknown as [{ id: number }[]];
  await banco.pool.query(
    `INSERT INTO rh_complaint_messages (complaint_id, author, user_id, body, created_at)
     VALUES (?, 'comissao', ?, ?, DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')),
            (?, 'denunciante', NULL, ?, DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`,
    [idDenuncia, u[0]!.id, DA_COMISSAO, idDenuncia, DO_DENUNCIANTE],
  );
  const [p] = (await banco.pool.query(
    `INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal, send_email,
       status, starts_at, ends_at)
     VALUES (?, '', 'pulse', 0, NULL, 1, 0, 'ativa', CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 30 DAY)`,
    [PESQUISA],
  )) as unknown as [{ insertId: number }];
  idPesquisa = p.insertId;
  await banco.pool.query(
    `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
     VALUES (?, 'Nota fictícia do contraste', 'rating', 0, 1)`,
    [idPesquisa],
  );
});

test.afterAll(async () => {
  try {
    await banco.pool.query('DELETE FROM rh_complaints WHERE id = ?', [idDenuncia]);
    await banco.pool.query('DELETE FROM rh_surveys WHERE id = ?', [idPesquisa]);
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

async function contexto(browser: Browser, aparelho: 'light' | 'dark') {
  return browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: aparelho,
    deviceScaleFactor: 1,
  });
}

/** As peças abaixo do mínimo dentro do escopo, com a tela e o modo na frente. */
async function falhasEm(page: Page, escopo: string, onde: string): Promise<string[]> {
  return abaixoDoMinimo(await medirContraste(page, escopo)).map((m) => `${onde}: ${m.onde} ${m.razao}:1`);
}

for (const { modo, aparelho } of [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const) {
  test(`web2-01/02/03: balão da comissão, "Encerrar" e barra do cartaz no tema ${modo}, nada abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const falhas: string[] = [];

    // web2-01, o acompanhamento já consultado, sem login.
    const publico = await contexto(browser, aparelho);
    const vigiaPublico = vigiar(publico);
    const p = await publico.newPage();
    await p.goto('/app/canal/acompanhar');
    const form = p.getByRole('form', { name: 'Acompanhar denúncia' });
    await form.getByLabel('Protocolo').fill(PROTOCOLO);
    await form.getByLabel('Chave').fill(CHAVE);
    await form.getByRole('button', { name: 'Consultar' }).click();
    await expect(p.getByText(DA_COMISSAO)).toBeVisible();
    await expect(p.getByText(DO_DENUNCIANTE)).toBeVisible();
    falhas.push(...(await falhasEm(p, 'main', `acompanhar (${modo})`)));
    vigiaPublico.conferir();
    await publico.close();

    // web2-01, a apuração da comissão.
    const comissao = await contexto(browser, aparelho);
    const vigiaComissao = vigiar(comissao);
    const c = await comissao.newPage();
    await entrarC(c, 'comissao');
    await c.goto(`/app/rh/denuncias/${idDenuncia}`);
    await expect(c.getByText(DA_COMISSAO)).toBeVisible();
    await expect(c.getByText(DO_DENUNCIANTE)).toBeVisible();
    falhas.push(...(await falhasEm(c, 'main', `apuração (${modo})`)));
    vigiaComissao.conferir();
    await comissao.close();

    // web2-02 (resultados da pesquisa ativa) e web2-03 (barra do cartaz), com o RH completo.
    const rh = await contexto(browser, aparelho);
    const vigiaRh = vigiar(rh);
    const r = await rh.newPage();
    await entrar(r, 'rhCompleto');
    await r.goto(`/app/rh/pesquisas/${idPesquisa}`);
    await expect(r.getByRole('button', { name: /Encerrar/ })).toBeVisible();
    falhas.push(...(await falhasEm(r, 'main', `resultados da pesquisa (${modo})`)));
    await r.goto('/app/rh/aniversariantes/cartaz');
    const barra = r.getByRole('toolbar', { name: 'Ações do documento' });
    await expect(barra.getByRole('button', { name: /Imprimir/ })).toBeVisible();
    falhas.push(...(await falhasEm(r, '.intra-toolbar', `barra do cartaz (${modo})`)));
    vigiaRh.conferir();
    await rh.close();

    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
  });
}
