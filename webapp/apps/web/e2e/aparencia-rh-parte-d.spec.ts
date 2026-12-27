/**
 * RH parte (d) nos temas (docs/porte-rh-parte-d.md §7.6, §15 e §15.5): a
 * Minha Área (Início com o cartão Pendências, Brindes, Solicitações e, desde
 * a junção com a parte c, Comunicados, Pesquisas e Denúncias), Solicitações,
 * Brindes, o formulário do brinde e o Dashboard nos temas claro, escuro e
 * "seguir o aparelho" com o aparelho escuro, sem texto abaixo de 4,5:1 (3:1
 * no texto grande) — os selos de status e de pontos, os números dos cartões
 * e o cabeçalho com o degradê (este fica de fora da conta: texto sobre
 * imagem ou degradê não tem um fundo só, a mesma regra do medirContraste). A
 * busca global (Ctrl+K) entra aberta, com resultados e o item ativo (revisão
 * 1, web1-04), e o catálogo de brindes tem um brinde inativo, que antes saía
 * com a linha apagada por opacidade (web1-06; o medirContraste agora compõe
 * a opacidade dos ancestrais).
 *
 * Junção da etapa 6d (o que a revisão da junção achou sem medida): cada tela
 * confere a paleta que a folha da marca aplicou (--portal-esquema: escuro
 * nos modos escuro e automático), como o aparencia-juncao; as abas
 * Comunicados e Pesquisas medem itens de verdade (um comunicado não lido e
 * fixo, com "Novo" e "Ler", um lido com anexo; uma pesquisa aberta com
 * "Responder" e uma anônima respondida com "Respondida em"), e não o estado
 * vazio; o Dashboard é medido também com uma conta que tem complaints.view e
 * uma denúncia aberta (o alerta "Denúncias em aberto", com as vacinas em
 * col-md-8); a busca acha uma candidata, e o grupo Candidatos e o item ativo
 * nele entram na medida. Cada medida prova que o que importa entrou nela
 * (provas), para que um estado vazio não passe por medido. Segunda revisão
 * da junção (rev6dr-02): as abas Férias e Vacinas da Minha Área também
 * entram, com dados (férias aprovada com "por … em", solicitada e
 * rejeitada; uma vacina com o esquema incompleto e um comprovante esperando
 * validação, as pendentes, e o cartão "O RH pediu comprovantes" com um
 * pedido aberto e um enviado), porque o medirContraste pula o que está
 * oculto e uma aba não aberta nunca entra na conta.
 *
 * Muda a marca do banco do e2e (theme_mode): roda no projeto `exclusivos` (o
 * nome começa por "aparencia"), guarda a marca antes e a devolve no fim. Os
 * dados gravados aqui (nomes com "D6 (e2e)", e-mail @example.com) saem no
 * fim de cada caso.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { CONTAS, type NomeConta } from './apoio/contas';
import { abaixoDoMinimo, medirContraste, type Medida } from './apoio/contraste';
import { RH_E2E } from './apoio/rh';
import { esquecerPainelDoRh } from './apoio/rhParteD';
import { entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const TELA = { width: 1400, height: 1000 };

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
});

test.afterAll(async () => {
  try {
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

const MODOS = [
  { modo: 'claro', aparelho: 'light', esquema: 'claro' },
  { modo: 'escuro', aparelho: 'light', esquema: 'escuro' },
  { modo: 'auto', aparelho: 'dark', esquema: 'escuro' },
] as const;

/** A paleta que a folha da marca aplicou (--portal-esquema), a mesma prova do aparencia-juncao. */
const esquemaNaTela = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--portal-esquema').trim());

/**
 * A paleta do modo recém-gravado, esperada por condição antes da medida. Num
 * servidor de fora (o webapp-testar do ensaio do VPS, E2E_URL), a API guarda
 * a marca por MARCA_CACHE_MS (2 s no webapp.env da produção; 0 no e2e local),
 * e a primeira tela aberta logo depois do theme_mode gravado no banco ainda
 * vinha com a paleta do caso anterior (o modo escuro medido no claro). A
 * página é recarregada até a folha da marca trazer a paleta do modo; no e2e
 * local, a primeira carga já traz e nada é recarregado.
 */
