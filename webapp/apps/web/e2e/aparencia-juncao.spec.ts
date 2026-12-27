/**
 * Junção da etapa 4 (Aparência) no branch principal: as telas da Manutenção
 * (parte a) e do Planejamento chegaram ao principal antes do tema da marca
 * existir no app. Aqui elas passam pelo tema que a Aparência publica — modo
 * claro, escuro e "seguir o aparelho" com o aparelho escuro — sem texto abaixo
 * de 4,5:1 (3:1 no texto grande), inclusive a página pública do QR, o Gantt, o
 * quadro scrum com o burndown aberto e o editor de diagramas com alterações por
 * salvar. E o burndown desenha com as cores do tema (coresDoTema, AP23), não
 * com as fixas do PHP, e as relê quando a pessoa troca o tema. Na junção da
 * etapa 3, as telas da Conta e da Administração passam pela mesma medida; na
 * da etapa 5, as da Busca Fonada da CCIH; na da etapa 2, as dos Documentos
 * (parte 2) — Dashboard, indicadores, lançamento, importação e planos de
 * ação — e os gráficos deles, que desenham com coresDoTema e redesenham
 * quando a paleta muda, inclusive no modo automático. Na da etapa 10, as da
 * Comunicação (lista de canais, mensagens, thread, fixadas, membros,
 * explorar, novo/editar canal, configurações, conversa direta, busca e a
 * configuração na Administração) com o tema escuro de verdade, no lugar do
 * tema simulado do vc-web-01 (docs/porte-chat.md §19.9). Na da etapa 7b, as
 * da Manutenção parte (b) — Painel, Preventivas, Calibração, Calendário,
 * Estoque e a peça, Técnicos, Limpeza, Inspeções, Indicadores, Mapa de calor
 * e ANVISA —, com um setor na barra amarela do mapa de calor (o número
 * escuro do PDM123 dentro do AA com a paleta escura de verdade). Na da
 * etapa 6a, as do RH (parte a) — lista, formulário, ficha com as abas,
 * impressão, treinamentos e as abas da Administração › RH —, com a paleta
 * conferida em cada tela. Na da etapa 6b, as do RH (parte b) — vencimentos
 * (lista e formulário), Agenda com a grade do mês (a mesma do calendário da
 * Manutenção, componentes/GradeDoMes.tsx), Férias, escala semanal, mensal e
 * impressa, painel de vacinas, solicitações, aba Vacinas da ficha e o
 * catálogo de vacinas na Administração —, também com a paleta conferida.
 * Na da etapa 6c, as do RH (parte c) com o shell — comunicados, pesquisas,
 * recrutamento, banco de talentos, onboarding, aniversariantes (com o cartaz
 * A4 e a aba da Administração), as denúncias da comissão e o portal da
 * funcionária (ler o comunicado, responder a pesquisa). As páginas sem shell
 * da parte (c) — o canal de denúncias e as públicas do recrutamento, em 1280
 * e 390 px — e os estados que a revisão da (c) mediu à parte (balão da
 * comissão, "Encerrar", barra do cartaz) continuam nos specs próprios
 * (aparencia-rh-parte-c*.spec.ts), que a junção estendeu aos três modos:
 * movê-los para cá duplicaria a abertura das larguras e dos estados sem
 * ganho de cobertura. Na da etapa 6d, a lista de comunicados passa a ter um
 * rascunho (o cartão sem a opacidade do PHP, XR246 da parte c); as telas da
 * parte (d) — Minha Área com as oito abas e o cartão Pendências,
 * Solicitações, Brindes, Dashboard com o alerta de denúncias e a busca
 * Ctrl+K com o grupo Candidatos — ficam no aparencia-rh-parte-d.spec.ts,
 * com a mesma medida (apoio/contraste.ts), os mesmos três modos e a mesma
 * prova da paleta (--portal-esquema) em cada tela
 * (docs/porte-rh-parte-d.md §15.5 diz por quê).
 *
 * Muda a marca do banco do e2e (theme_mode, theme_toggle): roda no projeto
 * `exclusivos` (o nome começa por "aparencia"), guarda a marca antes e a
 * devolve no fim (apoio/aparencia.ts).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { Administracao } from '@unificar/shared';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { acaoDaMensagem, criarCanal, idDe, limparChat } from './apoio/chat';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import type { NomeConta } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { idDaCirurgia, PACIENTES } from './apoio/enfermagem';
import { INDICADORES_SEMEADOS, idDoIndicador } from './apoio/indicadores';
import { idDaOs, idDoEquipamento, MAN, TOKENS } from './apoio/manutencao';
import { RH_E2E } from './apoio/rh';
import { entrarC, idsRhC, type ContaC } from './apoio/rhParteC';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const TELA = { width: 1400, height: 1000 };

/**
 * A guarda da marca num servidor de fora (achado R8-01 da junção da etapa 8).
 * No ensaio do VPS (E2E_URL) a API guarda a marca por MARCA_CACHE_MS (2 s no
 * webapp.env), uma entrada por unidade, e este arquivo grava a marca direto
 * no banco, por fora da trava que esquece a entrada: a primeira tela aberta
 * logo depois ainda vinha com a paleta do caso anterior. Era a "corrida da
 * guarda de 2 s" que derrubava um caso diferente a cada rodada do ensaio e,
 * com o describe em série, todos os seguintes. Uma entrada lida antes da
 * gravação vence no máximo MARCA_CACHE_MS depois dela: esperar isso basta, e
 * a paleta de cada tela continua conferida. No e2e local a guarda é 0
 * (playwright.config.ts) e nada espera.
 */
const GUARDA_DA_MARCA_MS = EXTERNO ? 2_000 + 250 : 0;
async function gravarMarca(chave: string, valor: string | null): Promise<void> {
  await gravarChaveDaMarca(banco.pool, chave, valor);
  if (GUARDA_DA_MARCA_MS > 0) await new Promise((r) => setTimeout(r, GUARDA_DA_MARCA_MS));
}

/** OSs a mais (cópias da OS em andamento) para a lista ter duas páginas (20 por página, MA20). */
const PREFIXO_OS = 'E2E-J4-';
/** Setores do mapa de calor (junção da 7b): um com o dobro do outro, que fica na barra amarela. */
const PREFIXO_SETOR = 'E2E J7b setor ';

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  // A paginação da lista de OS também é medida (o link da página 2 ficava em
  // 4,2:1 no tema escuro): com 21 cópias a lista passa de uma página.
  const base = await idDaOs(banco.pool, MAN.os.emAndamento);
  await banco.pool.query(
    `INSERT INTO man_service_orders
       (hospital_id, equipment_id, os_number, type, priority, status, title, created_by, created_at)
     SELECT o.hospital_id, o.equipment_id, CONCAT(?, s.seq), o.type, o.priority, o.status,
            CONCAT('E2E junção, página ', s.seq), o.created_by, NOW()
       FROM man_service_orders o JOIN seq_1_to_21 s
      WHERE o.id = ?`,
    [PREFIXO_OS, base],
  );
  // O mapa de calor (MA261, PDM123): um setor com o dobro das OS do maior que já
  // existe e outro com a metade dele, na faixa de 40% a 74% (bg-warning).
  const [maior] = (await banco.pool.query(
    `SELECT COALESCE(MAX(n), 0) AS n FROM (
       SELECT COUNT(*) AS n FROM man_service_orders o JOIN man_equipment e ON e.id = o.equipment_id
        WHERE o.created_at >= NOW() - INTERVAL 30 DAY GROUP BY e.sector_id) t`,
  )) as unknown as [{ n: number }[]];
  const meio = Number(maior[0]?.n ?? 0) + 1;
  for (const [sufixo, n] of [
    ['cheio', meio * 2],
    ['meio', meio],
  ] as const) {
    const [s] = (await banco.pool.query(
      'INSERT INTO man_sectors (hospital_id, name) VALUES ((SELECT MIN(id) FROM man_hospitals), ?)',
      [PREFIXO_SETOR + sufixo],
    )) as unknown as [{ insertId: number }];
    const [e] = (await banco.pool.query(
      'INSERT INTO man_equipment (hospital_id, name, sector_id) VALUES ((SELECT MIN(id) FROM man_hospitals), ?, ?)',
      [PREFIXO_SETOR + sufixo, s.insertId],
    )) as unknown as [{ insertId: number }];
    await banco.pool.query(
      `INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title, created_at)
       SELECT (SELECT MIN(id) FROM man_hospitals), ?, CONCAT(?, ?, '-', seq), 'corrective', 'low', 'open',
              'E2E junção 7b', NOW()
         FROM seq_1_to_${n}`,
      [e.insertId, PREFIXO_OS, sufixo],
    );
  }
});

