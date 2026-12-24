/**
 * Manutenção (parte b) — regressões da revisão 2 das telas
 * (docs/porte-manutencao.md §18.18):
 *
 *  - web2-01: na tela da peça, "Editar Peça" e "Lançar Movimentação" mexidos
 *    contam como alteração por salvar (a correção web1-03 não tinha chegado a
 *    eles) → outra pessoa entra neste navegador, a faixa "outra pessoa"
 *    aparece, o que foi digitado fica e o topo continua com o gestor;
 *  - web2-02: os números e textos de estado (.text-success/.text-warning/
 *    .text-danger/.text-info) da parte (b) com a cor de texto da marca
 *    (--portal-<estado>-text, assets/core/app.css:625-628), não a cor pura do
 *    Bootstrap: 4,5:1 no texto comum e 3:1 no texto grande, em cada tela.
 */
import { expect, test, type Page } from '@playwright/test';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, vigiar } from './apoio/telas';
import { comBanco } from './apoio/telasManutencao';

const HOSPITAL = '(SELECT MIN(id) FROM man_hospitals)';

async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

/** Uma peça só deste teste, na unidade do gestor; devolve o id. */
async function criarPeca(nome: string, quantidade: number, minimo: number): Promise<number> {
  return comBanco(async (pool) => {
    const [r] = (await pool.query(
      `INSERT INTO man_parts (hospital_id, name, unit, quantity, min_quantity, status)
       VALUES (${HOSPITAL}, ?, 'un', ?, ?, 'active')`,
      [nome, quantidade, minimo],
    )) as unknown as [{ insertId: number }];
    return r.insertId;
  });
}

async function apagarPeca(id: number): Promise<void> {
  await comBanco(async (pool) => {
    await pool.query('DELETE FROM man_stock_movements WHERE part_id = ?', [id]).catch(() => undefined);
    await pool.query('DELETE FROM man_parts WHERE id = ?', [id]);
  });
}