async function esperarPaleta(page: Page, esquema: string, onde: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const atual = await esquemaNaTela(page);
        if (atual !== esquema) await page.reload();
        return atual;
      },
      { message: `${onde}: paleta aplicada`, timeout: 15_000 },
    )
    .toBe(esquema);
}

/** Uma peça que tem de estar entre as medidas (o "onde" traz as classes e o começo do texto). */
function provar(medidas: Medida[], provas: readonly string[], onde: string): void {
  for (const p of provas) {
    expect(
      medidas.some((m) => m.onde.includes(p)),
      `${onde}: ${p} entrou na medida`,
    ).toBe(true);
  }
}

async function medir(
  page: Page,
  caminho: string,
  espera: string,
  esquema: string,
  provas: readonly string[] = [],
): Promise<string[]> {
  await page.goto(caminho);
  await esperarPaleta(page, esquema, caminho);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(espera).first()).toBeVisible();
  const medidas = await medirContraste(page, 'main');
  provar(medidas, provas, caminho);
  expect(await esquemaNaTela(page), `${caminho}: paleta aplicada`).toBe(esquema);
  return abaixoDoMinimo(medidas).map((m) => `${caminho}: ${m.onde} ${m.razao}:1`);
}

/**
 * A busca aberta com resultados: o item ativo, o subtítulo, o destaque e o
 * rodapé (web1-04); o grupo Candidatos da parte (c) e, com as setas, o item
 * ativo nele (a candidata, com "vaga · status" no subtítulo).
 */