test.afterAll(async () => {
  try {
    await banco.pool.query('DELETE FROM man_service_orders WHERE os_number LIKE ?', [`${PREFIXO_OS}%`]);
    await banco.pool.query('DELETE FROM man_equipment WHERE name LIKE ?', [`${PREFIXO_SETOR}%`]);
    await banco.pool.query('DELETE FROM man_sectors WHERE name LIKE ?', [`${PREFIXO_SETOR}%`]);
    await limparChat(banco.pool);
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

async function criar(page: Page, caminho: string, corpo: unknown): Promise<number> {
  const r = await chamarApi(page, 'POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

/** 'AAAA-MM-DD' de n dias atrás, em São Paulo (o "hoje" do servidor). */
function diasAtras(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
}

interface Dados {
  quadro: number;
  plano: number;
  diagrama: number;
}

/** Um quadro scrum com sprint e pontos (um cartão concluído), um plano com datas e um diagrama. */
async function prepararPlanejamento(page: Page): Promise<Dados> {
  const quadro = await criar(page, '/planejamento/quadros', {
    nome: unico('Quadro junção'),
    tipo: 'scrum',
    usaPontos: true,
    sprintDias: 10,
    sprintInicio: diasAtras(3),
  });
  const q = (await chamarApi(page, 'GET', `/planejamento/quadros/${quadro}`)).json as {
    colunas: { id: number; concluida: boolean }[];
  };
  const inicial = q.colunas[0]!.id;
  const feita = q.colunas.find((c) => c.concluida)?.id ?? q.colunas[q.colunas.length - 1]!.id;
  for (const [titulo, pontos] of [
    ['Cartão aberto', 5],
    ['Cartão feito', 3],
  ] as const) {
    const r = await chamarApi(page, 'POST', `/planejamento/quadros/${quadro}/cartoes`, {
      titulo,
      colunaId: titulo === 'Cartão feito' ? feita : inicial,
      pontos,
      prioridade: 'high',
      etiquetas: 'junção',
      prazo: diasAtras(-5),
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
  }
  const plano = await criar(page, '/planejamento/planos', {
    titulo: unico('Plano junção'),
    inicio: diasAtras(30),
    fim: diasAtras(-60),
  });
  for (const [titulo, tipo, ini, fim] of [
    ['Objetivo da junção', 'objective', 30, -60],
    ['Ação da junção', 'action', 10, -20],
  ] as const) {
    const item = await criar(page, `/planejamento/planos/${plano}/itens`, { titulo, tipo });
    const r = await chamarApi(page, 'PUT', `/planejamento/itens/${item}`, {
      titulo,
      inicio: diasAtras(ini),
      prazo: diasAtras(fim),
      progresso: 40,
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
  }
  const diagrama = await criar(page, '/planejamento/diagramas', { titulo: unico('Diagrama junção') });
  return { quadro, plano, diagrama };
}

let dados: Dados | null = null;

/** As telas da Manutenção (parte a) medidas, com o gestor do módulo. */
async function telasDaManutencao(): Promise<string[]> {
  const os = await idDaOs(banco.pool, MAN.os.emAndamento);
  const equipamento = await idDoEquipamento(banco.pool, MAN.equipamentos.monitor);
  return [
    '/app/manutencao/equipamentos',
    `/app/manutencao/equipamentos/${equipamento}`,
    `/app/manutencao/equipamentos/${equipamento}/editar`,
    '/app/manutencao/os',
    `/app/manutencao/os/${os}`,
    '/app/manutencao/locais-qr',
    '/app/manutencao/notificacoes',
    '/app/admin/manutencao/setores',
  ];
}

/** As telas da Manutenção (parte b), com o gestor do módulo (junção da etapa 7b). */
async function telasDaManutencaoB(): Promise<string[]> {
  const equipamento = await idDoEquipamento(banco.pool, MAN.equipamentos.monitor);
  const [pecas] = (await banco.pool.query(
    'SELECT id FROM man_parts WHERE name = ? ORDER BY id DESC LIMIT 1',
    [MAN.pecas.filtro],
  )) as unknown as [{ id: number }[]];
  return [
    '/app/manutencao/painel',
    '/app/manutencao/preventivas',
    '/app/manutencao/calibracao',
    `/app/manutencao/calibracao/executar?equipamento=${equipamento}`,
    '/app/manutencao/calendario',
    '/app/manutencao/estoque',
    `/app/manutencao/estoque/${pecas[0]!.id}`,
    '/app/manutencao/tecnicos',
    '/app/manutencao/limpeza',
    '/app/manutencao/limpeza/checklists',
    '/app/manutencao/limpeza/registrar',
    '/app/manutencao/inspecoes',
    '/app/manutencao/inspecoes/rotas',
    '/app/manutencao/indicadores',
    '/app/manutencao/mapa-de-calor',
    '/app/manutencao/anvisa',
  ];
}

const MODOS = [
  { modo: 'claro', aparelho: 'light', esquema: 'claro' },
  { modo: 'escuro', aparelho: 'light', esquema: 'escuro' },
  { modo: 'auto', aparelho: 'dark', esquema: 'escuro' },
] as const;

/** A paleta que a folha da marca aplicou (--portal-esquema). */
const esquemaNaTela = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--portal-esquema').trim());

async function medirTela(page: Page, caminho: string, escopo: string, espera = escopo): Promise<string[]> {
  await page.goto(caminho);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(espera).first()).toBeVisible();
  return abaixoDoMinimo(await medirContraste(page, escopo)).map((m) => `${caminho}: ${m.onde} ${m.razao}:1`);
}

async function abrir(browser: Browser, aparelho: 'light' | 'dark', conta: NomeConta) {
  const contexto = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrar(page, conta);
  return { contexto, vigia, page };
}

for (const { modo, aparelho, esquema } of MODOS) {
  test(`Manutenção no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo de 4,5:1, inclusive a página pública`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'manGestor');
    const falhas: string[] = [];
    for (const caminho of await telasDaManutencao()) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
      if (caminho === '/app/manutencao/os') {
        await expect(page.locator('.man-paginacao a', { hasText: /^2$/ })).toBeVisible();
      }
    }
    // A página pública do QR (sem sessão, corpo man-publico).
    const publico = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
    const anonima = await publico.newPage();
    falhas.push(
      ...(await medirTela(anonima, `/app/publico/manutencao/local?token=${TOKENS.local}`, 'body')),
      ...(await medirTela(
        anonima,
        `/app/publico/manutencao/local?token=${TOKENS.local}&v=manutencao`,
        'body',
      )),
      ...(await medirTela(anonima, `/app/publico/manutencao/rastrear?token=${TOKENS.rastreio}`, 'body')),
    );
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await publico.close();
    await contexto.close();
  });

  test(`Manutenção (parte b) no tema ${modo} (aparelho ${aparelho}): painel, preventivas, calibração, calendário, estoque, técnicos, limpeza, inspeções, indicadores, mapa de calor e ANVISA sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'manGestor');
    const falhas: string[] = [];
    for (const caminho of await telasDaManutencaoB()) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
      if (caminho === '/app/manutencao/mapa-de-calor') {
        // PDM123: a barra amarela existe e o número dela entrou na medida acima.
        const barra = page
          .locator('tbody tr')
          .filter({ hasText: `${PREFIXO_SETOR}meio` })
          .locator('.progress-bar');
        await expect(barra).toHaveClass(/bg-warning/);
      }
    }
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });

  test(`Planejamento no tema ${modo} (aparelho ${aparelho}): painel, plano com Gantt, quadro com burndown e editor sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'plaGestor');
    dados ??= await prepararPlanejamento(page);
    const falhas: string[] = [];
    for (const caminho of [
      '/app/planejamento',
      '/app/planejamento/planos',
      '/app/planejamento/quadros',
      '/app/planejamento/diagramas',
      '/app/planejamento/modelos',
      `/app/planejamento/planos/${dados.plano}`,
    ]) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
    }
    // O Gantt do plano.
    await page.getByRole('tab', { name: 'Gantt' }).click();
    await expect(page.locator('.plan-gantt-bar').first()).toBeVisible();
    falhas.push(
      ...abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `Gantt: ${m.onde} ${m.razao}:1`),
    );
    // O quadro scrum com o burndown aberto.
    falhas.push(...(await medirTela(page, `/app/planejamento/quadros/${dados.quadro}`, 'main')));
    await page.getByRole('button', { name: 'Burndown' }).click();
    await expect(page.locator('#burndownCard svg polyline')).toBeVisible();
    falhas.push(
      ...abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `burndown: ${m.onde} ${m.razao}:1`),
    );
    // O editor de diagramas, salvo e com alterações por salvar (botão e estado em laranja no PHP).
    falhas.push(...(await medirTela(page, `/app/planejamento/diagramas/${dados.diagrama}/editar`, 'main')));
    const estado = page.locator('[data-teste="estado-do-editor"]');
    await expect(estado).toHaveText('Salvo (v1)');
    await page.getByRole('button', { name: 'Inserir Processo' }).click();
    await expect(estado).toHaveText('Alterações não salvas');
    falhas.push(
      ...abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `editor sujo: ${m.onde} ${m.razao}:1`),
    );
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}

/**
 * Conta e Administração (junção da etapa 3, revisão rev3-09): as telas novas
 * da etapa 3 — perfil, senha e 2FA, recuperação de senha, usuários, ficha de
 * permissões, grupos, módulos, configurações, atualizações, checkup, backup e
 * as sete abas do E-mail (com a fila mostrando pendente esperando a próxima
 * tentativa, falha e enviada) — nos três modos do tema, sem texto abaixo de
 * 4,5:1 (3:1 no grande).
 */
const FILA_J3 = 'juncao3.e2e@example.com';
/**
 * Contas a mais (junção da etapa 6a) para a lista de usuários ter sempre duas
 * páginas: com as contas do RH ela passou de uma página e o item ativo da
 * paginação caiu a 3,92:1 no tema escuro; a paginação passa a ser medida
 * sempre, com quantas contas o banco do e2e tiver.
 */
const PREFIXO_CONTA_J6A = 'e2e_j6a_pagina_';
async function garantirDuasPaginasDeUsuarios(): Promise<void> {
  const [linhas] = (await banco.pool.query('SELECT COUNT(*) AS n FROM users')) as unknown as [
    { n: number }[],
  ];
  const faltam = Math.max(0, Administracao.USUARIOS_POR_PAGINA + 1 - Number(linhas[0]!.n));
  if (faltam === 0) return;
  await banco.pool.query(
    `INSERT INTO users (name, username, email, active)
     SELECT CONCAT('Conta e2e da paginação ', seq), CONCAT(?, seq), CONCAT(?, seq, '@example.com'), 1
       FROM seq_1_to_${faltam}`,
    [PREFIXO_CONTA_J6A, PREFIXO_CONTA_J6A],
  );
}
for (const { modo, aparelho, esquema } of MODOS) {
  test(`Conta e Administração no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo de 4,5:1, inclusive as sete abas do E-mail e a recuperação de senha`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    await banco.pool.query('DELETE FROM mail_queue WHERE to_email = ?', [FILA_J3]);
    await banco.pool.query(
      `INSERT INTO mail_queue (to_email, subject, body_html, status, attempts, reserved_at, last_error, error_code)
       VALUES (?, 'Aviso que espera (e2e)', '<p>x</p>', 'pending', 1, NOW() - INTERVAL 5 MINUTE, 'falha temporária (e2e)', NULL),
              (?, 'Aviso que falhou (e2e)', '<p>x</p>', 'failed', 3, NULL, 'recusado (e2e)', 'SMTP'),
              (?, 'Aviso enviado (e2e)', '<p>x</p>', 'sent', 1, NULL, NULL, NULL)`,
      [FILA_J3, FILA_J3, FILA_J3],
    );
    const [admins] = (await banco.pool.query("SELECT id FROM users WHERE username = 'admin'")) as unknown as [
      { id: number }[],
    ];
    const idAdmin = admins[0]!.id;
    await garantirDuasPaginasDeUsuarios();
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'admin');
    const falhas: string[] = [];
    try {
      for (const caminho of [
        '/app/perfil',
        '/app/perfil/seguranca',
        '/app/admin',
        '/app/admin/usuarios',
        '/app/admin/usuarios/novo',
        `/app/admin/usuarios/${idAdmin}`,
        `/app/admin/usuarios/${idAdmin}/permissoes`,
        '/app/admin/grupos',
        '/app/admin/grupos/novo',
        '/app/admin/modulos',
        '/app/admin/configuracoes',
        '/app/admin/atualizacoes',
        '/app/admin/checkup',
        '/app/admin/backup',
        '/app/admin/email',
        '/app/admin/email/layout',
        '/app/admin/email/teste',
        '/app/admin/email/recebimento',
        '/app/admin/email/fila',
        '/app/admin/email/diagnostico',
        '/app/admin/email/historico',
      ]) {
        falhas.push(...(await medirTela(page, caminho, 'main')));
        expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
        if (caminho === '/app/admin/usuarios') {
          await expect(page.getByRole('navigation', { name: 'Páginas da lista de usuários' })).toBeVisible();
        }
        if (caminho === '/app/admin/email/fila') {
          await expect(page.locator('[data-teste="aviso-espera"]')).toBeVisible();
          await expect(page.locator('[data-teste="linhas-fila"]')).toContainText('falhou');
        }
      }
      // A recuperação de senha (sem sessão).
      const publico = await browser.newContext({
        viewport: TELA,
        colorScheme: aparelho,
        deviceScaleFactor: 1,
      });
      const anonima = await publico.newPage();
      falhas.push(
        ...(await medirTela(anonima, '/app/entrar', 'body')),
        ...(await medirTela(anonima, '/app/esqueci-senha', 'body')),
        ...(await medirTela(anonima, '/app/redefinir-senha', 'body')),
      );
      await publico.close();
      expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
      vigia.conferir();
    } finally {
      await banco.pool.query('DELETE FROM mail_queue WHERE to_email = ?', [FILA_J3]);
      await banco.pool.query('DELETE FROM users WHERE username LIKE ?', [`${PREFIXO_CONTA_J6A}%`]);
      await contexto.close();
    }
  });
}