test.describe('revisão 2 da parte (b)', () => {
  test.skip(EXTERNO, 'grava peças, planos e calibrações direto no banco do e2e');

  test.describe('web2-01: outra pessoa entra com a tela da peça mexida', () => {
    test.use({ serviceWorkers: 'block' });

    for (const caso of ['edição', 'movimentação'] as const) {
      test(`${caso}: a faixa "outra pessoa" aparece, o digitado fica e o topo continua do gestor`, async ({
        page,
        context,
      }) => {
        const vigia = vigiar(context);
        vigia.permitir(/status of 401|status of 403/);
        const peca = await criarPeca(`E2E r2 peça ${caso} ${Date.now().toString(36)}`, 10, 2);
        try {
          await page.clock.install();
          await entrar(page, 'manGestor');
          await page.goto(`/app/manutencao/estoque/${peca}`);
          await expect(page.locator('#peca-ed-localizacao')).toBeVisible();
          // Só um dos dois formulários é mexido: cada um precisa contar sozinho.
          if (caso === 'edição') {
            await page.locator('#peca-ed-localizacao').fill('Prateleira r2 (digitado)');
          } else {
            await page.locator('#mov-tipo').selectOption('exit');
            await page.locator('#mov-quantidade').fill('2');
            await page.locator('#mov-motivo').fill('Saída r2 (digitado)');
          }

          // Na outra aba (o mesmo cookie): o gestor sai e outra pessoa entra.
          const outra = await context.newPage();
          await outra.goto('/app/');
          expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
          await entrar(outra, 'manTecnico');

          await voltarAAba(page);
          const faixa = page.locator('[data-teste="outra-pessoa"]');
          await expect(faixa).toBeVisible();
          await expect(faixa).toContainText(CONTAS.manTecnico.nome);
          await expect(page.getByRole('navigation', { name: 'Módulos' })).toContainText(
            CONTAS.manGestor.nome,
          );
          if (caso === 'edição') {
            await expect(page.locator('#peca-ed-localizacao')).toHaveValue('Prateleira r2 (digitado)');
          } else {
            await expect(page.locator('#mov-tipo')).toHaveValue('exit');
            await expect(page.locator('#mov-quantidade')).toHaveValue('2');
            await expect(page.locator('#mov-motivo')).toHaveValue('Saída r2 (digitado)');
          }
          vigia.conferir();
        } finally {
          await apagarPeca(peca);
        }
      });
    }
  });

  test('web2-02: números e textos de estado legíveis no Painel, Calibração, Indicadores, ANVISA, Preventivas, Estoque e Executar inspeção', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const marca = `E2E r2 contraste ${Date.now().toString(36)}`;
    // Dados só deste teste: um plano atrasado, uma calibração vencida (ANVISA),
    // uma peça abaixo do mínimo (Estoque, Painel e Indicadores) e uma rota.
    const ids = await comBanco(async (pool) => {
      const [e] = (await pool.query(
        `INSERT INTO man_equipment (hospital_id, name, status) VALUES (${HOSPITAL}, ?, 'active')`,
        [marca],
      )) as unknown as [{ insertId: number }];
      const [p] = (await pool.query(
        `INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
         VALUES (${HOSPITAL}, ?, ?, 'monthly', CURDATE() - INTERVAL 5 DAY, 'active')`,
        [e.insertId, marca],
      )) as unknown as [{ insertId: number }];
      await pool.query(
        `INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result)
         VALUES (${HOSPITAL}, ?, CURDATE() - INTERVAL 368 DAY, CURDATE() - INTERVAL 3 DAY, 'conforme')`,
        [e.insertId],
      );
      const [r] = (await pool.query(
        `INSERT INTO man_inspection_routes (hospital_id, title, locations, status) VALUES (${HOSPITAL}, ?, ?, 'active')`,
        [marca, JSON.stringify(['Ponto r2 A', 'Ponto r2 B'])],
      )) as unknown as [{ insertId: number }];
      return { equipamento: e.insertId, plano: p.insertId, rota: r.insertId };
    });
    const peca = await criarPeca(marca, 1, 5);
    try {
      await entrar(page, 'manGestor');
      const telas: [string, string, number][] = [
        // endereço, título da tela, mínimo de textos de estado conferidos
        ['/app/manutencao/painel', 'Painel', 2],
        ['/app/manutencao/calibracao', 'Calibração', 1],
        ['/app/manutencao/indicadores', 'Indicadores', 1],
        ['/app/manutencao/anvisa', 'ANVISA', 3],
        ['/app/manutencao/preventivas', 'Preventivas', 1],
        ['/app/manutencao/estoque', 'Estoque', 1],
        [`/app/manutencao/inspecoes/executar?rota=${ids.rota}`, 'Executar inspeção', 4],
      ];
      const ruins: string[] = [];
      for (const [endereco, nome, minimo] of telas) {
        await page.goto(endereco);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        if (/\/(painel|calibracao|indicadores|anvisa)$/.test(endereco)) {
          // Os cartões de número só aparecem com os dados carregados.
          await expect(page.locator('.stat-value').first()).toBeVisible();
        }
        if (endereco.includes('/anvisa')) {
          await expect(
            page
              .locator('.text-danger')
              .filter({ hasText: /\d{2}\/\d{2}\/\d{4}/ })
              .first(),
          ).toBeVisible();
        }
        if (endereco.includes('/preventivas')) {
          await expect(page.locator('tbody tr').filter({ hasText: marca })).toContainText('(Atrasada)');
        }
        if (endereco.includes('/estoque')) {
          await expect(
            page.locator('tbody tr').filter({ hasText: marca }).locator('.text-danger'),
          ).toBeVisible();
        }
        if (endereco.includes('/executar')) {
          await expect(page.getByRole('group', { name: '2. Ponto r2 B' })).toBeVisible();
        }
        const medidas = await page.evaluate(() => {
          const rgba = (c: string): number[] => {
            const m = (c.match(/[\d.]+/g) ?? []).map(Number);
            return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0, m.length > 3 ? m[3]! : 1];
          };
          const lum = (c: number[]): number => {
            const [r, g, b] = c.slice(0, 3).map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const sobre = (cor: number[], fundo: number[]): number[] =>
            fundo.slice(0, 3).map((v, i) => cor[i]! * cor[3]! + v * (1 - cor[3]!));
          const fundoDe = (el: Element): number[] => {
            const camadas: number[][] = [];
            for (let n: Element | null = el; n; n = n.parentElement) {
              const bg = rgba(getComputedStyle(n).backgroundColor);
              if (bg[3]! > 0) {
                camadas.push(bg);
                if (bg[3]! >= 1) break;
              }
            }
            let fundo = [255, 255, 255];
            for (const c of camadas.reverse()) fundo = sobre(c, fundo);
            return fundo;
          };
          const r: { texto: string; classe: string; razao: number; grande: boolean }[] = [];
          for (const el of document.querySelectorAll(
            '.text-success, .text-warning, .text-danger, .text-info',
          )) {
            if (el.closest('[aria-hidden="true"]')) continue;
            const proprio = [...el.childNodes]
              .filter((n) => n.nodeType === Node.TEXT_NODE)
              .map((n) => n.textContent ?? '')
              .join('')
              .trim();
            if (!proprio) continue;
            const caixa = (el as HTMLElement).getBoundingClientRect();
            if (caixa.width === 0 || caixa.height === 0) continue;
            const estilo = getComputedStyle(el);
            if (estilo.visibility === 'hidden') continue;
            const fundo = fundoDe(el);
            const cor = sobre(rgba(estilo.color), fundo);
            const [a, b] = [lum(cor), lum(fundo)];
            const tamanho = parseFloat(estilo.fontSize);
            const peso = Number(estilo.fontWeight) || 400;
            r.push({
              texto: proprio.slice(0, 30),
              classe: el.className,
              razao: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
              grande: tamanho >= 24 || (tamanho >= 18.66 && peso >= 700),
            });
          }
          return r;
        });
        expect(medidas.length, `textos de estado conferidos em ${nome}`).toBeGreaterThanOrEqual(minimo);
        for (const m of medidas) {
          if (m.razao < (m.grande ? 3 : 4.5)) {
            ruins.push(`${nome}: ${m.razao.toFixed(2)}:1 "${m.texto}" (${m.classe})`);
          }
        }
      }
      expect(ruins).toEqual([]);
      vigia.conferir();
    } finally {
      await apagarPeca(peca);
      await comBanco(async (pool) => {
        await pool.query('DELETE FROM man_inspection_routes WHERE id = ?', [ids.rota]);
        await pool.query('DELETE FROM man_maintenance_plans WHERE id = ?', [ids.plano]);
        await pool.query('DELETE FROM man_equipment WHERE id = ?', [ids.equipamento]);
      });
    }
  });
});
