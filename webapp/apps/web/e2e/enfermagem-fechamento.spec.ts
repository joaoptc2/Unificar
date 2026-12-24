/**
 * Busca Fonada da CCIH — conferência final (docs/porte-enfermagem.md §19):
 * cada endereço antigo do módulo (`index.php?m=enfermagem&page=…`, EF85)
 * abre no navegador uma tela que existe, com os filtros sem texto aplicados
 * e sem a busca, o procedimento e o médico (XE3); `page` desconhecido e o
 * painel da Administração (que o módulo não tem) ficam sem destino. É o
 * "um e2e abre cada destino" do plano (migracao-total.md §7.5), que o teste
 * do tradutor na integração (só o mapa) não cobre.
 *
 * O caminho é o do sino: a notificação com o link no formato do PHP, aberta
 * pela API do núcleo, que traduz (o módulo não notifica; a rota dos
 * endereços antigos da etapa 11 usa a mesma função). Metade dos links é
 * relativa e metade absoluta, como o PHP grava. As notificações entram já
 * lidas, para não aparecerem no sino dos outros testes da mesma conta, e
 * saem no fim.
 */
import { expect, test } from '@playwright/test';
import { Enfermagem } from '@unificar/shared';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { MEDICO_E2E, PACIENTES, PREFIXO_ENF, idDaCirurgia, mesDoLote } from './apoio/enfermagem';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const TITULO = `${PREFIXO_ENF}endereço antigo`;

