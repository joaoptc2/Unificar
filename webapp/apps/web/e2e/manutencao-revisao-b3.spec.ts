/**
 * Manutenção (parte b) — correção das correções das telas
 * (docs/porte-manutencao.md §18.19):
 *
 *  - web1-03 em TODOS os formulários que registram alterações por salvar
 *    (useAlteracoesDoFormulario): plano preventivo, calibração (executar),
 *    nova peça, peça (edição e movimentação), técnico, checklist e execução
 *    de limpeza (pelo texto e só pela assinatura desenhada), rota e execução
 *    de inspeção. Em cada um: a pessoa mexe, outra pessoa sai e entra na outra
 *    aba do mesmo navegador, e a tela mostra a faixa "outra pessoa" (web-15)
 *    com o que foi digitado intacto e o topo ainda da primeira pessoa — em vez
 *    de recarregar e perder o formulário. Antes só a janela "Novo Técnico"
 *    tinha teste (e a falta de cobertura deixou escapar a tela da peça).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, vigiar } from './apoio/telas';
import { comBanco } from './apoio/telasManutencao';

const HOSPITAL = '(SELECT MIN(id) FROM man_hospitals)';
const MARCA = `E2E r3 ${Date.now().toString(36)}`;

/** Os registros que os formulários de edição e execução precisam (só deste arquivo). */
const ids = { equipamento: 0, peca: 0, checklist: 0, rota: 0 };

async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

interface Caso {
  nome: string;
  /** Abre o formulário e devolve o campo que a pessoa mexe. */
  abrir: (page: Page) => Promise<Locator>;
  /** O gesto da pessoa (padrão: digitar no campo). */
  mexer?: (page: Page, campo: Locator) => Promise<void>;
  /** O que tem de continuar lá depois (padrão: o valor digitado). */
  conferir?: (page: Page, campo: Locator) => Promise<void>;
}

const TEXTO = 'Digitado antes da troca de pessoa';

/** Abre uma janela pelo botão e devolve o campo dela. */
async function janela(page: Page, url: string, botao: string, titulo: string, campo: string) {
  await page.goto(url);
  await page.getByRole('button', { name: botao }).click();
  const j = page.getByRole('dialog', { name: titulo });
  await expect(j).toBeVisible();
  return j.locator(campo);
}

/** Abre a página do formulário e devolve o campo, já visível. */
async function pagina(page: Page, url: string, campo: string) {
  await page.goto(url);
  const c = page.locator(campo);
  await expect(c).toBeVisible();
  return c;
}

/** Os pixels desenhados no quadro de assinatura (canal alfa diferente de zero). */
async function pixelsDesenhados(quadro: Locator): Promise<number> {
  return quadro.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n;
  });
}

const CASOS: Caso[] = [
  {
    nome: 'plano preventivo (Novo Plano)',
    abrir: (p) =>
      janela(p, '/app/manutencao/preventivas', 'Novo Plano', 'Novo Plano de Manutenção', '#plano-titulo'),
  },
  {
    nome: 'calibração (executar)',
    abrir: (p) =>
      pagina(p, `/app/manutencao/calibracao/executar?equipamento=${ids.equipamento}`, '#calib-form-orgao'),
  },
  {
    nome: 'estoque (Nova Peça)',
    abrir: (p) => janela(p, '/app/manutencao/estoque', 'Nova Peça', 'Nova Peça', '#peca-nome'),
  },
  {
    nome: 'peça (Editar Peça)',
    abrir: (p) => pagina(p, `/app/manutencao/estoque/${ids.peca}`, '#peca-ed-localizacao'),
  },
  {
    nome: 'peça (Lançar Movimentação)',
    abrir: (p) => pagina(p, `/app/manutencao/estoque/${ids.peca}`, '#mov-motivo'),
  },
  {
    nome: 'técnicos (Novo Técnico)',
    abrir: (p) => janela(p, '/app/manutencao/tecnicos', 'Novo Técnico', 'Novo Técnico', '#tec-nome'),
  },
  {
    nome: 'limpeza (Novo checklist)',
    abrir: (p) =>
      janela(p, '/app/manutencao/limpeza/checklists', 'Novo checklist', 'Novo checklist', '#chk-titulo'),
  },
  {
    nome: 'limpeza (registrar execução, texto)',
    abrir: (p) =>
      pagina(p, `/app/manutencao/limpeza/registrar?checklist=${ids.checklist}`, '#exec-observacao'),
  },
  {
    nome: 'limpeza (registrar execução, só a assinatura)',
    abrir: (p) => pagina(p, `/app/manutencao/limpeza/registrar?checklist=${ids.checklist}`, '#sigPad'),
    mexer: async (p, quadro) => {
      const caixa = (await quadro.boundingBox())!;
      await p.mouse.move(caixa.x + 20, caixa.y + 20);
      await p.mouse.down();
      await p.mouse.move(caixa.x + 120, caixa.y + 70, { steps: 8 });
      await p.mouse.move(caixa.x + 220, caixa.y + 30, { steps: 8 });
      await p.mouse.up();
      expect(await pixelsDesenhados(quadro)).toBeGreaterThan(0);
    },
    conferir: async (_p, quadro) => {
      // O traço continua no quadro: a tela não recarregou.
      expect(await pixelsDesenhados(quadro)).toBeGreaterThan(0);
    },
  },
  {
    nome: 'inspeções (Nova rota)',
    abrir: (p) =>
      janela(p, '/app/manutencao/inspecoes/rotas', 'Nova rota', 'Nova rota de inspeção', '#rota-titulo'),
  },
  {
    nome: 'inspeção (executar)',
    abrir: (p) => pagina(p, `/app/manutencao/inspecoes/executar?rota=${ids.rota}`, '#insp-observacao'),
  },
];

