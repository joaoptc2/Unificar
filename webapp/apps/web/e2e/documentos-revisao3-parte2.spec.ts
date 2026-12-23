/**
 * Correção das correções da parte 2 (Documentos: indicadores), achados de
 * tela (docs/porte-documentos-parte2.md, §19):
 *  - carga1-03: com as séries cortadas no teto do pedido (limiteDasSeries),
 *    a lista diz que a tendência usa os lançamentos mais recentes e marca
 *    com "*" os indicadores cortados;
 *  - web2-04: a 390 px, a fórmula sem espaço (no <code>) não faz a
 *    visualização, a importação nem o lançamento rolarem de lado;
 *  - vc2-web-01: voltar à importação pela própria aba depois de outra aba
 *    trocar as variáveis mostra o "Formato esperado" novo.
 * web1-02 (o foco nos planos de ação, invertido) está em
 * documentos-revisao1-parte2.spec.ts, ao lado do teste original.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { idDoSetor } from './apoio/documentos';
import { chamarApi, entrar, semRolagemHorizontal, unico } from './apoio/telas';

/** Os textos de MENSAGENS_INDICADORES (packages/shared) que a tela mostra. */
const avisoSeriesLimitadas = (n: number) =>
  `Indicadores com muitos lançamentos (marcados com *): a tendência de cada um usa os ${n} lançamentos mais recentes.`;
const tendenciaRecortada = (n: number) => `dos ${n} lançamentos mais recentes`;

interface Variavel {
  codigo: string;
  rotulo: string;
  unidade: string;
}
type Campos = Record<string, unknown> & { variaveis: Variavel[] };

/** O pedaço da resposta da lista que o teste muda. */
interface ListaIndicadores {
  limiteDasSeries: number | null;
  grupos: {
    itens: {
      nome: string;
      lancamentos: number;
      tendencia: { direcao: string; variacaoPct: number } | null;
    }[];
  }[];
}

async function idQualidade(): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoSetor(banco.pool, 'Qualidade');
  } finally {
    await banco.encerrar();
  }
}

function campos(setor: number, extra: Partial<Campos>): Campos {
  return {
    nome: unico('Indicador'),
    periodicidade: 'monthly',
    unidade: '%',
    meta: '10',
    direcao: 'higher_better',
    tolerancia: '0',
    formula: '',
    tipoGrafico: 'line',
    categoria: 'E2ECategoria',
    casas: '1',
    descricao: '',
    setorId: String(setor),
    variaveis: [],
    ...extra,
  };
}