/**
 * Gravação de administrador bloqueada (achado R8-01 da junção da etapa 8):
 * no ensaio do VPS as contas são gravadas pela visão (DB_CONTAS_PELA_VISAO=1),
 * a API diz `gravacaoDeAdminBloqueada` e o interruptor "Administrador global"
 * da conta nova vem desabilitado; o Bootstrap esmaece o rótulo dele (opacity
 * .5), que a medida contava como texto (3,12:1 no tema claro) e, com o
 * describe em série, derrubava o resto deste arquivo atrás do Nginx. O rótulo
 * do controle desabilitado é do componente inativo (WCAG 1.4.3) e fica fora
 * (apoio/contraste.ts); o rótulo do interruptor ligado, o aviso que explica o
 * bloqueio e o aviso da conta de administrador continuam medidos. O e2e
 * comum roda com o root do banco, que grava tudo: aqui o estado vem da
 * resposta de verdade com o sinal trocado.
 */
for (const { modo, aparelho, esquema } of MODOS) {
  test(`Conta e Administração com a gravação de administrador bloqueada no tema ${modo} (aparelho ${aparelho}): o rótulo do interruptor desabilitado fica fora da medida, os avisos são medidos`, async ({
    browser,
  }) => {
    await gravarMarca('theme_mode', modo);
    const [admins] = (await banco.pool.query("SELECT id FROM users WHERE username = 'admin'")) as unknown as [
      { id: number }[],
    ];
    // O service worker atende os pedidos antes do page.route.
    const contexto = await browser.newContext({
      viewport: TELA,
      colorScheme: aparelho,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });
    const vigia = vigiar(contexto);
    const page = await contexto.newPage();
    try {
      await page.route(/\/app\/api\/admin\/usuarios\/(?:novo|\d+)$/, async (rota) => {
        if (rota.request().method() !== 'GET') return rota.continue();
        const resposta = await rota.fetch();
        const corpo = (await resposta.json()) as Record<string, unknown>;
        await rota.fulfill({ response: resposta, json: { ...corpo, gravacaoDeAdminBloqueada: true } });
      });
      await entrar(page, 'admin');
      const falhas: string[] = [];

      // Conta nova: só o interruptor de administrador desabilitado.
      await page.goto('/app/admin/usuarios/novo');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('#usuario-admin')).toBeDisabled();
      await expect(page.locator('#usuario-ativo')).toBeEnabled();
      await expect(page.locator('#usuario-admin-aviso')).toBeVisible();
      // O rótulo esmaecido pelo Bootstrap: o que a medida contava antes.
      expect(
        await page.locator('label[for="usuario-admin"]').evaluate((e) => getComputedStyle(e).opacity),
      ).toBe('0.5');
      const novo = await medirContraste(page, 'main');
      const onde = novo.map((m) => m.onde);
      expect(onde.filter((o) => /Administrador global|\(todas as permissões/.test(o))).toEqual([]);
      expect(onde).toContain('label.form-check-label "Ativo"');
      expect(onde.some((o) => o.startsWith('div.form-text '))).toBe(true);
      falhas.push(...abaixoDoMinimo(novo).map((m) => `/app/admin/usuarios/novo: ${m.onde} ${m.razao}:1`));
      expect(await esquemaNaTela(page), 'paleta aplicada').toBe(esquema);

      // A própria conta de administrador: o formulário inteiro desabilitado e o aviso no topo.
      falhas.push(...(await medirTela(page, `/app/admin/usuarios/${admins[0]!.id}`, 'main')));
      await expect(page.locator('main fieldset[disabled]')).toBeVisible();

      expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
      await page.unrouteAll({ behavior: 'wait' });
      vigia.conferir();
    } finally {
      await contexto.close();
    }
  });
}

