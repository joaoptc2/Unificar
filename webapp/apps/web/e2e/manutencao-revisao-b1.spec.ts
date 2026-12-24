/**
 * Manutenção (parte b) — regressões da revisão 1 das telas
 * (docs/porte-manutencao.md §18.17):
 *
 *  - web1-01: a inspeção manda os locais que a pessoa viu; a rota mudou no
 *    meio (outra pessoa editou) → o servidor recusa, a tela avisa sem perder
 *    o que foi marcado e "Carregar a rota atual" traz a rota nova com o que
 *    continua valendo; nada gravado no ponto errado;
 *  - web1-03: formulário da Manutenção mexido e outra pessoa entra neste
 *    navegador → a faixa "outra pessoa" (web-15) e o formulário intacto;
 *  - web1-04: a barra amarela do mapa de calor com o número legível (texto
 *    escuro, contraste de pelo menos 4,5:1; o PHP deixa branco, PDM123);
 *  - web1-05: os botões do período com o nome acessível começando pelo texto
 *    que aparece ("30d"), o resto para o leitor de tela;
 *  - fid1-01 (a parte da tela): o "todas" que o tradutor põe no lugar do
 *    from/to vazio ou inválido do endereço antigo vale como campo em branco
 *    (sem limite de data), não vai para a API.
 */
import { expect, test, type Page } from '@playwright/test';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, vigiar } from './apoio/telas';
import { comBanco, linha } from './apoio/telasManutencao';

const HOSPITAL = '(SELECT MIN(id) FROM man_hospitals)';

async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