async function criarIndicador(page: Page, c: Campos): Promise<number> {
  const r = await chamarApi(page, 'POST', '/documentos/indicadores', c);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

// Sem o service worker: a lista passa pelo fetch dele, que o page.route não vê.
test.describe('carga1-03', () => {
  test.use({ serviceWorkers: 'block' });

  test('carga1-03: com as séries cortadas, a lista avisa e marca a tendência dos cortados', async ({
    page,
  }) => {
    await entrar(page, 'indGestor');
    // A resposta de verdade, com o corte que o servidor faz no teto do pedido
    // (DOCUMENTOS_LISTA_MAX_PONTOS; o teste de integração cobre o servidor).
    let cortado = '';
    let inteiro = '';
    await page.route(
      (u) => u.pathname.endsWith('/api/documentos/indicadores'),
      async (rota) => {
        const resposta = await rota.fetch();
        const corpo = (await resposta.json()) as ListaIndicadores;
        const itens = corpo.grupos.flatMap((g) => g.itens);
        expect(itens.length).toBeGreaterThanOrEqual(2);
        corpo.limiteDasSeries = 100;
        itens[0]!.lancamentos = 300;
        itens[0]!.tendencia = { direcao: 'down', variacaoPct: -66.67 };
        itens[1]!.lancamentos = 40;
        itens[1]!.tendencia = { direcao: 'up', variacaoPct: 12 };
        cortado = itens[0]!.nome;
        inteiro = itens[1]!.nome;
        await rota.fulfill({ response: resposta, json: corpo });
      },
    );
    await page.goto('/app/documentos/indicadores');
    // Antes: nenhuma tela usava limiteDasSeries — a tendência mudava sem aviso.
    await expect(page.getByRole('note').filter({ hasText: avisoSeriesLimitadas(100) })).toBeVisible();
    const linha = (nome: string) =>
      page.locator('tbody tr').filter({ has: page.getByRole('link', { name: nome, exact: true }) });
    const tendencia = (nome: string) => linha(nome).locator('td[data-rotulo="Tendência"]');
    await expect(tendencia(cortado)).toContainText('*');
    await expect(tendencia(cortado)).toContainText(tendenciaRecortada(100));
    await expect(tendencia(inteiro)).not.toContainText('*');
    await expect(tendencia(inteiro)).not.toContainText(tendenciaRecortada(100));
  });
});

test.describe('web2-04 (correção das correções): a 390 px, a fórmula longa não faz a página rolar de lado', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('visualização, importação e lançamento com códigos de 30 caracteres e fórmula sem espaço', async ({
    page,
  }) => {
    const qualidade = await idQualidade();
    await entrar(page, 'indGestor');
    // O teto do código de variável é 30 (LIMITES_INDICADOR.codigoVariavel).
    const [c1, c2, c3] = [
      'infeccoes_sitio_cirurgico_tot1',
      'cirurgias_limpas_realizadas_t2',
      'pacientes_dia_unidade_inter_t3',
    ];
    const formula = `((${c1}+${c2})/(${c2}+${c3}))*(${c1}/${c3})*100`;
    const nome = unico('Formula longa');
    const id = await criarIndicador(
      page,
      campos(qualidade, {
        nome,
        formula,
        variaveis: [c1, c2, c3].map((codigo) => ({
          codigo,
          rotulo: `Rótulo ${codigo.slice(0, 8)}`,
          unidade: '',
        })),
      }),
    );
    try {
      const conferir = async (caminho: string, pronto: (p: Page) => Promise<void>) => {
        await page.goto(caminho);
        await pronto(page);
        // Antes: a visualização ia a 1 837 px com uma fórmula de 247 caracteres
        // (541 px com uma de 54): o <code> do Bootstrap não quebrava.
        await semRolagemHorizontal(page);
      };
      await conferir(`/app/documentos/indicadores/${id}`, async (p) => {
        await expect(p.getByRole('heading', { level: 1 })).toContainText(nome);
        await expect(p.locator('code').filter({ hasText: formula })).toBeVisible();
      });
      await conferir(`/app/documentos/indicadores/${id}/importar`, async (p) => {
        await expect(p.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();
        await expect(p.locator('code').filter({ hasText: c1 })).toBeVisible();
      });
      await conferir(`/app/documentos/indicadores/${id}/lancamento`, async (p) => {
        await expect(p.locator('code').filter({ hasText: formula })).toBeVisible();
      });
    } finally {
      await chamarApi(page, 'DELETE', `/documentos/indicadores/${id}`);
    }
  });
});

test('vc2-web-01: a importação aberta de novo na mesma aba mostra as variáveis trocadas em outra aba', async ({
  context,
}) => {
  const qualidade = await idQualidade();
  const a = await context.newPage();
  await entrar(a, 'indGestor');
  const base = campos(qualidade, {
    nome: unico('Importacao variaveis'),
    variaveis: [{ codigo: 'aa', rotulo: 'Valor A', unidade: '' }],
  });
  const id = await criarIndicador(a, base);
  try {
    const formato = a.locator('.card').filter({ has: a.getByRole('heading', { name: 'Formato esperado' }) });
    const buscas: string[] = [];
    a.on('request', (r) => {
      if (r.method() === 'GET' && new URL(r.url()).pathname.endsWith(`/indicadores/${id}/importacao`)) {
        buscas.push(r.url());
      }
    });
    await a.goto(`/app/documentos/indicadores/${id}`);
    await a.getByRole('link', { name: 'Importar CSV' }).click();
    await expect(a.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();
    await expect(formato.locator('code').filter({ hasText: /^aa$/ })).toBeVisible();
    await expect(formato.locator('code').filter({ hasText: /^bb$/ })).toHaveCount(0);
    // De volta à visualização pela própria tela (navegação do app, sem recarregar).
    await a.getByRole('link', { name: 'Voltar' }).click();
    await expect(a.getByRole('link', { name: 'Importar CSV' })).toBeVisible();

    // Outra aba (a mesma sessão) acrescenta a variável bb.
    const b = await context.newPage();
    await b.goto('/app/');
    const trocou = await chamarApi(b, 'PUT', `/documentos/indicadores/${id}`, {
      ...base,
      variaveis: [...base.variaveis, { codigo: 'bb', rotulo: 'Valor B', unidade: '' }],
    });
    expect(trocou.status, JSON.stringify(trocou.json)).toBe(200);
    await b.close();

    await a.getByRole('link', { name: 'Importar CSV' }).click();
    await expect(a.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();
    // Antes: o quadro seguia só com aa (uma busca só, a primeira), e o CSV
    // montado por ele não tinha a coluna bb.
    await expect(formato.locator('code').filter({ hasText: /^bb$/ })).toBeVisible();
    expect(buscas).toHaveLength(2);
  } finally {
    await chamarApi(a, 'DELETE', `/documentos/indicadores/${id}`);
  }
});
