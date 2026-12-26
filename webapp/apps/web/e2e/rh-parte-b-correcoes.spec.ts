/**
 * Correção das correções da parte (b) do RH (docs/porte-rh.md §34), web1-07
 * com o mesmo gesto da pessoa:
 *
 *  - o compromisso que passa da meia-noite (23:00 às 00:30): sem marcar
 *    "Termina no dia seguinte", o formulário avisa e nenhum POST sai; marcado,
 *    grava, e a agenda mostra "23:00 – 00:30 (dia seguinte)";
 *  - o compromisso gravado como o PHP grava (fim antes do início) e o
 *    vencimento com a emissão depois do vencimento: renomear sem mexer nas
 *    horas ou nas datas grava (o PUT sai e responde 200).
 *
 * Os registros ficam em abril de 2031 (longe do mês corrente que os outros
 * specs contam) e são apagados no fim.
 */
import { expect, test } from '@playwright/test';
import { RH_E2E } from './apoio/rh';
import { entrar, vigiar } from './apoio/telas';
import { aviso, comBanco, linha } from './apoio/telasManutencao';

const MARCA = 'Correção 6b (e2e)';
const DIA = '2031-04-21';

async function apagar(): Promise<void> {
  await comBanco(async (pool) => {
    await pool.query('DELETE FROM rh_schedules WHERE title LIKE ?', [`%${MARCA}%`]);
    await pool.query('DELETE FROM rh_expirations WHERE title LIKE ?', [`%${MARCA}%`]);
  });
}

async function idDaAna(): Promise<number> {
  const l = await linha<{ id: number }>('SELECT id FROM rh_employees WHERE cpf = ?', [
    RH_E2E.funcionarios.ana.cpf.replace(/\D/g, ''),
  ]);
  if (!l) throw new Error('funcionária do e2e não encontrada');
  return Number(l.id);
}

test.beforeAll(apagar);
test.afterAll(apagar);

test('compromisso das 23:00 às 00:30: pede "Termina no dia seguinte", grava marcado e a agenda mostra o dia seguinte (web1-07)', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  const pedidos: string[] = [];
  page.on('response', (r) => {
    if (['POST', 'PUT'].includes(r.request().method()) && /\/api\/rh\/agenda/.test(r.url()))
      pedidos.push(`${r.request().method()} ${r.status()}`);
  });
  await entrar(page, 'rhCompleto');
  await page.goto(`/app/rh/agenda/novo?data=${DIA}`);
  const titulo = `Plantão noturno ${MARCA}`;
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Hora Início').fill('23:00');
  const caixa = page.getByLabel('Termina no dia seguinte');
  await expect(caixa).toHaveCount(0);
  await page.getByLabel('Hora Fim').fill('00:30');
  await expect(caixa).toBeVisible();
  await expect(caixa).not.toBeChecked();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  const alerta = page.getByRole('alert');
  await expect(alerta).toContainText('Termina no dia seguinte');
  await expect(alerta).toBeFocused();
  await expect(page).toHaveURL(/\/rh\/agenda\/novo/);
  expect(pedidos).toEqual([]);

  await caixa.check();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Compromisso cadastrado com sucesso.')).toBeVisible();
  await expect(page).toHaveURL(/\/rh\/agenda\?mes=2031-04$/);
  expect(pedidos).toEqual(['POST 200']);
  const gravado = await linha<{ event_time: string; end_time: string }>(
    'SELECT event_time, end_time FROM rh_schedules WHERE title = ?',
    [titulo],
  );
  expect(gravado).toEqual({ event_time: '23:00:00', end_time: '00:30:00' });
  const lista = page.getByRole('table', { name: /Compromissos de/ });
  await expect(lista.getByRole('row', { name: titulo })).toContainText('23:00 – 00:30 (dia seguinte)');

  // Reaberto para editar: a caixa já vem marcada (o gravado termina no dia seguinte).
  await lista.getByRole('button', { name: titulo }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Editar' }).click();
  await expect(page.getByRole('heading', { name: 'Editar Compromisso', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Termina no dia seguinte')).toBeChecked();
  vigia.conferir();
});

test('registros antigos gravados pelo PHP com a ordem invertida continuam editáveis sem mexer nas horas e datas (web1-07)', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  const ana = await idDaAna();
  const antigo = `Antigo do PHP ${MARCA}`;
  const venc = `Vencimento antigo ${MARCA}`;
  await comBanco(async (pool) => {
    await pool.query(
      `INSERT INTO rh_schedules (employee_id, title, event_date, event_time, end_time, event_type, color)
       VALUES (?, ?, '2031-04-22', '15:00:00', '09:00:00', 'compromisso', '#0d6efd')`,
      [ana, antigo],
    );
    await pool.query(
      `INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, alert_days)
       VALUES (?, 'outro', ?, '2031-05-01', '2031-01-01', 30)`,
      [ana, venc],
    );
  });
  const idCompromisso = Number(
    (await linha<{ id: number }>('SELECT id FROM rh_schedules WHERE title = ?', [antigo]))!.id,
  );
  const idVencimento = Number(
    (await linha<{ id: number }>('SELECT id FROM rh_expirations WHERE title = ?', [venc]))!.id,
  );
  const pedidos: string[] = [];
  page.on('response', (r) => {
    if (r.request().method() === 'PUT' && /\/api\/rh\/(agenda|vencimentos)\//.test(r.url()))
      pedidos.push(`${new URL(r.url()).pathname.split('/api/rh/')[1]} ${r.status()}`);
  });
  await entrar(page, 'rhCompleto');

  await page.goto(`/app/rh/agenda/${idCompromisso}`);
  await expect(page.getByLabel('Hora Início')).toHaveValue('15:00');
  await expect(page.getByLabel('Hora Fim')).toHaveValue('09:00');
  await page.getByLabel('Título').fill(`Antigo renomeado ${MARCA}`);
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(aviso(page, 'Compromisso atualizado.')).toBeVisible();
  expect(
    await linha<{ title: string; event_time: string; end_time: string }>(
      'SELECT title, event_time, end_time FROM rh_schedules WHERE id = ?',
      [idCompromisso],
    ),
  ).toEqual({ title: `Antigo renomeado ${MARCA}`, event_time: '15:00:00', end_time: '09:00:00' });

  await page.goto(`/app/rh/vencimentos/${idVencimento}`);
  await expect(page.getByLabel('Data de Emissão')).toHaveValue('2031-05-01');
  await page.getByLabel('Título').fill(`Vencimento renomeado ${MARCA}`);
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page).toHaveURL(/\/rh\/vencimentos(\?|$)/);
  expect(
    await linha<{ title: string }>('SELECT title FROM rh_expirations WHERE id = ?', [idVencimento]),
  ).toEqual({ title: `Vencimento renomeado ${MARCA}` });
  expect(pedidos).toEqual([`agenda/${idCompromisso} 200`, `vencimentos/${idVencimento} 200`]);
  vigia.conferir();
});
