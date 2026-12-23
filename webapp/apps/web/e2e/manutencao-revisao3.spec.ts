/**
 * Manutenção (parte a) — regressões da correção das correções nas telas
 * (docs/porte-manutencao.md §16.12), com o gesto da pessoa:
 *
 *  - web1-01: o "Editar Equipamento" reaberto mostra o que está gravado agora,
 *    não o formulário de uma visita anterior; salvar não desfaz a outra tela;
 *  - web1-02: duas abas — a OS reaberta numa aba não começa com o que a outra
 *    já trocou (nem por um instante, enquanto o detalhe novo não chega);
 *  - web1-03: o setor do endereço aparece no seletor mesmo quando as opções
 *    chegam depois da lista, e uma nova busca por texto não o perde;
 *  - web1-04: Esc ou clique no fundo com algo digitado perguntam antes de
 *    descartar; sem nada digitado, fecham direto;
 *  - web1-05: o código com letras ("SN-AB-0042") fica como foi digitado e acha
 *    o equipamento; os 12 dígitos continuam em blocos de 4;
 *  - web1-06: a Nova OS aberta para um equipamento que não está ativo avisa e
 *    não guarda um equipamento escondido;
 *  - web1-07: no QR do local, o "Registrado!" recebe o foco e uma região viva
 *    que já estava na página anuncia o resultado.
 */
import { expect, test, type Page } from '@playwright/test';
import { Manutencao } from '@unificar/shared';
import { MAN, TOKENS, idDoEquipamento } from './apoio/manutencao';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso, comBanco, linha } from './apoio/telasManutencao';

const M = Manutencao.MENSAGENS_MANUTENCAO;
const E = MAN.equipamentos;

/** Cria uma OS pela API (com a sessão da página) e devolve o id. */
async function novaOs(page: Page, titulo: string): Promise<number> {
  const r = await chamarApi(page, 'POST', '/manutencao/os', {
    titulo,
    tipo: 'corrective',
    prioridade: 'medium',
  });
  expect(r.status, JSON.stringify(r.json)).toBeLessThan(300);
  return (r.json as { id: number }).id;
}