async function medirBusca(page: Page, esquema: string, candidata: string): Promise<string[]> {
  await page.goto('/app/rh/painel');
  await esperarPaleta(page, esquema, 'busca');
  await expect(page.locator('main .stat-card').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const janela = page.getByRole('dialog', { name: 'Busca global do RH' });
  await janela.getByRole('combobox', { name: 'Buscar no RH' }).fill('Exemplo');
  await expect(janela.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  // parte (c): início — o grupo Candidatos (docs/porte-rh-parte-d.md §12.2).
  const opcao = janela
    .getByRole('group', { name: 'Candidatos' })
    .getByRole('option')
    .filter({ hasText: candidata });
  await expect(opcao).toBeVisible();
  // parte (c): fim
  const medidas = await medirContraste(page, '.rh-busca .modal-content');
  // O "onde" traz só os 30 primeiros caracteres do texto.
  const nome = candidata.slice(0, 25);
  provar(medidas, ['rh-busca-sub', 'mark', '"Candidatos"', nome], 'busca');
  // parte (c): início — as setas levam o item ativo até a candidata; a medida só do item ativo
  // prova que ele (nome, destaque e "vaga · status") entrou na conta com o fundo de ativo.
  const total = await janela.getByRole('option').count();
  for (let i = 0; i < total && (await opcao.getAttribute('aria-selected')) !== 'true'; i++) {
    await page.keyboard.press('ArrowDown');
  }
  await expect(opcao).toHaveAttribute('aria-selected', 'true');
  await expect(opcao).toHaveClass(/\bactive\b/);
  const ativo = await medirContraste(page, '.rh-busca .search-item.active');
  provar(ativo, [nome, 'rh-busca-sub', 'mark'], 'busca, candidata ativa');
  // parte (c): fim
  expect(await esquemaNaTela(page), 'busca: paleta aplicada').toBe(esquema);
  await page.keyboard.press('Escape');
  return abaixoDoMinimo([...medidas, ...ativo]).map((m) => `busca: ${m.onde} ${m.razao}:1`);
}

/** Um id da primeira linha de uma consulta. */
async function umId(sql: string, valores: unknown[]): Promise<number> {
  const [l] = (await banco.pool.query(sql, valores)) as unknown as [{ id: number }[]];
  const id = Number(l[0]?.id ?? 0);
  if (!id) throw new Error('registro do e2e não encontrado');
  return id;
}

async function inserir(sql: string, valores: unknown[]): Promise<number> {
  const [r] = (await banco.pool.query(sql, valores)) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

const ALFABETO_DO_PROTOCOLO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Os dados da parte (c) que a (d) mostra, gravados para o caso de um modo e
 * apagados no fim dele: para o setor da funcionária do portal, um comunicado
 * não lido e fixo e um lido com anexo, uma pesquisa aberta identificada e uma
 * anônima já respondida por ela; uma vaga aberta com uma candidata no banco
 * de talentos (achada pela busca com "Exemplo"); e uma denúncia nova (o
 * alerta do Dashboard de quem tem complaints.view). E, da parte (b), na
 * ficha da funcionária do portal: três férias (aprovada e rejeitada com quem
 * decidiu, e uma solicitada), duas doses da Hepatite B (a 1.ª verificada, a
 * 2.ª enviada por ela e não verificada) e dois pedidos de comprovante (um
 * aberto, com prazo e mensagem, e um enviado). O painel guardado no Redis é
 * esquecido antes e depois (DR308: os blocos comuns ficam 300 s).
 */
async function gravarDados(modo: string) {
  const sufixo = `${modo}${Date.now().toString(36)}`;
  const departamento = await umId('SELECT id FROM rh_departments WHERE name = ?', [
    RH_E2E.departamentos.enfermagem,
  ]);
  const usuario = await umId('SELECT id FROM users WHERE username = ?', [CONTAS.rhFuncionaria.usuario]);
  const titulos = {
    naoLido: `Comunicado novo D6 ${sufixo} (e2e)`,
    lido: `Comunicado lido D6 ${sufixo} (e2e)`,
    aberta: `Pesquisa aberta D6 ${sufixo} (e2e)`,
    respondida: `Pesquisa anônima D6 ${sufixo} (e2e)`,
  };
  const comunicado = (titulo: string, tipo: string, fixo: number, anexo: string | null) =>
    inserir(
      `INSERT INTO rh_announcements (title, summary, body, body_html, type, department_id, show_in_portal, send_email,
         published_at, pinned, attachment_name, attachment_path)
       VALUES (?, 'Resumo fictício.', 'Texto fictício.', '<p>Texto fictício.</p>', ?, ?, 1, 0, NOW(), ?, ?, ?)`,
      [titulo, tipo, departamento, fixo, anexo ? 'anexo-ficticio.pdf' : null, anexo],
    );
  const naoLido = await comunicado(titulos.naoLido, 'urgente', 1, null);
  const lido = await comunicado(titulos.lido, 'informativo', 0, `announcements/e2e-d6-${sufixo}.pdf`);
  await banco.pool.query('INSERT INTO rh_announcement_reads (announcement_id, user_id) VALUES (?, ?)', [
    lido,
    usuario,
  ]);
  const pesquisa = async (titulo: string, anonima: number) => {
    const id = await inserir(
      `INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal, send_email,
         status, starts_at, ends_at)
       VALUES (?, 'Descrição fictícia.', 'clima', ?, ?, 1, 0, 'ativa', CURDATE() - INTERVAL 1 DAY,
         CURDATE() + INTERVAL 30 DAY)`,
      [titulo, anonima, departamento],
    );
    await banco.pool.query(
      `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
       VALUES (?, 'Nota fictícia', 'rating', 1, 1)`,
      [id],
    );
    return id;
  };
  const aberta = await pesquisa(titulos.aberta, 0);
  const respondida = await pesquisa(titulos.respondida, 1);
  await banco.pool.query('INSERT INTO rh_survey_participations (survey_id, user_id) VALUES (?, ?)', [
    respondida,
    usuario,
  ]);
  const candidata = `Candidata Exemplo D6 ${modo} (e2e)`;
  const vaga = await inserir(
    "INSERT INTO rh_recruitment_jobs (title, description, department_id, status) VALUES (?, 'Descrição fictícia.', ?, 'aberta')",
    [`Vaga exemplo D6 ${sufixo} (e2e)`, departamento],
  );
  const idCandidata = await inserir(
    `INSERT INTO rh_candidates (job_id, full_name, email, area, status, in_talent_pool)
     VALUES (?, ?, ?, 'Enfermagem', 'em_andamento', 1)`,
    [vaga, candidata, `e2e.d6.${sufixo}@example.com`],
  );
  const protocolo = `DEN-2026-D6${Array.from(
    { length: 4 },
    () => ALFABETO_DO_PROTOCOLO[Math.floor(Math.random() * ALFABETO_DO_PROTOCOLO.length)],
  ).join('')}`;
  const denuncia = await inserir(
    `INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
     VALUES (?, SHA2(?, 256), 'outro', 'Assunto fictício D6', 'Relato fictício com mais de vinte caracteres.', 'nova',
             DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'), DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`,
    [protocolo, `chave fictícia ${sufixo}`],
  );
  // Férias e Vacinas da Minha Área (rev6dr-02), na ficha ligada à conta do portal.
  const ficha = await umId('SELECT employee_id AS id FROM rh_user_profile WHERE user_id = ?', [usuario]);
  const decisor = await umId('SELECT id FROM users WHERE username = ?', [CONTAS.rhCompleto.usuario]);
  const ferias = (inicio: string, fim: string, status: string, decidida: boolean) =>
    inserir(
      `INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status,
         approved_by, approved_at)
       VALUES (?, '2030-01-01', '2030-12-31', ?, ?, 10, ?, ?, ?)`,
      [ficha, inicio, fim, status, decidida ? decisor : null, decidida ? '2031-01-05 10:30:00' : null],
    );
  const idsFerias = [
    await ferias('2031-02-03', '2031-02-12', 'aprovada', true),
    await ferias('2031-04-07', '2031-04-16', 'solicitada', false),
    await ferias('2031-06-02', '2031-06-11', 'rejeitada', true),
  ];
  const vacina = (chave: string) => umId('SELECT id FROM rh_vaccines WHERE `key` = ?', [chave]);
  const [hepatite, triplice, dupla] = [
    await vacina('hepatite_b'),
    await vacina('triplice_viral'),
    await vacina('dt_dtpa'),
  ];
  const dose = (numero: number, aplicada: string, verificada: number, enviada: number) =>
    inserir(
      `INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified,
         submitted_by_employee)
       VALUES (?, ?, 'dose', ?, ?, ?, ?)`,
      [ficha, hepatite, numero, aplicada, verificada, enviada],
    );
  const idsDoses = [await dose(1, '2024-01-10', 1, 0), await dose(2, '2024-02-15', 0, 1)];
  const pedido = (vacinaId: number, status: string, mensagem: string | null) =>
    inserir(
      `INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, due_date, message, status)
       VALUES (?, ?, 'pendente', CURDATE() + INTERVAL 20 DAY, ?, ?)`,
      [ficha, vacinaId, mensagem, status],
    );
  const idsPedidos = [
    await pedido(triplice, 'aberta', `Mensagem fictícia do RH D6 ${sufixo}`),
    await pedido(dupla, 'enviada', null),
  ];
  esquecerPainelDoRh();
  return {
    titulos,
    candidata,
    apagar: async () => {
      await banco.pool.query('DELETE FROM rh_vaccine_requests WHERE id IN (?)', [idsPedidos]);
      await banco.pool.query('DELETE FROM rh_employee_vaccines WHERE id IN (?)', [idsDoses]);
      await banco.pool.query('DELETE FROM rh_vacations WHERE id IN (?)', [idsFerias]);
      await banco.pool.query('DELETE FROM rh_complaints WHERE id = ?', [denuncia]);
      await banco.pool.query('DELETE FROM rh_candidates WHERE id = ?', [idCandidata]);
      await banco.pool.query('DELETE FROM rh_recruitment_jobs WHERE id = ?', [vaga]);
      await banco.pool.query('DELETE FROM rh_surveys WHERE id IN (?, ?)', [aberta, respondida]);
      await banco.pool.query('DELETE FROM rh_announcements WHERE id IN (?, ?)', [naoLido, lido]);
      esquecerPainelDoRh();
    },
  };
}

async function abrir(browser: Browser, aparelho: 'light' | 'dark', conta: NomeConta) {
  const contexto = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrar(page, conta);
  return { contexto, vigia, page };
}

for (const { modo, aparelho, esquema } of MODOS) {
  test(`parte (d) no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo do mínimo`, async ({
    browser,
  }) => {
    test.slow();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const d = await gravarDados(modo);
    const falhas: string[] = [];
    try {
      const func = await abrir(browser, aparelho, 'rhFuncionaria');
      try {
        falhas.push(
          ...(await medir(func.page, '/app/rh/minha-area', 'main .score-box', esquema, ['"Pendências"'])),
        );
        falhas.push(
          ...(await medir(
            func.page,
            '/app/rh/minha-area#brindes',
            'main .reward-img, main .reward-placeholder',
            esquema,
          )),
        );
        falhas.push(...(await medir(func.page, '/app/rh/minha-area#solicitacoes', 'main form', esquema)));
        // Férias e Vacinas (rev6dr-02): com dados, para que a aba vazia não passe por medida.
        const painel = '#painel-minha-area > [role="tabpanel"]:visible';
        falhas.push(
          ...(await medir(
            func.page,
            '/app/rh/minha-area#ferias',
            `${painel} tbody tr:has-text("Rejeitada")`,
            esquema,
            ['"Aprovada"', '"Solicitada"', '"Rejeitada"', 'small.text-muted.d-block "por '],
          )),
        );
        falhas.push(
          ...(await medir(
            func.page,
            '/app/rh/minha-area#vacinas',
            `${painel} h2:has-text("O RH pediu comprovantes")`,
            esquema,
            [
              '"Esquema incompleto"',
              '"Pendente"',
              '"comprovante enviado, aguarda',
              '"O RH pediu comprovantes"',
              'div.mb-2.text-break "Tríplice viral',
              '"Mensagem fictícia do RH D6',
              'div.mb-2.text-muted "Difteria',
            ],
          )),
        );
        // parte (c): início — as abas da (c) na Minha Área (junção, porte-rh-parte-d.md §12.2), com
        // itens: o não lido ("Novo", "Fixo", "Ler") e o lido com anexo; a pesquisa aberta
        // ("Aguardando resposta", "Responder") e a anônima respondida ("Respondida em", só o dia).
        falhas.push(
          ...(await medir(
            func.page,
            '/app/rh/minha-area#comunicados',
            `${painel} article:has-text("${d.titulos.lido}")`,
            esquema,
            ['"Novo"', '"Fixo"', '"Anexo"', '"Ler ', d.titulos.naoLido.slice(0, 20)],
          )),
        );
        falhas.push(
          ...(await medir(
            func.page,
            '/app/rh/minha-area#pesquisas',
            `${painel} article:has-text("${d.titulos.respondida}")`,
            esquema,
            ['"Aguardando resposta"', '"Responder ', '"Respondida"', '"Anônima"', '"Respondida em '],
          )),
        );
        falhas.push(
          ...(await medir(func.page, '/app/rh/minha-area#denuncias', `${painel} .card`, esquema, [
            '"Abrir denúncia anônima',
          ])),
        );
        // parte (c): fim
        func.vigia.conferir();
      } finally {
        await func.contexto.close();
      }

      const rh = await abrir(browser, aparelho, 'rhCompleto');
      try {
        falhas.push(...(await medir(rh.page, '/app/rh/solicitacoes', 'main tbody tr', esquema)));
        falhas.push(...(await medir(rh.page, '/app/rh/brindes', 'main tbody tr', esquema, ['"Inativo"'])));
        falhas.push(...(await medir(rh.page, '/app/rh/brindes/novo', 'main form', esquema)));
        falhas.push(...(await medir(rh.page, '/app/rh/painel', 'main .stat-card', esquema)));
        falhas.push(...(await medirBusca(rh.page, esquema, d.candidata)));
        rh.vigia.conferir();
      } finally {
        await rh.contexto.close();
      }

      // parte (c): início — o Dashboard de quem tem complaints.view, com uma denúncia aberta: o
      // alerta "Denúncias em aberto" (nunca em cache) e as vacinas ao lado, em col-md-8.
      const comissao = await abrir(browser, aparelho, 'rhPainelComissao');
      try {
        falhas.push(
          ...(await medir(comissao.page, '/app/rh/painel', 'main >> text=Denúncias em aberto', esquema, [
            '"Denúncias em aberto"',
          ])),
        );
        await expect(
          comissao.page.locator('main .col-md-8 .stat-card', { hasText: 'Vacinas dos funcionários' }),
        ).toBeVisible();
        comissao.vigia.conferir();
      } finally {
        await comissao.contexto.close();
      }
      // parte (c): fim

      expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
    } finally {
      await d.apagar();
    }
  });
}