/**
 * Busca Fonada da CCIH (junção da etapa 5): painel, lista de pacientes, a
 * ficha com o alerta vermelho e a com os retornos de 60/90 dias, cadastro,
 * edição, relatório, roteiro, importação e listas, nos três modos do tema,
 * sem texto abaixo de 4,5:1 (3:1 no grande). Só lê: as cirurgias são as
 * semeadas pelo apoio/enfermagem.ts.
 */
for (const { modo, aparelho, esquema } of MODOS) {
  test(`Enfermagem no tema ${modo} (aparelho ${aparelho}): painel, lista, fichas, cadastro, relatório, roteiro, importação e listas sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const vermelho = await idDaCirurgia(PACIENTES.vermelho);
    const protese = await idDaCirurgia(PACIENTES.protese);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'enfCcih');
    const falhas: string[] = [];
    for (const caminho of [
      '/app/enfermagem',
      '/app/enfermagem/pacientes',
      `/app/enfermagem/cirurgias/${vermelho}`,
      `/app/enfermagem/cirurgias/${protese}`,
      `/app/enfermagem/cirurgias/${protese}/editar`,
      '/app/enfermagem/cirurgias/nova',
      '/app/enfermagem/relatorio',
      '/app/enfermagem/roteiro',
      '/app/enfermagem/importar',
      '/app/enfermagem/listas',
    ]) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
    }
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}

/**
 * Documentos parte 2 (junção da etapa 2): o Dashboard, a lista e o
 * formulário de indicadores, a visualização (na meta e fora dela, com os
 * gráficos e a Conformidade), os modelos, o lançamento, a importação e os
 * planos de ação, nos três modos do tema, sem texto abaixo de 4,5:1 (3:1 no
 * grande). Só lê: os indicadores e planos são os semeados pelo
 * apoio/indicadores.ts.
 */
for (const { modo, aparelho, esquema } of MODOS) {
  test(`Documentos (parte 2) no tema ${modo} (aparelho ${aparelho}): Dashboard, indicadores, lançamento, importação e planos sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const qualidade = await idDoIndicador(banco.pool, INDICADORES_SEMEADOS.qualidade);
    const ccih = await idDoIndicador(banco.pool, INDICADORES_SEMEADOS.ccih);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'indGestor');
    const falhas: string[] = [];
    for (const caminho of [
      '/app/documentos',
      '/app/documentos/indicadores',
      '/app/documentos/indicadores/novo',
      '/app/documentos/indicadores/modelos',
      `/app/documentos/indicadores/${qualidade}`,
      `/app/documentos/indicadores/${ccih}`,
      `/app/documentos/indicadores/${qualidade}/editar`,
      `/app/documentos/indicadores/${qualidade}/lancamento`,
      `/app/documentos/indicadores/${qualidade}/importar`,
      '/app/documentos/planos-de-acao',
    ]) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
    }
    // A tabela equivalente de um gráfico, aberta por "Ver como tabela".
    await page.goto(`/app/documentos/indicadores/${ccih}`);
    await page.getByRole('button', { name: 'Ver como tabela' }).first().click();
    await expect(page.locator('.doc-grafico-tabela').first()).toBeVisible();
    falhas.push(
      ...abaixoDoMinimo(await medirContraste(page, 'main')).map(
        (m) => `tabela do gráfico: ${m.onde} ${m.razao}:1`,
      ),
    );
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}

/**
 * Comunicação (junção da etapa 10): o vc-web-01 do branch media o chat num
 * tema escuro simulado (os tokens postos à mão no <html>); aqui é o tema da
 * Aparência de verdade, nos três modos. A moderadora (todas as chaves do
 * chat) num canal com a Bia: mensagens dela (não lidas na lista), uma fixada,
 * uma excluída e uma thread com resposta; os painéis da thread, das fixadas e
 * dos membros abertos; a conversa direta, a busca com resultado, os canais e
 * as três abas da configuração.
 */