test('web1-01: o formulário do equipamento reaberto vem do banco; salvar não desfaz a outra tela', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A bomba: nenhum outro e2e grava o formulário dela (o MAN-05 grava o do
  // ar-condicionado e, rodando ao mesmo tempo, desfaria o fabricante daqui).
  const id = await comBanco((pool) => idDoEquipamento(pool, E.bomba));
  const antes = await linha<{ manufacturer: string | null; model: string | null }>(
    'SELECT manufacturer, model FROM man_equipment WHERE id = ?',
    [id],
  );
  await entrar(page, 'manGestor');
  try {
    await page.goto(`/app/manutencao/equipamentos/${id}/editar`);
    await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toBeVisible();
    await expect(page.getByLabel('Fabricante', { exact: true })).toHaveValue(antes?.manufacturer ?? '');
    // Sai pela própria tela (navegação do app, o cache da visita fica)...
    await page.getByRole('link', { name: 'Voltar', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos$/);
    // A lista desenhada e o formulário fora da tela: a navegação vai numa
    // transição e o endereço muda antes de a tela trocar.
    await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toHaveCount(0);
    // ...outra tela grava o fabricante...
    const outro = unico('Fabricante gravado por outra tela');
    await comBanco((pool) =>
      pool.query('UPDATE man_equipment SET manufacturer = ? WHERE id = ?', [outro, id]),
    );
    // ...e a pessoa volta ao formulário: ele mostra o que está gravado agora.
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toBeVisible();
    await expect(page.getByLabel('Fabricante', { exact: true })).toHaveValue(outro);
    await page.getByLabel('Modelo', { exact: true }).fill('Modelo trocado (e2e)');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(aviso(page, 'Equipamento atualizado!')).toBeVisible();
    const gravado = await linha<{ manufacturer: string; model: string }>(
      'SELECT manufacturer, model FROM man_equipment WHERE id = ?',
      [id],
    );
    expect(gravado).toEqual({ manufacturer: outro, model: 'Modelo trocado (e2e)' });
  } finally {
    await comBanco((pool) =>
      pool.query('UPDATE man_equipment SET manufacturer = ?, model = ? WHERE id = ?', [
        antes?.manufacturer ?? null,
        antes?.model ?? null,
        id,
      ]),
    );
  }
  vigia.conferir();
});

test('web1-02: duas abas — a OS reaberta não começa com o que a outra aba já trocou', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  const id = await novaOs(page, unico('Reaberta em duas abas'));
  // Aba A abre a OS e volta para a lista pelo botão da tela.
  await page.goto(`/app/manutencao/os/${id}`);
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('');
  await page.getByRole('link', { name: 'Voltar', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  // Aba B grava a solução.
  const b = await context.newPage();
  await b.goto(`/app/manutencao/os/${id}`);
  await b.getByLabel('Solução', { exact: true }).fill('Gravado na aba B');
  await b.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(b, 'OS atualizada!')).toBeVisible();
  await b.close();
  // Aba A reabre a OS com a resposta do servidor atrasada: o formulário só
  // aparece com o que está gravado (antes aparecia o detalhe velho do cache,
  // à espera da resposta, e o que a pessoa digitasse ia por cima).
  await page.route(`**/api/manutencao/os/${id}`, async (rota) => {
    if (rota.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
    await rota.fallback();
  });
  // O primeiro valor que o campo mostra é anotado na própria página (um
  // observador do DOM), sem depender do intervalo de espera do teste.
  await page.evaluate(() => {
    const w = window as unknown as { primeiraSolucao?: string };
    const ver = () => {
      const campo = document.getElementById('os-solucao') as HTMLTextAreaElement | null;
      if (campo && w.primeiraSolucao === undefined) w.primeiraSolucao = campo.value;
    };
    new MutationObserver(ver).observe(document.body, { childList: true, subtree: true });
  });
  await page.goBack();
  const solucao = page.getByLabel('Solução', { exact: true });
  await expect(solucao).toHaveValue('Gravado na aba B');
  const primeira = await page.evaluate(
    () => (window as unknown as { primeiraSolucao?: string }).primeiraSolucao,
  );
  expect(primeira).toBe('Gravado na aba B');
  await page.unroute(`**/api/manutencao/os/${id}`);
  vigia.conferir();
});

test('web1-03: o setor do endereço fica no seletor quando as opções chegam depois; buscar texto não o perde', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const setor = await linha<{ id: number }>('SELECT id FROM man_sectors WHERE name = ? LIMIT 1', [
    MAN.setores[0],
  ]);
  expect(setor?.id).toBeTruthy();
  await entrar(page, 'manGestor');
  await page.route('**/api/manutencao/equipamentos/opcoes', async (rota) => {
    await new Promise((r) => setTimeout(r, 1500));
    await rota.fallback();
  });
  await page.goto(`/app/manutencao/equipamentos?setor=${setor?.id}`);
  const seletor = page.getByLabel('Setor', { exact: true });
  await expect(seletor.locator('option')).not.toHaveCount(1);
  await expect(seletor).toHaveValue(String(setor?.id));
  await page.locator('#eq-busca').fill('Monitor');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/busca=Monitor/);
  expect(new URL(page.url()).searchParams.get('setor')).toBe(String(setor?.id));
  await expect(seletor).toHaveValue(String(setor?.id));
  await page.unroute('**/api/manutencao/equipamentos/opcoes');
  vigia.conferir();
});

test('web1-04: Esc ou clique fora com algo digitado perguntam antes de descartar; sem nada, fecham', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/equipamentos');
  const perguntas: string[] = [];
  let resposta: 'aceitar' | 'recusar' = 'recusar';
  page.on('dialog', (d) => {
    perguntas.push(d.message());
    void (resposta === 'aceitar' ? d.accept() : d.dismiss());
  });
  const botao = page.getByRole('button', { name: 'Novo Equipamento' });
  const janela = page.getByRole('dialog', { name: 'Novo Equipamento' });

  // Sem nada digitado: Esc fecha direto, sem pergunta.
  await botao.click();
  await expect(janela).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  expect(perguntas).toEqual([]);

  // Com rascunho: Esc pergunta; "Cancelar" mantém a janela e o texto.
  await botao.click();
  const nome = janela.getByLabel('Nome', { exact: true });
  await nome.pressSequentially('Rascunho que não pode sumir');
  await page.keyboard.press('Escape');
  await expect.poll(() => perguntas.length).toBe(1);
  expect(perguntas[0]).toBe('Descartar o que foi digitado nesta janela?');
  await expect(janela).toBeVisible();
  await expect(nome).toHaveValue('Rascunho que não pode sumir');

  // Clique no fundo (fora da caixa) também pergunta.
  await page.mouse.click(4, 300);
  await expect.poll(() => perguntas.length).toBe(2);
  await expect(janela).toBeVisible();
  await expect(nome).toHaveValue('Rascunho que não pode sumir');

  // Confirmado, fecha; reaberta, começa limpa e sem pergunta pendente.
  resposta = 'aceitar';
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  expect(perguntas).toHaveLength(3);
  await botao.click();
  await expect(janela.getByLabel('Nome', { exact: true })).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  expect(perguntas).toHaveLength(3);

  // O botão "Cancelar" continua fechando direto, mesmo com rascunho.
  await botao.click();
  await janela.getByLabel('Nome', { exact: true }).fill('Outro rascunho');
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await expect(janela).toBeHidden();
  expect(perguntas).toHaveLength(3);
  vigia.conferir();
});

