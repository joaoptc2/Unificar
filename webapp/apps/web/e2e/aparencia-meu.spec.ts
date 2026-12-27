/**
 * Meu espaço e Assistente nos temas (junção da etapa 8, visual-02): todas as
 * telas do módulo nos modos claro, escuro e "seguir o aparelho" com o
 * aparelho escuro, sem texto abaixo de 4,5:1 (3:1 no texto grande) no
 * <main>, com a mesma conta do aparencia-juncao e do aparencia-rh-parte-d
 * (apoio/contraste.ts: o que tem imagem ou degradê atrás fica de fora; a
 * opacidade dos ancestrais entra).
 *
 * As telas, com dados para que nenhuma passe medida pelo estado vazio:
 * - o Hoje e a agenda nas vistas semana, mês e ano (compromissos com cor,
 *   de dia inteiro e com hora; no ano, os dias de fora do mês — antes, pela
 *   opacidade, em 2,10:1 no claro e 2,69:1 no escuro e no automático, as 76
 *   células de cada tema; visual-01);
 * - notas (fixada, colorida, comum) e tarefas (atrasada, fazendo, concluída);
 * - solicitações recebidas e enviadas, também as encerradas (os cinco
 *   selos), e o pedido aberto com as respostas do formulário e a resposta de
 *   quem recebeu;
 * - formulários: a lista (ativo, inativo e o de outra pessoa), a edição com
 *   as perguntas (editáveis e travadas pelo pedido) e o responder com o
 *   componente de perguntas (com o "Sim", o "Não", a nota e uma opção
 *   marcados: o "Sim" marcado ficava em 3,94:1 no tema escuro, corrigido na
 *   camada de contraste do portal.css);
 * - e-mail sem conta, a lista e a leitura (a caixa respondida no navegador,
 *   page.route, como no meu-revisao2: nada sai da máquina);
 * - o Assistente com o saldo do teto e o aviso das marcas (texto fictício
 *   com palavra de contexto assistencial; nada vai para a API de IA: a
 *   prévia é do servidor);
 * - a Administração › Assistente (IA): configuração e uso, com a barra do uso
 *   do mês em 50%, 75% e 95% (as três cores da barra).
 *
 * Cada medida prova que o que importa entrou nela (provas), a mesma regra do
 * aparencia-rh-parte-d, e confere a paleta que a folha da marca aplicou
 * (--portal-esquema). Muda a marca do banco do e2e (theme_mode): roda no
 * projeto `exclusivos` (o nome começa por "aparencia"), guarda a marca antes
 * e a devolve no fim. Os dados são só das contas e2e_meu_* (fictícios) e saem
 * no fim (limparMeu).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Meu } from '@unificar/shared';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import type { NomeConta } from './apoio/contas';
import { abaixoDoMinimo, medirContraste, type Medida } from './apoio/contraste';
import { idDe, limparMeu } from './apoio/meu';
import { chamarApi, entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const TELA = { width: 1400, height: 1000 };
const ids = { ana: 0, bia: 0 };
/** Teto do mês do assistente nos testes, em centavos de dólar (US$ 20,00). */
const TETO = 2000;

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  await limparMeu(banco.pool);
  ids.ana = await idDe(banco.pool, 'e2e_meu_ana');
  ids.bia = await idDe(banco.pool, 'e2e_meu_bia');
});

test.afterAll(async () => {
  try {
    await limparMeu(banco.pool);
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

const esquemaNaTela = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--portal-esquema').trim());

/** A paleta do modo recém-gravado (num servidor de fora a marca fica MARCA_CACHE_MS em cache). */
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

function provar(medidas: Medida[], provas: readonly string[], onde: string): void {
  for (const p of provas) {
    expect(
      medidas.some((m) => m.onde.includes(p)),
      `${onde}: ${p} entrou na medida`,
    ).toBe(true);
  }
}

/** Mede o <main> da tela já aberta (e pronta) e devolve as peças abaixo do mínimo. */
async function medirAberta(
  page: Page,
  onde: string,
  esquema: string,
  provas: readonly string[] = [],
): Promise<string[]> {
  await esperarPaleta(page, esquema, onde);
  // A cor de um botão recém-marcado muda com a transição do Bootstrap (.15s): medida no meio
  // dela, o "Sim" marcado saía com o fundo translúcido (2,01:1). Mede-se o estado final.
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition)));
  const medidas = await medirContraste(page, 'main');
  provar(medidas, provas, onde);
  expect(await esquemaNaTela(page), `${onde}: paleta aplicada`).toBe(esquema);
  return abaixoDoMinimo(medidas).map((m) => `${onde}: ${m.onde} ${m.razao}:1`);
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
  return medirAberta(page, caminho, esquema, provas);
}