for (const { modo, aparelho, esquema } of MODOS) {
  test(`Comunicação no tema ${modo} (aparelho ${aparelho}): canais, mensagens, thread, membros, explorar, canal, direta, busca e configuração sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'chatMod');
    page.on('dialog', (d) => void d.accept());
    const mod = await idDe(banco.pool, 'chatMod');
    const bia = await idDe(banco.pool, 'chatBia');
    const id = await criarCanal(page, `e2e-juncao10-${modo}-${Date.now().toString(36)}`, {
      descricao: 'Canal da medida de contraste',
      membros: [bia],
    });
    const inserir = async (autor: number, texto: string): Promise<number> => {
      const [r] = (await banco.pool.query(
        'INSERT INTO chat_messages (channel_id, user_id, content) VALUES (?, ?, ?)',
        [id, autor, texto],
      )) as unknown as [{ insertId: number }];
      return r.insertId;
    };
    const raiz = await inserir(bia, 'juncao mensagem da Bia com thread');
    await banco.pool.query(
      'INSERT INTO chat_messages (channel_id, user_id, parent_id, content) VALUES (?, ?, ?, ?)',
      [id, mod, raiz, 'juncao resposta na thread'],
    );
    await banco.pool.query('UPDATE chat_messages SET reply_count = 1 WHERE id = ?', [raiz]);
    await banco.pool.query(
      'INSERT INTO chat_messages (channel_id, user_id, content, is_pinned, pinned_by, pinned_at) VALUES (?, ?, ?, 1, ?, NOW())',
      [id, mod, 'juncao fixada', mod],
    );
    await banco.pool.query(
      "INSERT INTO chat_messages (channel_id, user_id, content, deleted_at) VALUES (?, ?, '', NOW())",
      [id, bia],
    );
    await inserir(bia, 'juncao segunda da Bia, ainda não lida');
    const falhas: string[] = [];
    const medirAqui = async (onde: string) =>
      falhas.push(
        ...abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `${onde}: ${m.onde} ${m.razao}:1`),
      );

    // A tela do chat: a lista da esquerda (com não lidas), as mensagens e os painéis.
    await page.goto(`/app/chat/canal/${id}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.message').filter({ hasText: 'juncao fixada' })).toBeVisible();
    await page.mouse.move(0, 0);
    expect(await esquemaNaTela(page), 'canal: paleta aplicada').toBe(esquema);
    await medirAqui('canal');
    await acaoDaMensagem(page, 'juncao mensagem da Bia com thread', 'Responder em thread');
    await expect(page.locator('#threadReplies')).toContainText('juncao resposta na thread');
    await page.mouse.move(0, 0);
    await medirAqui('thread');
    await page.getByRole('button', { name: /^Mensagens fixadas/ }).click();
    await expect(page.locator('#chatPanel .pinned-message-card')).toBeVisible();
    await page.mouse.move(0, 0);
    await medirAqui('fixadas');
    await page.getByRole('button', { name: /^Membros \(/ }).click();
    await expect(page.locator('#chatPanel')).toContainText('participantes');
    await page.mouse.move(0, 0);
    await medirAqui('membros');

    for (const caminho of [
      '/app/chat/canais',
      '/app/chat/canais/novo',
      `/app/chat/canal/${id}/editar`,
      `/app/chat/canal/${id}/configuracoes`,
      '/app/chat/busca?q=juncao',
      '/app/admin/chat/categorias',
      '/app/admin/chat/emojis',
      '/app/admin/chat/mensagens',
    ]) {
      falhas.push(...(await medirTela(page, caminho, 'main')));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
    }
    // A conversa direta: vinda de fora, a tela pede confirmação (seg1-05); depois, a conversa.
    await page.goto(`/app/chat/direta/${bia}`);
    await expect(page.getByRole('button', { name: 'Abrir conversa' })).toBeVisible();
    await medirAqui('confirmação da conversa direta');
    await page.getByRole('button', { name: 'Abrir conversa' }).click();
    await expect(page).toHaveURL(/\/app\/chat\/canal\/\d+/);
    await page.waitForLoadState('networkidle');
    await page.mouse.move(0, 0);
    await medirAqui('conversa direta');
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}

/**
 * RH parte (a) (junção da etapa 6a): a lista de funcionários, o formulário
 * (novo e edição), a ficha com as abas (Dados, Salário com o quadro do
 * salário atual, Vencimentos com o selo "próximo"), a impressão da ficha, os
 * treinamentos e as abas da Administração › RH (departamentos, cargos,
 * acessos e o reenvio da senha padrão nos dois escopos), nos três modos do
 * tema, com a paleta aplicada conferida em cada tela do shell. O
 * aparencia-rh.spec.ts do branch continua: é o teste da frente para os itens
 * web1-02/web1-03 da revisão dela e cresce com as partes (b) e (c) no
 * worktree dela; aqui entram o formulário, que ele não mede, e a prova de que
 * a paleta escura está mesmo aplicada (--portal-esquema). Só lê: os
 * funcionários são os semeados pelo apoio/rh.ts.
 */
async function idDaAna(): Promise<number> {
  const [linhas] = (await banco.pool.query('SELECT id FROM rh_employees WHERE cpf = ?', [
    RH_E2E.funcionarios.ana.cpf.replace(/\D/g, ''),
  ])) as unknown as [{ id: number }[]];
  expect(linhas.length, 'a Ana do e2e (apoio/rh.ts)').toBe(1);
  return Number(linhas[0]!.id);
}

for (const { modo, aparelho, esquema } of MODOS) {
  test(`RH (parte a) no tema ${modo} (aparelho ${aparelho}): lista, formulário, ficha com abas, impressão, treinamentos, departamentos, cargos, acessos e reenvio sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const ana = await idDaAna();
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'rhCompleto');
    const falhas: string[] = [];
    for (const [caminho, espera] of [
      ['/app/rh/funcionarios', 'main table'],
      ['/app/rh/funcionarios/novo', 'main form'],
      [`/app/rh/funcionarios/${ana}`, 'main'],
      [`/app/rh/funcionarios/${ana}#tabSalario`, 'main .display-6'],
      [`/app/rh/funcionarios/${ana}#tabVencimentos`, 'main .badge'],
      [`/app/rh/funcionarios/${ana}/editar`, 'main form'],
      ['/app/rh/treinamentos', 'main'],
      ['/app/admin/rh/departamentos', 'main table'],
      ['/app/admin/rh/cargos', 'main table'],
      ['/app/admin/rh/acessos', 'main table'],
      ['/app/admin/rh/acessos/reenvio', 'main .nav-pills'],
      ['/app/admin/rh/acessos/reenvio?escopo=todos', 'main .nav-pills'],
    ] as const) {
      falhas.push(...(await medirTela(page, caminho, 'main', espera)));
      expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
    }
    // A impressão da ficha: página própria, fora do shell.
    falhas.push(...(await medirTela(page, `/app/rh/funcionarios/${ana}/impressao`, 'body', '.rh-impressao')));
    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    vigia.conferir();
    await contexto.close();
  });
}