test('web1-05: o código com letras fica como foi digitado e acha o equipamento; 12 dígitos em blocos', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const id = await comBanco((pool) => idDoEquipamento(pool, E.gerador));
  const antes = await linha<{ s: string | null }>(
    'SELECT serial_number AS s FROM man_equipment WHERE id = ?',
    [id],
  );
  await comBanco((pool) =>
    pool.query("UPDATE man_equipment SET serial_number = 'SN-AB-0042' WHERE id = ?", [id]),
  );
  try {
    await entrar(page, 'manGestor');
    await page.goto('/app/manutencao/equipamentos/buscar');
    const campo = page.getByLabel('Código de identificação (12 dígitos)', { exact: true });
    await campo.pressSequentially('123456789012');
    await expect(campo).toHaveValue('1234 5678 9012');
    await campo.fill('');
    await campo.pressSequentially('SN-AB-0042');
    await expect(campo).toHaveValue('SN-AB-0042');
    await campo.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app/manutencao/equipamentos/${id}$`));
  } finally {
    await comBanco((pool) =>
      pool.query('UPDATE man_equipment SET serial_number = ? WHERE id = ?', [antes?.s ?? null, id]),
    );
  }
  vigia.conferir();
});

test('web1-06: Nova OS para equipamento que não está ativo avisa e fica sem equipamento escondido', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const parado = await comBanco((pool) => idDoEquipamento(pool, E.ventilador));
  const ativo = await comBanco((pool) => idDoEquipamento(pool, E.monitor));
  await entrar(page, 'manGestor');
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });

  await page.goto(`/app/manutencao/os?nova=1&equipamento=${parado}`);
  await expect(janela).toBeVisible();
  await expect(janela.getByText(M.equipamentoNaoAtivoNaNovaOs)).toBeVisible();
  const seletor = janela.getByLabel('Equipamento (opcional)', { exact: true });
  await expect(seletor).toHaveValue('');
  await expect(seletor).toHaveAttribute('aria-describedby', 'nova-equipamento-aviso');

  await page.goto(`/app/manutencao/os?nova=1&equipamento=${ativo}`);
  await expect(janela).toBeVisible();
  await expect(janela.getByLabel('Equipamento (opcional)', { exact: true })).toHaveValue(String(ativo));
  await expect(janela.getByText(M.equipamentoNaoAtivoNaNovaOs)).toHaveCount(0);
  vigia.conferir();
});

test('web1-07: QR do local — o "Registrado!" recebe o foco e a região viva anuncia o resultado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await page.goto(`/app/publico/manutencao/local?token=${TOKENS.local}`);
  await expect(page.getByRole('heading', { name: MAN.locais.ativo })).toBeVisible();
  // A região viva já existe (vazia) antes do toque: só assim o leitor de tela lê o que entra nela.
  const anuncio = page.locator('#man-anuncio');
  await expect(anuncio).toHaveAttribute('aria-live', 'polite');
  await expect(anuncio).toHaveText('');
  await page.getByRole('button', { name: /Limpeza/ }).click();
  const titulo = page.getByRole('heading', { name: 'Registrado!' });
  await expect(titulo).toBeVisible();
  await expect(titulo).toBeFocused();
  await expect(anuncio).toContainText(
    /Registrado! Solicitacao de limpeza registrada \(OS \S+\) para o local/,
  );
  vigia.conferir();
});