test('EF85: cada endereço antigo da Enfermagem abre a tela certa, com os filtros e sem a busca (XE3)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  const origem = new URL(page.url()).origin;
  const { mes, ano } = mesDoLote();
  const vermelho = await idDaCirurgia(PACIENTES.vermelho);
  const enc = encodeURIComponent;

  type Caso = {
    q: string;
    url: RegExp;
    titulo: string | RegExp;
    conferir?: () => Promise<void>;
  };
  const casos: Caso[] = [
    { q: '', url: /\/app\/enfermagem$/, titulo: 'Painel — Busca Fonada' },
    { q: '&page=PAINEL', url: /\/app\/enfermagem$/, titulo: 'Painel — Busca Fonada' },
    {
      // A busca, o procedimento e o médico do endereço antigo nunca chegam à tela.
      q: `&page=pacientes&status=em_andamento&q=${enc(PACIENTES.andamento)}&proc=RINOPLASTIA&medico=${enc(MEDICO_E2E)}`,
      url: /\/enfermagem\/pacientes\?status=em_andamento$/,
      titulo: /^Pacientes/,
      conferir: async () => {
        await expect(page.getByLabel('Status')).toHaveValue('em_andamento');
        await expect(page.getByLabel('Buscar')).toHaveValue('');
        await expect(page.getByRole('link', { name: PACIENTES.andamento, exact: true })).toBeVisible();
        expect(page.url()).not.toMatch(/q=|proc=|medico=|RINOPLASTIA|Bruno/);
      },
    },
    {
      q: '&page=pacientes&alerta=vermelho&protese=0',
      url: /\/enfermagem\/pacientes\?alerta=vermelho&protese=0$/,
      titulo: /^Pacientes/,
      conferir: async () => {
        await expect(page.getByLabel('Alerta')).toHaveValue('vermelho');
        await expect(page.getByLabel('Prótese')).toHaveValue('0');
        await expect(page.getByRole('link', { name: PACIENTES.vermelho, exact: true })).toBeVisible();
      },
    },
    {
      q: `&page=pacientes&mes=${mes}&ano=${ano}&p=2`,
      url: new RegExp(`/enfermagem/pacientes\\?mes=${mes}&ano=${ano}&p=2$`),
      titulo: /^Pacientes/,
      conferir: async () => {
        await expect(page.getByLabel('Mês', { exact: true })).toHaveValue(String(mes));
        await expect(page.getByLabel('Ano', { exact: true })).toHaveValue(String(ano));
        await expect(
          page.getByRole('navigation', { name: 'Páginas da lista' }).locator('[aria-current="page"]'),
        ).toHaveText(/^2 \/ \d+$/);
      },
    },
    {
      q: `&page=paciente&id=${vermelho}`,
      url: new RegExp(`/enfermagem/cirurgias/${vermelho}$`),
      titulo: PACIENTES.vermelho,
    },
    {
      q: `&page=editar&id=${vermelho}`,
      url: new RegExp(`/enfermagem/cirurgias/${vermelho}/editar$`),
      titulo: 'Editar cirurgia',
    },
    { q: '&page=editar', url: /\/enfermagem\/cirurgias\/nova$/, titulo: 'Nova cirurgia' },
    {
      q: `&page=relatorio&mes=${mes}&ano=${ano}`,
      url: new RegExp(`/enfermagem/relatorio\\?mes=${mes}&ano=${ano}$`),
      titulo: 'Relatório de indicadores',
      conferir: async () => {
        await expect(page.locator('[data-teste="periodo-do-relatorio"]')).toHaveText(
          `Relatório de ${Enfermagem.MESES[mes - 1]} de ${ano}`,
        );
      },
    },
    { q: '&page=roteiro', url: /\/enfermagem\/roteiro$/, titulo: 'Roteiro da ligação' },
    { q: '&page=importar&modelo=1', url: /\/enfermagem\/importar$/, titulo: 'Importar cirurgias' },
    { q: '&page=config', url: /\/enfermagem\/listas$/, titulo: 'Listas' },
  ];
  // Sem tela equivalente: o sino não leva a lugar nenhum.
  const semDestino = ['index.php?m=enfermagem&page=xpto', 'index.php?m=admin&a=module&slug=enfermagem'];

  const banco = abrirBanco();
  const ids: number[] = [];
  try {
    await banco.pool.query('DELETE FROM notifications WHERE title LIKE ?', [`${TITULO}%`]);
    const usuario = (
      (await banco.pool.query('SELECT id FROM users WHERE username = ?', [
        CONTAS.enfCcih.usuario,
      ])) as unknown as [{ id: number }[]]
    )[0][0]!.id;
    const links = [
      ...casos.map((c, k) => `${k % 2 ? `${origem}/` : ''}index.php?m=enfermagem${c.q}`),
      ...semDestino,
    ];
    for (const [k, link] of links.entries()) {
      const [r] = (await banco.pool.query(
        "INSERT INTO notifications (user_id, module, type, title, link, read_at) VALUES (?, 'enfermagem', 'info', ?, ?, NOW())",
        [usuario, `${TITULO} ${k}`, link],
      )) as unknown as [{ insertId: number }];
      ids.push(r.insertId);
    }

    for (const [k, caso] of casos.entries()) {
      const aberta = await chamarApi(page, 'POST', `/notificacoes/${ids[k]}/abrir`);
      expect(aberta.status, caso.q).toBe(200);
      const destino = (aberta.json as { destino: string | null }).destino;
      expect(destino, caso.q).toMatch(/^\/app\/enfermagem/);
      expect(destino, caso.q).not.toMatch(/q=|proc=|medico=/);
      await page.goto(destino!);
      expect(new URL(page.url()).origin).toBe(origem);
      await expect(page, caso.q).toHaveURL(caso.url);
      await expect(page.getByRole('heading', { level: 1, name: caso.titulo }), caso.q).toBeVisible();
      await expect(page.getByText(/não encontrad|não tem permissão/i), caso.q).toHaveCount(0);
      await caso.conferir?.();
    }
    for (const [k, link] of semDestino.entries()) {
      const aberta = await chamarApi(page, 'POST', `/notificacoes/${ids[casos.length + k]}/abrir`);
      expect(aberta.status, link).toBe(200);
      expect((aberta.json as { destino: string | null }).destino, link).toBeNull();
    }
  } finally {
    if (ids.length) await banco.pool.query('DELETE FROM notifications WHERE id IN (?)', [ids]);
    await banco.encerrar();
  }
  vigia.conferir();
});