/**
 * Junção da etapa 6b (RH parte b): as telas da parte (b) nos três modos do
 * tema, com a paleta conferida em cada tela do shell — a mesma escolha da
 * junção da 6a (aqui, e não no aparencia-rh.spec.ts da frente, que é o teste
 * dos itens da revisão dela). O aparencia-rh-parte-b.spec.ts do branch
 * continua: mede a escala semanal e a mensal com um modelo azul próprio num
 * mês distante, a folha impressa e os formulários (web1-01..07); aqui entram
 * as outras telas da parte (b) e as escalas com os dados semeados de hoje.
 * Lê os dados do apoio/rh.ts (vencimento, escala de hoje, compromisso de
 * hoje, doses de Hepatite B da Ana e a solicitação aberta). As férias
 * "solicitada" são do próprio teste (gravadas no começo e apagadas no fim):
 * as semeadas da Ana já foram aprovadas pelo rh-parte-b.spec.ts quando os
 * EXCLUSIVOS rodam, no fim da fila.
 */
async function idsDaParteB(): Promise<{
  vencimento: number;
  compromisso: number;
  setor: number;
  hoje: string;
}> {
  const um = async (sql: string, valores: unknown[]): Promise<Record<string, unknown>> => {
    const [linhas] = (await banco.pool.query(sql, valores)) as unknown as [Record<string, unknown>[]];
    expect(linhas.length, sql).toBe(1);
    return linhas[0]!;
  };
  const ana = await idDaAna();
  const v = await um('SELECT id FROM rh_expirations WHERE employee_id = ? AND title = ?', [
    ana,
    'ASO periódico (e2e)',
  ]);
  const c = await um('SELECT id FROM rh_schedules WHERE title = ? AND employee_id IS NULL', [
    RH_E2E.compromisso,
  ]);
  const d = await um('SELECT id FROM rh_departments WHERE name = ?', [RH_E2E.departamentos.enfermagem]);
  const h = await um("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoje", []);
  return {
    vencimento: Number(v.id),
    compromisso: Number(c.id),
    setor: Number(d.id),
    hoje: String(h.hoje),
  };
}

for (const { modo, aparelho, esquema } of MODOS) {
  test(`RH (parte b) no tema ${modo} (aparelho ${aparelho}): vencimentos, agenda, férias, escalas, vacinas, solicitações, aba Vacinas e catálogo sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const ana = await idDaAna();
    const ids = await idsDaParteB();
    const mes = ids.hoje.slice(0, 7);
    // Férias "solicitada" do próprio teste (com Aprovar e Rejeitar na lista),
    // num ano que nenhum outro spec usa; apagadas no fim, passe ou não.
    const [gravada] = (await banco.pool.query(
      `INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
       VALUES (?, '2033-01-01', '2033-12-31', '2034-06-05', '2034-06-14', 10, 'solicitada')`,
      [ana],
    )) as unknown as [{ insertId: number }];
    const ferias = Number(gravada.insertId);
    const { contexto, vigia, page } = await abrir(browser, aparelho, 'rhCompleto');
    try {
      const falhas: string[] = [];
      for (const [caminho, espera] of [
        ['/app/rh/vencimentos', 'main table'],
        ['/app/rh/vencimentos/novo', 'main form'],
        [`/app/rh/vencimentos/${ids.vencimento}`, 'main form'],
        ['/app/rh/agenda', 'main td.calendar-day.today'],
        ['/app/rh/agenda/novo', 'main form'],
        [`/app/rh/agenda/${ids.compromisso}`, 'main form'],
        ['/app/rh/ferias', 'main table'],
        [`/app/rh/ferias/${ferias}`, 'main form'],
        [`/app/rh/escalas?departamento=${ids.setor}&semana=${ids.hoje}`, 'main .badge'],
        [`/app/rh/escalas/mensal?mes=${mes}&departamento=${ids.setor}`, 'main .esc-cel.esc-P'],
        ['/app/rh/vacinas', 'main table'],
        ['/app/rh/vacinas/solicitacoes', 'main table'],
        [`/app/rh/funcionarios/${ana}#tabVacinas`, '#tabVacinas table'],
        ['/app/admin/rh/vacinas', 'main table'],
      ] as const) {
        falhas.push(...(await medirTela(page, caminho, 'main', espera)));
        expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
      }
      // A lista medida acima tinha as ações das férias solicitadas (as cores
      // dos botões Aprovar e Rejeitar entraram na conta).
      await page.goto('/app/rh/ferias');
      await expect(page.getByRole('button', { name: /^Aprovar as férias de / }).first()).toBeVisible();
      // A escala impressa: página própria, fora do shell.
      falhas.push(
        ...(await medirTela(
          page,
          `/app/rh/escalas/mensal/imprimir?mes=${mes}&departamento=${ids.setor}`,
          'body',
          '.rh-escala-impressa',
        )),
      );
      expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
      vigia.conferir();
    } finally {
      await contexto.close();
      await banco.pool.query('DELETE FROM rh_vacations WHERE id = ?', [ferias]);
    }
  });
}

/**
 * Dados da parte (c) gravados por um teste de contraste (um por modo) e
 * apagados no fim dele: um comunicado publicado e um rascunho (desde a
 * junção da etapa 6d), uma pesquisa ativa e um rascunho com perguntas de
 * vários tipos, uma vaga com as etapas e uma candidata no banco
 * de talentos, um modelo de onboarding com o checklist da funcionária do
 * portal (um item feito) e uma denúncia nova. Nomes com "E2E c J6c" e
 * e-mail @example.com; a denúncia tem protocolo no formato do canal.
 */