test.describe('revisão 1 da parte (b)', () => {
  test.skip(EXTERNO, 'grava rotas, setores e OS direto no banco do e2e');

  test('web1-01: a rota mudou enquanto a pessoa preenchia — 409, nada perdido, "Carregar a rota atual" e nada no ponto errado', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 409/);
    const titulo = `E2E r1 rota ${Date.now().toString(36)}`;
    const rota = await comBanco(async (pool) => {
      const [r] = (await pool.query(
        `INSERT INTO man_inspection_routes (hospital_id, title, locations) VALUES (${HOSPITAL}, ?, ?)`,
        [titulo, JSON.stringify(['Ponto A', 'Ponto B'])],
      )) as unknown as [{ insertId: number }];
      return r.insertId;
    });
    try {
      await entrar(page, 'manTecnico');
      await page.goto(`/app/manutencao/inspecoes/executar?rota=${rota}`);
      const b = page.getByRole('group', { name: '2. Ponto B' });
      await b.getByLabel('Falha').check();
      await b.getByRole('textbox', { name: 'Observação do ponto 2' }).fill('Vazamento no ponto B');
      await page.getByLabel('Observação geral').fill('Ronda da revisão');

      // Outra pessoa troca o ponto 2 da rota com o formulário aberto.
      await comBanco((pool) =>
        pool.query('UPDATE man_inspection_routes SET locations = ? WHERE id = ?', [
          JSON.stringify(['Ponto A', 'Ponto C']),
          rota,
        ]),
      );
      await page.getByRole('button', { name: 'Registrar inspeção' }).click();
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: 'A rota mudou enquanto você preenchia; confira os pontos.' }),
      ).toBeVisible();
      // Nada gravado e nada perdido: a tela continua com a rota que a pessoa viu e o que ela marcou.
      await expect(page).toHaveURL(/\/inspecoes\/executar\?rota=\d+$/);
      expect(
        (await linha<{ n: number }>(
          'SELECT COUNT(*) AS n FROM man_inspection_executions WHERE route_id = ?',
          [rota],
        ))!.n,
      ).toBe(0);
      await expect(b.getByLabel('Falha')).toBeChecked();
      await expect(b.getByRole('textbox', { name: 'Observação do ponto 2' })).toHaveValue(
        'Vazamento no ponto B',
      );
      await expect(page.getByLabel('Observação geral')).toHaveValue('Ronda da revisão');

      await page.getByRole('button', { name: 'Carregar a rota atual' }).click();
      const c = page.getByRole('group', { name: '2. Ponto C' });
      await expect(c).toBeVisible();
      await expect(page.getByRole('group', { name: '2. Ponto B' })).toHaveCount(0);
      // O ponto novo começa como OK (a falha era do ponto B); o resto do preenchimento vem junto.
      await expect(c.getByLabel('OK')).toBeChecked();
      await expect(page.getByLabel('Observação geral')).toHaveValue('Ronda da revisão');
      await page.getByRole('button', { name: 'Registrar inspeção' }).click();
      await expect(page).toHaveURL(/\/app\/manutencao\/inspecoes$/);

      const ex = await linha<{ r: string; o: string }>(
        'SELECT results AS r, observation AS o FROM man_inspection_executions WHERE route_id = ?',
        [rota],
      );
      expect(JSON.parse(ex!.r)).toEqual([
        { location: 'Ponto A', status: 'pass', observation: '' },
        { location: 'Ponto C', status: 'pass', observation: '' },
      ]);
      expect(ex!.o).toBe('Ronda da revisão');
      vigia.conferir();
    } finally {
      await comBanco(async (pool) => {
        await pool.query('DELETE FROM man_inspection_executions WHERE route_id = ?', [rota]);
        await pool.query('DELETE FROM man_inspection_routes WHERE id = ?', [rota]);
      });
    }
  });

  test.describe('web1-03: outra pessoa entra com um formulário da Manutenção mexido', () => {
    test.use({ serviceWorkers: 'block' });

    test('a faixa "outra pessoa" aparece e o formulário continua com o que foi digitado', async ({
      page,
      context,
    }) => {
      const vigia = vigiar(context);
      vigia.permitir(/status of 401|status of 403/);
      await page.clock.install();
      await entrar(page, 'manGestor');
      await page.goto('/app/manutencao/tecnicos');
      await page.getByRole('button', { name: 'Novo Técnico' }).click();
      const janela = page.getByRole('dialog', { name: 'Novo Técnico' });
      await janela.getByLabel('Nome').fill('Técnico em digitação');

      // Na outra aba (o mesmo cookie): o gestor sai e outra pessoa entra.
      const outra = await context.newPage();
      await outra.goto('/app/');
      expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
      await entrar(outra, 'manTecnico');

      await voltarAAba(page);
      const faixa = page.locator('[data-teste="outra-pessoa"]');
      await expect(faixa).toBeVisible();
      await expect(faixa).toContainText(CONTAS.manTecnico.nome);
      // A tela não passou para a outra pessoa: o formulário e o nome no topo continuam.
      await expect(janela.getByLabel('Nome')).toHaveValue('Técnico em digitação');
      await expect(page.getByRole('navigation', { name: 'Módulos' })).toContainText(CONTAS.manGestor.nome);
      vigia.conferir();
    });
  });

  test('web1-04 e web1-05: a barra amarela do mapa de calor legível; o nome do período começa por "30d"', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'manGestor');
    await page.goto('/app/manutencao/mapa-de-calor');
    await expect(page.getByRole('heading', { name: 'Mapa de Calor por Setor', level: 1 })).toBeVisible();

    // web1-05: o nome acessível começa pelo texto visível (WCAG 2.5.3).
    const periodo = page.getByRole('navigation', { name: 'Período' });
    for (const [visivel, resto] of [
      ['30d', 'últimos 30 dias'],
      ['90d', 'últimos 90 dias'],
      ['365d', 'último ano'],
    ] as const) {
      const link = periodo.getByRole('link', { name: new RegExp(`^${visivel}\\s*\\(${resto}\\)$`) });
      await expect(link).toBeVisible();
      await expect(link).not.toHaveAttribute('aria-label');
      // O que aparece é só "30d"; o resto fica escondido para quem vê e lido pelo leitor de tela.
      expect(
        await link.evaluate((el) => {
          const copia = el.cloneNode(true) as HTMLElement;
          copia.querySelectorAll('.visually-hidden').forEach((n) => n.remove());
          return (copia.textContent ?? '').trim();
        }),
      ).toBe(visivel);
      await expect(link.locator('.visually-hidden')).toHaveText(`(${resto})`, { useInnerText: false });
    }

    // web1-04: um setor em 50% do maior (barra amarela, "warning") com o número dentro.
    const mapa = (await chamarApi(page, 'GET', '/manutencao/mapa-de-calor?periodo=30')).json as {
      setores: { total: number }[];
    };
    const maior = Math.max(0, ...mapa.setores.map((s) => s.total));
    const metade = maior + 1;
    const marca = Date.now().toString(36);
    const nomes = { cheio: `E2E r1 setor cheio ${marca}`, meio: `E2E r1 setor meio ${marca}` };
    await comBanco(async (pool) => {
      for (const [nome, n] of [
        [nomes.cheio, metade * 2],
        [nomes.meio, metade],
      ] as const) {
        const [s] = (await pool.query(`INSERT INTO man_sectors (hospital_id, name) VALUES (${HOSPITAL}, ?)`, [
          nome,
        ])) as unknown as [{ insertId: number }];
        const [e] = (await pool.query(
          `INSERT INTO man_equipment (hospital_id, name, sector_id) VALUES (${HOSPITAL}, ?, ?)`,
          [nome, s.insertId],
        )) as unknown as [{ insertId: number }];
        await pool.query(
          `INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title, created_at)
           SELECT ${HOSPITAL}, ?, CONCAT('E2ER1', ?, '-', seq), 'corrective', 'low', 'open', 'E2E r1 OS', NOW()
           FROM seq_1_to_${n}`,
          [e.insertId, e.insertId],
        );
      }
    });
    try {
      await page.reload();
      const linhaDoMeio = page.locator('tbody tr').filter({ hasText: nomes.meio });
      const barra = linhaDoMeio.locator('.progress-bar');
      await expect(barra).toHaveClass(/bg-warning/);
      await expect(barra).toHaveText(String(metade));
      const contraste = await barra.evaluate((el) => {
        const rgb = (cor: string) => (cor.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const lum = ([r, g, b]: number[]) => {
          const c = [r!, g!, b!].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
        };
        const estilo = getComputedStyle(el);
        const [a, b] = [lum(rgb(estilo.color)), lum(rgb(estilo.backgroundColor))];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      expect(contraste).toBeGreaterThanOrEqual(4.5);
      vigia.conferir();
    } finally {
      await comBanco(async (pool) => {
        await pool.query(
          `DELETE so FROM man_service_orders so JOIN man_equipment e ON e.id = so.equipment_id WHERE e.name IN (?, ?)`,
          [nomes.cheio, nomes.meio],
        );
        await pool.query('DELETE FROM man_equipment WHERE name IN (?, ?)', [nomes.cheio, nomes.meio]);
        await pool.query('DELETE FROM man_sectors WHERE name IN (?, ?)', [nomes.cheio, nomes.meio]);
      });
    }
  });

  test('fid1-01: "de=todas&ate=todas" (do tradutor) abre a limpeza sem limite de data', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    await entrar(page, 'manGestor');
    const pedidos: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/manutencao/limpeza/execucoes')) pedidos.push(r.url());
    });
    await page.goto('/app/manutencao/limpeza?de=todas&ate=todas');
    await expect(page.getByRole('heading', { name: 'Execuções de limpeza', level: 1 })).toBeVisible();
    await expect(page.getByLabel('De', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Até', { exact: true })).toHaveValue('');
    await expect.poll(() => pedidos.length).toBeGreaterThan(0);
    for (const u of pedidos) {
      const q = new URL(u).searchParams;
      expect(q.has('de'), u).toBe(false);
      expect(q.has('ate'), u).toBe(false);
    }
    // Sem os parâmetros, o padrão do PHP (os últimos 30 dias) continua.
    await page.goto('/app/manutencao/limpeza');
    await expect(page.getByLabel('De', { exact: true })).not.toHaveValue('');
    vigia.conferir();
  });
});