async function abrir(browser: Browser, aparelho: 'light' | 'dark', conta: NomeConta) {
  // As respostas simuladas da caixa (page.route) só valem para o que a página pede.
  const contexto = await browser.newContext({
    viewport: TELA,
    colorScheme: aparelho,
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrar(page, conta);
  return { contexto, vigia, page };
}

function hojeSp(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

async function inserir(sql: string, valores: unknown[]): Promise<number> {
  const [r] = (await banco.pool.query(sql, valores)) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

/**
 * As perguntas de um formulário: os oito tipos do banco (TIPOS_CAMPO_MEU_BANCO)
 * e um segundo sim/não, para medir o "Sim" e o "Não" marcados.
 */
async function perguntas(formulario: number): Promise<number[]> {
  const campos: [string, string, string | null][] = [
    ['Nome do setor (e2e)', 'text', null],
    ['Descreva o pedido (e2e)', 'textarea', null],
    ['Turno (e2e)', 'choice', JSON.stringify(['Manhã', 'Tarde', 'Noite'])],
    ['Materiais (e2e)', 'multiple', JSON.stringify(['Luvas', 'Gaze'])],
    ['É urgente? (e2e)', 'yes_no', null],
    ['Quantidade (e2e)', 'number', null],
    ['Para quando (e2e)', 'date', null],
    ['Nota do atendimento (e2e)', 'rating', null],
    ['Precisa de retorno? (e2e)', 'yes_no', null],
  ];
  const saida: number[] = [];
  for (const [i, [rotulo, tipo, opcoes]] of campos.entries()) {
    saida.push(
      await inserir(
        `INSERT INTO meu_formulario_campos (formulario_id, rotulo, tipo, opcoes, obrigatorio, ajuda, ordem)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [formulario, rotulo, tipo, opcoes, i === 0 ? 1 : 0, i === 0 ? 'Ajuda fictícia (e2e)' : null, i],
      ),
    );
  }
  return saida;
}

/**
 * Os dados da Ana (e da Bia, que pede e publica um formulário), gravados uma
 * vez para os três modos: compromissos de hoje (com hora e cor, de dia
 * inteiro, com a cor amarela da paleta), notas, tarefas, um pedido em cada
 * situação e os formulários (o da Ana com pedido, de perguntas travadas; o
 * inativo, sem pedido, de perguntas editáveis; o da Bia, que a Ana responde).
 */
async function gravarDados() {
  const hoje = hojeSp();
  const { ana, bia } = ids;
  await inserir(
    `INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, cor) VALUES
       (?, 'Reunião da escala (e2e)', 'Sala 2', ?, ?, 0, NULL),
       (?, 'Plantão extra (e2e)', NULL, ?, ?, 1, '#dc3545'),
       (?, 'Treinamento (e2e)', NULL, ?, ?, 0, '#ffc107')`,
    [
      ana,
      `${hoje} 10:00:00`,
      `${hoje} 11:00:00`,
      ana,
      `${hoje} 00:00:00`,
      `${hoje} 23:59:59`,
      ana,
      `${hoje} 14:00:00`,
      `${hoje} 15:00:00`,
    ],
  );
  await inserir(
    `INSERT INTO meu_notas (user_id, titulo, conteudo, cor, fixada) VALUES
       (?, 'Ramais (e2e)', 'UTI: 2201', '#fff8c5', 1),
       (?, 'Lembrete azul (e2e)', 'Corpo fictício.', '#dbeafe', 0),
       (?, 'Nota comum (e2e)', 'Corpo fictício.', NULL, 0)`,
    [ana, ana, ana],
  );
  await inserir(
    `INSERT INTO meu_tarefas (user_id, titulo, prazo, prioridade, situacao, concluida_em) VALUES
       (?, 'Relatório atrasado (e2e)', DATE_SUB(?, INTERVAL 2 DAY), 'alta', 'aberta', NULL),
       (?, 'Conferir a escala (e2e)', ?, 'normal', 'fazendo', NULL),
       (?, 'Tarefa feita (e2e)', NULL, 'baixa', 'concluida', NOW())`,
    [ana, hoje, ana, hoje, ana],
  );
  // Formulários: dois da Ana (um ativo, um inativo) e um da Bia, que a Ana responde.
  const formAna = await inserir(
    "INSERT INTO meu_formularios (user_id, titulo, descricao, ativo) VALUES (?, 'Pedido de material (e2e)', 'Descrição fictícia.', 1)",
    [ana],
  );
  const formAntigo = await inserir(
    "INSERT INTO meu_formularios (user_id, titulo, descricao, ativo) VALUES (?, 'Formulário antigo (e2e)', NULL, 0)",
    [ana],
  );
  const formBia = await inserir(
    "INSERT INTO meu_formularios (user_id, titulo, descricao, ativo) VALUES (?, 'Troca de plantão (e2e)', 'Descrição fictícia da Bia.', 1)",
    [bia],
  );
  const camposAna = await perguntas(formAna);
  await perguntas(formAntigo);
  await perguntas(formBia);
  // Os pedidos: recebidos pela Ana em cada situação e dois enviados por ela.
  const pendente = await inserir(
    `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, formulario_id, titulo, mensagem, prioridade, prazo, situacao)
     VALUES (?, ?, ?, 'Material pelo formulário (e2e)', 'Mensagem fictícia.', 'alta', ?, 'pendente')`,
    [bia, ana, formAna, hoje],
  );
  const respostas: [number, number | null, string | null][] = [
    [camposAna[0]!, null, 'Setor fictício'],
    [camposAna[1]!, null, 'Texto fictício do pedido.'],
    [camposAna[2]!, null, 'Tarde'],
    [camposAna[3]!, null, JSON.stringify(['Luvas', 'Gaze'])],
    [camposAna[4]!, null, 'sim'],
    [camposAna[5]!, null, '3'],
    [camposAna[6]!, null, hoje],
    [camposAna[7]!, 4, null],
  ];
  for (const [campo, nota, resposta] of respostas) {
    await inserir(
      'INSERT INTO meu_formulario_respostas (solicitacao_id, campo_id, nota, resposta) VALUES (?, ?, ?, ?)',
      [pendente, campo, nota, resposta],
    );
  }
  await inserir(
    `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao) VALUES
       (?, ?, 'Pedido aceito (e2e)', 'normal', 'aceita')`,
    [bia, ana],
  );
  const concluida = await inserir(
    `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao, resposta, respondida_em)
     VALUES (?, ?, 'Pedido concluído (e2e)', 'baixa', 'concluida', 'Resposta fictícia da Ana.', NOW())`,
    [bia, ana],
  );
  await inserir(
    `INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao, resposta, respondida_em) VALUES
       (?, ?, 'Pedido recusado (e2e)', 'normal', 'recusada', 'Resposta fictícia da Bia.', NOW()),
       (?, ?, 'Pedido cancelado (e2e)', 'normal', 'cancelada', NULL, NULL)`,
    [ana, bia, ana, bia],
  );
  return { formAna, formAntigo, formBia, pendente, concluida };
}

type Dados = Awaited<ReturnType<typeof gravarDados>>;
let dados: Dados;

/** O uso do assistente no mês em `pct`% do teto (ia_uso, como a chamada gravaria). */
async function usoDoMes(pct: number): Promise<void> {
  await banco.pool.query('DELETE FROM ia_uso WHERE user_id IN (?, ?)', [ids.ana, ids.bia]);
  await banco.pool.query(
    `INSERT INTO ia_uso (user_id, funcao, modelo, tokens_in, tokens_out, milicentavos, chars_enviados, ok, ms)
     VALUES (?, 'organizar', 'modelo-teste-a', 1200, 300, ?, 80, 1, 900),
            (?, 'resumir', 'modelo-teste-a', 10, 0, 0, 10, 0, 50)`,
    [ids.ana, Math.round((TETO * pct * 1000) / 100), ids.ana],
  );
}

/** O assistente ligado pela API da administração, com chave e modelo fictícios e o teto do mês. */
async function ligarAssistente(page: Page): Promise<void> {
  const r = await chamarApi(page, 'PUT', '/admin/assistente', {
    ativo: '1',
    chave: 'chave-ficticia-e2e-0004',
    remover_chave: '',
    modelo: 'modelo-teste-a',
    teto: String(TETO),
    modelos: [{ id: 'modelo-teste-a', rotulo: 'Modelo de teste A', entrada: 300, saida: 1500 }],
  });
  expect(r.status).toBe(200);
}

const CONTA: Meu.ContaResposta = {
  configurada: true,
  host: 'imap.example.com',
  porta: 993,
  seguranca: 'ssl',
  usuario: 'e2e_meu_ana@example.com',
  caixa: 'INBOX',
  smtpHost: 'smtp.example.com',
  smtpPorta: 465,
  smtpSeg: 'ssl',
  ultimoOk: null,
  aberta: true,
  conexaoSegura: true,
};
const DE = { nome: 'Remetente Fictício', email: 'remetente@example.com' };

/** A caixa aberta com uma lida e uma não lida, e a mensagem 7, no formato real da API. */
async function simularCaixa(page: Page): Promise<void> {
  await page.route('**/app/api/meu/email', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CONTA) }),
  );
  await page.route('**/app/api/meu/email/mensagens', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        mensagens: [
          { uid: 7, de: DE, assunto: 'Escala (e2e)', data: '2026-12-16 15:30:00', lida: false },
          { uid: 6, de: DE, assunto: 'Aviso lido (e2e)', data: '2026-12-15 09:10:00', lida: true },
        ],
        erro: null,
        trancou: false,
      } satisfies Meu.ListaEmailResposta),
    }),
  );
  const corpo: Meu.MensagemLida = {
    uid: 7,
    de: DE,
    para: 'e2e_meu_ana@example.com',
    assunto: 'Escala (e2e)',
    data: '2026-12-16 15:30:00',
    html: '<p>Texto da mensagem (e2e).</p><p style="color:#666666">Assinatura fictícia.</p>',
    texto: 'Texto da mensagem (e2e).',
    anexos: [{ nome: 'escala.pdf', tipo: 'application/pdf', bytes: 12_345 }],
    truncada: false,
    imagensBloqueadas: true,
    htmlGrandeDemais: false,
    assuntoResposta: 'Re: Escala (e2e)',
    citacao: '> Texto da mensagem (e2e).',
  };
  await page.route('**/app/api/meu/email/mensagens/7', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) }),
  );
}

test('dados do Meu espaço e o assistente ligado com teto', async ({ browser }) => {
  dados = await gravarDados();
  const adm = await browser.newContext({ serviceWorkers: 'block' });
  const page = await adm.newPage();
  await entrar(page, 'admin');
  await ligarAssistente(page);
  await adm.close();
  await usoDoMes(50);
});

for (const { modo, aparelho, esquema } of MODOS) {
  test(`Meu espaço e Assistente no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo do mínimo`, async ({
    browser,
  }) => {
    // Umas vinte telas medidas por modo (cada medida percorre o <main> inteiro).
    test.setTimeout(300_000);
    expect(dados, 'os dados do primeiro caso').toBeDefined();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    await usoDoMes(50);
    const falhas: string[] = [];

    const ana = await abrir(browser, aparelho, 'meuAna');
    try {
      const p = ana.page;
      falhas.push(
        ...(await medir(p, '/app/meu', 'main >> text=Reunião da escala (e2e)', esquema, [
          'Reunião da escala',
          'Relatório atrasado',
          'Ramais (e2e)',
        ])),
      );
      falhas.push(
        ...(await medir(p, '/app/meu/agenda?vista=semana', 'main >> text=Treinamento (e2e)', esquema, [
          'Plantão extra',
          'Treinamento',
        ])),
      );
      falhas.push(
        ...(await medir(p, '/app/meu/agenda?vista=mes', 'main .agenda-chip', esquema, [
          'agenda-chip',
          'agenda-hora',
          'agenda-dianum',
        ])),
      );
      // visual-01: os dias de fora do mês entram na medida (antes, 2,10:1 pela opacidade).
      falhas.push(
        ...(await medir(p, '/app/meu/agenda?vista=ano', 'main .agenda-mini-ev', esquema, [
          'td.agenda-mini-fora',
          'agenda-mini-ev',
        ])),
      );
      falhas.push(
        ...(await medir(p, '/app/meu/notas', 'main >> text=Lembrete azul (e2e)', esquema, [
          'Ramais (e2e)',
          'Lembrete azul (e2e)',
          'Nota comum (e2e)',
        ])),
      );
      falhas.push(
        ...(await medir(p, '/app/meu/tarefas', 'main >> text=Tarefa feita (e2e)', esquema, [
          'Relatório atrasado',
          'Conferir a escala',
          'Tarefa feita',
        ])),
      );
      // Solicitações: as abertas e, com "todas", as encerradas (os cinco selos entre as duas abas).
      falhas.push(
        ...(await medir(p, '/app/meu/solicitacoes', 'main >> text=Material pelo formulário (e2e)', esquema, [
          '"Pendente"',
          '"Aceita"',
        ])),
      );
      falhas.push(
        ...(await medir(
          p,
          '/app/meu/solicitacoes?aba=recebidas&todas=1',
          'main >> text=Pedido concluído (e2e)',
          esquema,
          ['"Concluída"', '"Pendente"'],
        )),
      );
      falhas.push(
        ...(await medir(
          p,
          '/app/meu/solicitacoes?aba=enviadas&todas=1',
          'main >> text=Pedido cancelado (e2e)',
          esquema,
          ['"Recusada"', '"Cancelada"'],
        )),
      );
      // O pedido aberto com as respostas do formulário (e os botões de quem recebe) e o encerrado com a resposta.
      falhas.push(
        ...(await medir(p, `/app/meu/solicitacoes?ver=${dados.pendente}`, 'main section.card dl', esquema, [
          'Nota do atendimento',
          'Setor fictício',
          'Aceitar',
        ])),
      );
      falhas.push(
        ...(await medir(
          p,
          `/app/meu/solicitacoes?aba=recebidas&todas=1&ver=${dados.concluida}`,
          'main section.card .alert-light',
          esquema,
          ['Resposta fictícia da Ana', 'Resposta de '],
        )),
      );
      // Formulários: a lista, a edição (o construtor) e o responder (o componente de perguntas).
      falhas.push(
        ...(await medir(p, '/app/meu/formularios', 'main >> text=Troca de plantão (e2e)', esquema, [
          '"inativo"',
          'Pedido de material',
          'Troca de plantão',
        ])),
      );
      falhas.push(
        ...(await medir(p, `/app/meu/formularios?editar=${dados.formAntigo}`, 'main .q-card', esquema, [
          'Perguntas 9',
          'badge.bg-secondary',
          '"Obrigatória"',
        ])),
      );
      // O formulário com pedido: as perguntas travadas e os dois avisos.
      falhas.push(
        ...(await medir(p, `/app/meu/formularios?editar=${dados.formAna}`, 'main .q-card', esquema, [
          'perguntas estão travadas',
          'As perguntas estão travadas',
        ])),
      );
      await p.goto(`/app/meu/formularios/${dados.formBia}/responder`);
      await esperarPaleta(p, esquema, 'responder');
      await expect(p.getByRole('heading', { level: 1, name: 'Troca de plantão (e2e)' })).toBeVisible();
      // O "Sim", o "Não", a nota (as estrelas acesas) e uma opção marcados: os estados escolhidos
      // entram na medida (o "Sim" marcado ficava em 3,94:1 no escuro antes da camada de contraste).
      await p
        .getByRole('radiogroup', { name: /É urgente\? \(e2e\)/ })
        .getByText('Sim')
        .click({ timeout: 10_000 });
      await expect(
        p.getByRole('radiogroup', { name: /É urgente\?/ }).getByRole('radio', { name: 'Sim' }),
      ).toBeChecked();
      const retorno = p.getByRole('radiogroup', { name: /Precisa de retorno\? \(e2e\)/ });
      await retorno.getByText('Não').click({ timeout: 10_000 });
      await expect(retorno.getByRole('radio', { name: 'Não' })).toBeChecked();
      // O rádio da estrela fica sob o rótulo (perguntas.css): o clique vai no rótulo, como o da pessoa.
      await p.locator('.estrelas label[title="4 estrela(s)"]').click({ timeout: 10_000 });
      await expect(p.getByRole('radio', { name: '4 estrela(s)' })).toBeChecked();
      await p.getByLabel('Manhã').check({ timeout: 10_000 });
      falhas.push(
        ...(await medirAberta(p, 'responder', esquema, [
          'Nota do atendimento',
          'Descrição fictícia da Bia',
          '"Sim"',
          '"Não"',
          'Enviar para',
        ])),
      );
      // E-mail: sem conta (o formulário da conta), a lista e a leitura.
      falhas.push(
        ...(await medir(p, '/app/meu/email', 'main >> text=Servidor de leitura (IMAP)', esquema, [
          'Servidor de leitura (IMAP)',
        ])),
      );
      await simularCaixa(p);
      falhas.push(
        ...(await medir(p, '/app/meu/email', 'main >> text=Aviso lido (e2e)', esquema, [
          'Escala (e2e)',
          'Aviso lido (e2e)',
        ])),
      );
      falhas.push(
        ...(await medir(p, '/app/meu/email?ver=7', 'main .meu-email-corpo', esquema, [
          'Texto da mensagem (e2e)',
          'escala.pdf',
        ])),
      );
      await p.unrouteAll({ behavior: 'ignoreErrors' });
      // Assistente: o saldo do teto e o aviso das marcas (a prévia é do servidor; nada sai para a API de IA).
      await p.goto('/app/meu/assistente?funcao=organizar');
      await esperarPaleta(p, esquema, 'assistente');
      await expect(p.getByText(/^Resta US\$ 10,00 no mês$/)).toBeVisible();
      await p.getByLabel('Sua anotação').fill('Paciente do leito 3: pedir a troca do curativo (e2e).');
      await p.getByRole('button', { name: 'Revisar o que será enviado' }).click();
      await expect(p.getByText('Parei antes de enviar.')).toBeVisible();
      falhas.push(
        ...(await medirAberta(p, 'assistente', esquema, [
          'Resta US$',
          'Parei antes de enviar',
          'sai do hospital',
          'meu-previa',
        ])),
      );
      ana.vigia.conferir();
    } finally {
      await ana.contexto.close();
    }

    // Administração › Assistente (IA): a configuração e o uso do mês nas três cores da barra.
    const adm = await abrir(browser, aparelho, 'admin');
    try {
      const p = adm.page;
      falhas.push(
        ...(await medir(p, '/app/admin/assistente', 'main .meu-uso .progress-bar', esquema, [
          'Uso deste mês',
          'Gasto estimado',
          'progress-bar',
          'Teto do mês',
        ])),
      );
      for (const pct of [75, 95]) {
        await usoDoMes(pct);
        await p.reload();
        await expect(p.locator('main .meu-uso .progress-bar')).toHaveText(`${pct}%`);
        falhas.push(...(await medirAberta(p, `admin, uso em ${pct}%`, esquema, ['progress-bar'])));
      }
      adm.vigia.conferir();
    } finally {
      await adm.contexto.close();
    }

    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
  });
}