async function gravarParteC(sufixo: string) {
  const inserir = async (sql: string, valores: unknown[]): Promise<number> => {
    const [r] = (await banco.pool.query(sql, valores)) as unknown as [{ insertId: number }];
    return Number(r.insertId);
  };
  const c = await idsRhC(banco.pool);
  const comunicado = await inserir(
    `INSERT INTO rh_announcements (title, summary, body, body_html, type, department_id, show_in_portal, send_email,
       published_at, pinned)
     VALUES (?, 'Resumo fictício.', 'Texto fictício do comunicado.', '<p>Texto <strong>fictício</strong> do comunicado.</p>',
       'urgente', NULL, 1, 0, NOW(), 1)`,
    [`E2E c J6c comunicado ${sufixo}`],
  );
  // parte (d): início — junção da etapa 6d: um rascunho na lista (sem published_at). O PHP
  // esmaece o cartão (opacity-75, PDR234 da parte c); o app não (XR246), e a medida o confere.
  const rascunhoCom = await inserir(
    `INSERT INTO rh_announcements (title, summary, body, body_html, type, department_id, show_in_portal, send_email,
       published_at, pinned)
     VALUES (?, 'Resumo fictício do rascunho.', 'Texto fictício.', '<p>Texto fictício.</p>', 'informativo', NULL, 1, 0,
       NULL, 0)`,
    [`E2E c J6c comunicado rascunho ${sufixo}`],
  );
  // parte (d): fim
  const pesquisa = async (situacao: 'ativa' | 'rascunho') => {
    const id = await inserir(
      `INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal, send_email,
         status, starts_at, ends_at)
       VALUES (?, 'Descrição fictícia.', 'clima', 0, NULL, 1, 0, ?, CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 30 DAY)`,
      [`E2E c J6c pesquisa ${situacao} ${sufixo}`, situacao],
    );
    for (const [ordem, [tipo, pergunta, opcoes]] of [
      ['rating', 'Nota fictícia', null],
      ['scale', 'Escala fictícia', '{"min":0,"max":10,"min_label":"Nada","max_label":"Muito"}'],
      ['choice', 'Turno fictício', '{"options":["Manhã","Tarde"]}'],
      ['multiple', 'Benefícios fictícios', '{"options":["Vale","Plano"]}'],
      ['yes_no', 'Recomendaria?', null],
      ['text', 'Comentário fictício', null],
    ].entries()) {
      await banco.pool.query(
        `INSERT INTO rh_survey_questions (survey_id, question, type, options, required, help_text, sort_order)
         VALUES (?, ?, ?, ?, ?, 'Ajuda fictícia.', ?)`,
        [id, pergunta, tipo, opcoes, ordem === 0 ? 1 : 0, ordem + 1],
      );
    }
    return id;
  };
  const ativa = await pesquisa('ativa');
  const rascunho = await pesquisa('rascunho');
  const vaga = await inserir(
    `INSERT INTO rh_recruitment_jobs (title, description, requirements, department_id, status)
     VALUES (?, 'Descrição fictícia da vaga.', 'Requisito fictício.', ?, 'aberta')`,
    [`E2E c J6c vaga ${sufixo}`, c.departamentos.comunicacao],
  );
  let etapa = 0;
  for (const [i, nome] of ['Triagem', 'Entrevista RH', 'Contratação'].entries()) {
    const id = await inserir('INSERT INTO rh_recruitment_steps (job_id, name, step_order) VALUES (?, ?, ?)', [
      vaga,
      nome,
      i + 1,
    ]);
    if (i === 0) etapa = id;
  }
  const candidata = await inserir(
    `INSERT INTO rh_candidates (job_id, full_name, email, area, experience, current_step_id, status, in_talent_pool)
     VALUES (?, 'Candidata Fictícia J6c', ?, 'Comunicação', 'Experiência fictícia.', ?, 'em_andamento', 1)`,
    [vaga, `e2e.c.j6c.${sufixo}@example.com`, etapa],
  );
  const modelo = await inserir(
    "INSERT INTO rh_onboarding_templates (name, type, department_id) VALUES (?, 'onboarding', ?)",
    [`E2E c J6c modelo ${sufixo}`, c.departamentos.comunicacao],
  );
  for (const [i, titulo] of ['Entregar crachá fictício', 'Apresentar a equipe'].entries()) {
    const item = await inserir(
      `INSERT INTO rh_onboarding_template_items (template_id, title, description, responsible_role, sort_order)
       VALUES (?, ?, 'Descrição fictícia.', 'RH', ?)`,
      [modelo, titulo, i + 1],
    );
    await banco.pool.query(
      `INSERT INTO rh_onboarding_progress (employee_id, template_id, item_id, completed, completed_at)
       VALUES (?, ?, ?, ?, IF(? = 1, NOW(), NULL))`,
      [c.funcionarios.func, modelo, item, i === 0 ? 1 : 0, i === 0 ? 1 : 0],
    );
  }
  const protocolo = `DEN-2026-J6${sufixo
    .toUpperCase()
    .replace(/[^2-9A-HJ-NP-Z]/g, 'K')
    .slice(-4)
    .padStart(4, 'K')}`;
  const denuncia = await inserir(
    `INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
     VALUES (?, SHA2(?, 256), 'outro', 'Assunto fictício J6c', 'Relato fictício com mais de vinte caracteres.', 'nova',
             DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'), DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`,
    [protocolo, `chave fictícia ${sufixo}`],
  );
  return {
    comunicado,
    rascunhoCom,
    ativa,
    rascunho,
    vaga,
    candidata,
    modelo,
    denuncia,
    func: c.funcionarios.func,
    apagar: async () => {
      await banco.pool.query('DELETE FROM rh_complaints WHERE id = ?', [denuncia]);
      await banco.pool.query('DELETE FROM rh_onboarding_templates WHERE id = ?', [modelo]);
      await banco.pool.query('DELETE FROM rh_candidates WHERE id = ?', [candidata]);
      await banco.pool.query('DELETE FROM rh_recruitment_jobs WHERE id = ?', [vaga]);
      await banco.pool.query('DELETE FROM rh_surveys WHERE id IN (?, ?)', [ativa, rascunho]);
      await banco.pool.query('DELETE FROM rh_announcements WHERE id IN (?, ?)', [comunicado, rascunhoCom]);
    },
  };
}

/** O selo "Rascunho" no cartão do rascunho da lista de comunicados (junção da etapa 6d). */
const RASCUNHO_NA_LISTA =
  'main article:has-text("E2E c J6c comunicado rascunho") .badge:has-text("Rascunho")';

async function abrirC(browser: Browser, aparelho: 'light' | 'dark', conta: ContaC) {
  const contexto = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrarC(page, conta);
  return { contexto, vigia, page };
}

