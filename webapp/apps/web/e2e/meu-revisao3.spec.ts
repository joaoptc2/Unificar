/**
 * Meu espaço — revisão 3, correção das correções (docs/porte-meu-espaco.md,
 * "Revisão: correção das correções"):
 *
 * - web1-04: o detalhe da solicitação aberto pelo último pedido da lista
 *   para ABAIXO do topo fixo, com o título à vista (360, 390 e 1 280 px). O
 *   `toBeInViewport` da revisão 1 contava como visível o título atrás da
 *   barra; aqui o ponto do meio do título tem de ser o próprio título. O
 *   mesmo vale para o cartão da nota e do formulário em edição.
 *
 * Dados fictícios.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { limparMeu } from './apoio/meu';
import { entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
const ids = { ana: 0, bia: 0 };

async function idDe(usuario: string): Promise<number> {
  const [l] = (await banco.pool.query('SELECT id FROM users WHERE username = ?', [usuario])) as unknown as [
    { id: number }[],
  ];
  return Number(l[0]!.id);
}

test.beforeAll(async () => {
  ids.ana = await idDe('e2e_meu_ana');
  ids.bia = await idDe('e2e_meu_bia');
});
test.afterAll(async () => {
  await banco.encerrar();
});

test.use({ serviceWorkers: 'block' });

/**
 * Onde o elemento está em relação ao topo fixo: o topo dele abaixo do fundo
 * da `.fixed-top` e o ponto do meio sem nada por cima (o elementFromPoint é
 * ele ou algo dentro dele).
 */
async function posicao(alvo: Locator): Promise<{ topo: number; barra: number; coberto: string | null }> {
  return alvo.evaluate((el) => {
    const barra = document.querySelector('.fixed-top')?.getBoundingClientRect().bottom ?? 0;
    const r = el.getBoundingClientRect();
    const meio = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    const coberto =
      meio && (meio === el || el.contains(meio))
        ? null
        : String(meio?.getAttribute('class') ?? meio?.tagName);
    return { topo: Math.round(r.top), barra: Math.round(barra), coberto };
  });
}

async function semCobertura(alvo: Locator): Promise<void> {
  // A rolagem é suave (o scroll-behavior do Bootstrap): espera ela assentar.
  await expect(async () => {
    const p = await posicao(alvo);
    expect(p.barra, 'há uma barra fixa no topo').toBeGreaterThan(0);
    expect(p.coberto, JSON.stringify(p)).toBeNull();
    expect(p.topo, JSON.stringify(p)).toBeGreaterThanOrEqual(p.barra);
  }).toPass({ timeout: 10_000 });
}

test.describe('telas da revisão 3', () => {
  test.beforeAll(async () => limparMeu(banco.pool));
  test.afterAll(async () => limparMeu(banco.pool));

  for (const largura of [360, 390, 1280]) {
    test(`web1-04: a ${largura} px, o título do detalhe da solicitação fica abaixo do topo fixo`, async ({
      page,
    }) => {
      const vigia = vigiar(page);
      await banco.pool.query('DELETE FROM meu_solicitacoes WHERE destinatario_id = ?', [ids.ana]);
      for (let i = 1; i <= 14; i++) {
        await banco.pool.query(
          `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao)
           VALUES (?, ?, ?, 'normal', 'pendente')`,
          [ids.bia, ids.ana, `VC pedido ${String(i).padStart(2, '0')} (e2e)`],
        );
      }
      await page.setViewportSize({ width: largura, height: 700 });
      await entrar(page, 'meuAna');
      await page.goto('/app/meu/solicitacoes?aba=recebidas');
      const lista = page.getByRole('region', { name: 'Solicitações recebidas' });
      const ultimo = lista.getByRole('link', { name: /VC pedido/ }).last();
      await ultimo.scrollIntoViewIfNeeded();
      const nome = (await ultimo.innerText()).trim();
      await ultimo.click();
      const titulo = page.getByRole('heading', { level: 2, name: nome });
      await expect(titulo).toBeFocused();
      // Antes (revisão 2): o H2 parava em y 0–20, atrás da barra de 56 px, e o ponto do meio
      // era o botão da barra.
      await semCobertura(titulo);
      await expect(page.getByRole('button', { name: 'Aceitar' })).toBeVisible();
      vigia.conferir();
    });
  }

  test('web1-04: o cabeçalho da nota e do formulário em edição também ficam abaixo do topo fixo', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    for (let i = 1; i <= 30; i++) {
      await banco.pool.query("INSERT INTO meu_notas (user_id, titulo, conteudo) VALUES (?, ?, 'Corpo.')", [
        ids.ana,
        `Nota R3 ${i} (e2e)`,
      ]);
    }
    for (let i = 1; i <= 25; i++) {
      await banco.pool.query('INSERT INTO meu_formularios (user_id, titulo, ativo) VALUES (?, ?, 1)', [
        ids.ana,
        `Formulário R3 ${String(i).padStart(2, '0')} (e2e)`,
      ]);
    }
    await page.setViewportSize({ width: 390, height: 700 });
    await entrar(page, 'meuAna');
    await abrirEdicao(page, '/app/meu/notas', /^Editar nota /);
    await expect(page.locator('#n_titulo')).toBeFocused();
    await semCobertura(page.locator('#form-nota-titulo'));
    await abrirEdicao(page, '/app/meu/formularios', /^Editar Formulário R3/);
    await expect(page.locator('#f_titulo')).toBeFocused();
    await semCobertura(page.locator('#editor-formulario'));
    vigia.conferir();
  });
});

async function abrirEdicao(page: Page, url: string, nome: RegExp): Promise<void> {
  await page.goto(url);
  const editar = page.getByRole('link', { name: nome }).last();
  await editar.scrollIntoViewIfNeeded();
  await editar.click();
}