test.describe('correção das correções da parte (b): web1-03 em todos os formulários', () => {
  test.skip(EXTERNO, 'grava equipamento, peça, checklist e rota direto no banco do e2e');
  test.use({ serviceWorkers: 'block' });

  test.beforeAll(async () => {
    await comBanco(async (pool) => {
      const inserir = async (q: string, v: unknown[]) =>
        ((await pool.query(q, v)) as unknown as [{ insertId: number }])[0].insertId;
      ids.equipamento = await inserir(
        `INSERT INTO man_equipment (hospital_id, name, status) VALUES (${HOSPITAL}, ?, 'active')`,
        [`${MARCA} equipamento`],
      );
      ids.peca = await inserir(
        `INSERT INTO man_parts (hospital_id, name, unit, quantity, min_quantity, status)
         VALUES (${HOSPITAL}, ?, 'un', 10, 2, 'active')`,
        [`${MARCA} peça`],
      );
      ids.checklist = await inserir(
        `INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items, status)
         VALUES (${HOSPITAL}, ?, 'concurrent', 'daily', ?, 'active')`,
        [`${MARCA} checklist`, JSON.stringify(['Item A', 'Item B'])],
      );
      ids.rota = await inserir(
        `INSERT INTO man_inspection_routes (hospital_id, title, locations, status) VALUES (${HOSPITAL}, ?, ?, 'active')`,
        [`${MARCA} rota`, JSON.stringify(['Ponto A', 'Ponto B'])],
      );
    });
  });

  test.afterAll(async () => {
    await comBanco(async (pool) => {
      await pool.query('DELETE FROM man_stock_movements WHERE part_id = ?', [ids.peca]);
      await pool.query('DELETE FROM man_parts WHERE id = ?', [ids.peca]);
      await pool.query('DELETE FROM man_equipment_calibrations WHERE equipment_id = ?', [ids.equipamento]);
      await pool.query('DELETE FROM man_equipment WHERE id = ?', [ids.equipamento]);
      await pool.query('DELETE FROM man_cleaning_executions WHERE schedule_id = ?', [ids.checklist]);
      await pool.query('DELETE FROM man_cleaning_schedules WHERE id = ?', [ids.checklist]);
      await pool.query('DELETE FROM man_inspection_executions WHERE route_id = ?', [ids.rota]);
      await pool.query('DELETE FROM man_inspection_routes WHERE id = ?', [ids.rota]);
    });
  });

  for (const caso of CASOS) {
    test(`${caso.nome}: a faixa "outra pessoa" aparece, o que foi feito fica e o topo continua do gestor`, async ({
      page,
      context,
    }) => {
      const vigia = vigiar(context);
      vigia.permitir(/status of 401|status of 403/);
      await page.clock.install();
      await entrar(page, 'manGestor');
      const campo = await caso.abrir(page);
      if (caso.mexer) await caso.mexer(page, campo);
      else await campo.fill(TEXTO);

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
      await expect(page.getByRole('navigation', { name: 'Módulos' })).toContainText(CONTAS.manGestor.nome);
      if (caso.conferir) await caso.conferir(page, campo);
      else await expect(campo).toHaveValue(TEXTO);
      vigia.conferir();
    });
  }
});