for (const { modo, aparelho, esquema } of MODOS) {
  test(`RH (parte c) no tema ${modo} (aparelho ${aparelho}): comunicados, pesquisas, recrutamento, banco de talentos, onboarding, aniversariantes, cartaz, denúncias e o portal sem texto abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarMarca('theme_mode', modo);
    const d = await gravarParteC(`${modo}${Date.now().toString(36)}`);
    const falhas: string[] = [];
    const medirTodas = async (page: Page, telas: readonly (readonly [string, string])[]) => {
      for (const [caminho, espera] of telas) {
        falhas.push(...(await medirTela(page, caminho, 'main', espera)));
        expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
      }
    };
    try {
      // As telas do RH (preset "rh"): o que a parte (c) põe no menu.
      const rh = await abrir(browser, aparelho, 'rhCompleto');
      try {
        await medirTodas(rh.page, [
          // A lista com o rascunho à vista (o selo "Rascunho" dele entra na medida; XR246).
          ['/app/rh/comunicados', RASCUNHO_NA_LISTA],
          ['/app/rh/comunicados/novo', 'main form'],
          [`/app/rh/comunicados/${d.comunicado}`, 'main >> text=E2E c J6c comunicado'],
          [`/app/rh/comunicados/${d.rascunhoCom}`, 'main .badge:text-is("Rascunho")'],
          [`/app/rh/comunicados/${d.comunicado}/editar`, 'main form'],
          ['/app/rh/pesquisas', 'main >> text=E2E c J6c pesquisa rascunho'],
          ['/app/rh/pesquisas/nova', 'main form'],
          [`/app/rh/pesquisas/${d.rascunho}`, 'main >> text=E2E c J6c pesquisa rascunho'],
          [`/app/rh/pesquisas/${d.rascunho}/editar`, 'main form'],
          ['/app/rh/recrutamento', 'main >> text=E2E c J6c vaga'],
          ['/app/rh/recrutamento/nova', 'main form'],
          [`/app/rh/recrutamento/${d.vaga}/editar`, 'main form'],
          ['/app/rh/banco-de-talentos', 'main table'],
          [`/app/rh/banco-de-talentos/${d.candidata}`, 'main >> text=Candidata Fictícia J6c'],
          ['/app/rh/onboarding', 'main >> text=E2E c J6c modelo'],
          ['/app/rh/onboarding/modelos/novo', 'main form'],
          [`/app/rh/onboarding/modelos/${d.modelo}`, 'main >> text=Entregar crachá fictício'],
          ['/app/rh/onboarding/atribuir', 'main form'],
          [`/app/rh/onboarding/funcionarios/${d.func}`, 'main [role="progressbar"]'],
          ['/app/rh/aniversariantes', 'main h1'],
          ['/app/admin/rh/aniversariantes', 'main form'],
        ]);
        // O cartaz A4 dos aniversariantes: página própria, fora do shell (a
        // barra já é medida no aparencia-rh-parte-c-revisao2; aqui, o papel todo).
        falhas.push(
          ...(await medirTela(rh.page, '/app/rh/aniversariantes/cartaz', 'body', '.intra-toolbar')),
        );
        rh.vigia.conferir();
      } finally {
        await rh.contexto.close();
      }
      // A comissão de ética: a lista das denúncias e a apuração de uma nova.
      const comissao = await abrirC(browser, aparelho, 'comissao');
      try {
        await medirTodas(comissao.page, [
          ['/app/rh/denuncias', 'main table'],
          [`/app/rh/denuncias/${d.denuncia}`, 'main >> text=Assunto fictício J6c'],
        ]);
        comissao.vigia.conferir();
      } finally {
        await comissao.contexto.close();
      }
      // O portal da funcionária: ler o comunicado e responder a pesquisa ativa.
      const func = await abrirC(browser, aparelho, 'func');
      try {
        await medirTodas(func.page, [
          [`/app/rh/comunicados/${d.comunicado}/ler`, 'main >> text=E2E c J6c comunicado'],
          [`/app/rh/pesquisas/${d.ativa}/responder`, 'main form'],
        ]);
        func.vigia.conferir();
      } finally {
        await func.contexto.close();
      }
      expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    } finally {
      await d.apagar();
    }
  });
}

/** A cor computada de uma variável do tema (normalizada para rgb()). */
const corDaVariavel = (page: Page, variavel: string) =>
  page.evaluate((v) => {
    const el = document.createElement('span');
    el.style.color = `var(${v})`;
    document.body.appendChild(el);
    const cor = getComputedStyle(el).color;
    el.remove();
    return cor;
  }, variavel);

const corDe = (page: Page, seletor: string, propriedade: string) =>
  page
    .locator(seletor)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), propriedade);

test('burndown: a linha real, os pontos, os eixos e a legenda seguem coresDoTema e mudam com "Tema claro/escuro"', async ({
  browser,
}) => {
  await marcaPadrao(banco.pool);
  await gravarMarca('theme_toggle', '1');
  const { contexto, vigia, page } = await abrir(browser, 'light', 'plaGestor');
  dados ??= await prepararPlanejamento(page);
  await page.goto(`/app/planejamento/quadros/${dados.quadro}`);
  await page.getByRole('button', { name: 'Burndown' }).click();
  const real = '#burndownCard svg polyline';
  await expect(page.locator(real)).toBeVisible();

  const conferir = async (rotulo: string) => {
    const primaria = await corDaVariavel(page, '--portal-primary');
    const apagada = await corDaVariavel(page, '--portal-muted');
    await expect.poll(() => corDe(page, real, 'stroke'), `${rotulo}: linha real`).toBe(primaria);
    expect(await corDe(page, '#burndownCard svg circle', 'fill'), `${rotulo}: pontos`).toBe(primaria);
    expect(await corDe(page, '#burndownCard svg line', 'stroke'), `${rotulo}: eixo`).toBe(apagada);
    expect(await corDe(page, '#burndownCard svg text', 'fill'), `${rotulo}: rótulos`).toBe(apagada);
    expect(
      await corDe(page, '[data-teste="legenda-burndown-real"]', 'border-top-color'),
      `${rotulo}: legenda`,
    ).toBe(primaria);
    // Nada das cores fixas do PHP (#0d6efd, #adb5bd, #6c757d).
    expect(primaria).not.toBe('rgb(13, 110, 253)');
    return primaria;
  };

  expect(await esquemaNaTela(page)).toBe('claro');
  const noClaro = await conferir('tema claro');
  // O gesto da pessoa: "Tema claro/escuro" no menu do usuário (dispara portal:tema).
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: /tema/i }).click();
  await expect.poll(() => esquemaNaTela(page)).toBe('escuro');
  const noEscuro = await conferir('tema escuro');
  expect(noEscuro, 'a primária muda do claro para o escuro').not.toBe(noClaro);
  vigia.conferir();
  await contexto.close();
});

/** Quantos pixels do <canvas> têm a cor dada (rgb(), com folga de 1 por canal). */
const pixelsDaCor = (page: Page, nome: string, cor: string) =>
  page.getByRole('img', { name: nome }).evaluate((c, alvo) => {
    const [r, g, b] = (alvo.match(/\d+/g) ?? []).map(Number);
    const el = c as HTMLCanvasElement;
    const ctx = el.getContext('2d');
    if (!ctx || el.width === 0 || el.height === 0) return 0;
    const d = ctx.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (
        d[i + 3] === 255 &&
        Math.abs(d[i]! - r!) <= 1 &&
        Math.abs(d[i + 1]! - g!) <= 1 &&
        Math.abs(d[i + 2]! - b!) <= 1
      )
        n++;
    }
    return n;
  }, cor);

/** A razão de contraste entre duas cores rgb() (WCAG 2.1). */
function razao(a: string, b: string): number {
  const lum = (cor: string) => {
    const [r, g, bl] = (cor.match(/\d+(\.\d+)?/g) ?? []).map(Number).map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return Math.round(((x! + 0.05) / (y! + 0.05)) * 100) / 100;
}

/** O fundo opaco atrás do gráfico (o cartão). */
const fundoDoGrafico = (page: Page) =>
  page
    .locator('.doc-grafico')
    .first()
    .evaluate((el) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const bg = getComputedStyle(e).backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
      }
      return 'rgb(255, 255, 255)';
    });

test('gráficos dos Documentos (parte 2): desenham com coresDoTema, em contraste AA nas duas paletas, e redesenham quando o aparelho troca de esquema no modo automático', async ({
  browser,
}) => {
  await marcaPadrao(banco.pool);
  await gravarMarca('theme_mode', 'auto');
  const nome = INDICADORES_SEMEADOS.qualidade;
  const qualidade = await idDoIndicador(banco.pool, nome);
  const { contexto, vigia, page } = await abrir(browser, 'light', 'indAnalista');
  await page.goto(`/app/documentos/indicadores/${qualidade}`);
  const evolucao = `Evolução de ${nome}`;
  await expect(page.getByRole('img', { name: evolucao })).toBeVisible();

  const conferir = async (rotulo: string) => {
    const primaria = await corDaVariavel(page, '--portal-primary');
    // Os pontos e a linha do resultado na primária do tema em uso.
    await expect
      .poll(() => pixelsDaCor(page, evolucao, primaria), `${rotulo}: série na primária`)
      .toBeGreaterThan(50);
    const fundo = await fundoDoGrafico(page);
    // Rótulos dos eixos (texto) em 4,5:1; as séries e a meta (objetos gráficos) em 3:1.
    expect(
      razao(await corDaVariavel(page, '--portal-muted'), fundo),
      `${rotulo}: rótulos`,
    ).toBeGreaterThanOrEqual(4.5);
    expect(razao(primaria, fundo), `${rotulo}: série`).toBeGreaterThanOrEqual(3);
    expect(
      razao(await corDaVariavel(page, '--portal-danger'), fundo),
      `${rotulo}: meta`,
    ).toBeGreaterThanOrEqual(3);
    return primaria;
  };

  expect(await esquemaNaTela(page)).toBe('claro');
  const noClaro = await conferir('aparelho claro');
  // O aparelho passa para o escuro: no modo automático a folha troca a paleta
  // sem atributo no <html> nem o aviso portal:tema — o gráfico tem de perceber.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => esquemaNaTela(page)).toBe('escuro');
  const noEscuro = await conferir('aparelho escuro');
  expect(noEscuro, 'a primária muda do claro para o escuro').not.toBe(noClaro);
  await expect.poll(() => pixelsDaCor(page, evolucao, noClaro), 'nada da primária do claro').toBe(0);
  // A tabela para o leitor de tela continua ao lado do gráfico.
  await expect(
    page.getByRole('table', { name: new RegExp(`^Evolução: ${nome.replace(/[()]/g, '\\$&')}`) }),
  ).toHaveCount(1);
  vigia.conferir();
  await contexto.close();
});
