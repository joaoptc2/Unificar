/**
 * Dados da Busca Fonada da CCIH para o e2e (docs/porte-enfermagem.md §7.4):
 * cirurgias fictícias com datas relativas a hoje, como o
 * scripts/ambiente-testes.php semeia — uma por situação do painel (ligar, em
 * andamento, aguardando, avisar CCIH, retornos de prótese vencidos, fora da
 * janela de vigilância, cirurgia futura), as de cada fluxo que grava
 * (questionário, retorno, exclusão, rede cortada), uma por caso do roteiro
 * que grava (ROTEIRO) e um lote de 26 num mês antigo para a paginação.
 *
 * Tudo fictício: nomes com o prefixo "ENF5E2E ", celulares com DDD 00. O
 * preparar.ts apaga as linhas do prefixo (as tentativas vão junto, ON DELETE
 * CASCADE) e as recria a cada execução; as listas (procedimentos e médicos)
 * criadas pelos testes levam o mesmo prefixo.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './banco';
import { dataBr, hojeSP, somarDias } from './documentos';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const PREFIXO_ENF = 'ENF5E2E ';

/** Os pacientes semeados, um por situação. */
export const PACIENTES = {
  ligar: 'ENF5E2E Ana Ligar',
  andamento: 'ENF5E2E Bruno Andamento',
  aguardando: 'ENF5E2E Carla Aguardando',
  vermelho: 'ENF5E2E Davi Vermelho',
  protese: 'ENF5E2E Eva Prótese',
  antigo: 'ENF5E2E Fábio Antigo',
  futuro: 'ENF5E2E Gil Futuro',
  excluir: 'ENF5E2E Hilda Excluir',
  questionario: 'ENF5E2E Ivo Questionário',
  rede: 'ENF5E2E Júlia Rede',
  operador: 'ENF5E2E Kátia Operador',
  retorno: 'ENF5E2E Lauro Retorno',
} as const;

/**
 * Um paciente por caso do roteiro (docs/roteiro-de-testes/enfermagem.md)
 * que grava e não cabe nos de cima: cada teste de e2e/enfermagem-roteiro.spec.ts
 * mexe só no seu, então os arquivos podem rodar em paralelo.
 */
export const ROTEIRO = {
  duasTentativas: 'ENF5E2E Mário Duas Tentativas',
  sinais: 'ENF5E2E Nina Sinais',
  cedo: 'ENF5E2E Otto Cedo',
  contatoFeito: 'ENF5E2E Paula Contato Feito',
  obito: 'ENF5E2E Quênia Óbito',
  recusou: 'ENF5E2E Rui Recusou',
  incorreto: 'ENF5E2E Sara Número',
  marcada: 'ENF5E2E Téo Marcada',
  noventa: 'ENF5E2E Úrsula Noventa',
  sessenta: 'ENF5E2E Vera Sessenta',
} as const;

/** Um paciente por caso da revisão, rodada 1 (e2e/enfermagem-revisao1.spec.ts). */
export const REVISAO = {
  sessao: 'ENF5E2E Wagner Sessão',
  rede: 'ENF5E2E Xênia Rede Ficha',
  edicao: 'ENF5E2E Yara Edição',
  caixa: 'ENF5E2E Zeca Caixa',
  muitas: 'ENF5E2E Alice Muitas Ligações',
} as const;

/** Um paciente por caso da revisão, rodada 2 (e2e/enfermagem-revisao2.spec.ts). */
export const REVISAO2 = {
  zerada: 'ENF5E2E Bianca Data Zerada',
  retornoZerado: 'ENF5E2E Caio Retorno Zerado',
  edicao: 'ENF5E2E Diego Edição Dois',
  releitura: 'ENF5E2E Elisa Releitura',
  nomeLongo: 'ENF5E2E Maria Aparecida dos Santos Oliveira Pereira da Conceição Silva',
} as const;

export const MEDICO_E2E = 'ENF5E2E Dr. Fictício';

/** Procedimentos da semente da instalação (sql/modules/enfermagem.sql). */
export const PROCEDIMENTOS = {
  semProtese: 'ABDOMINOPLASTIA',
  outro: 'RINOPLASTIA',
  comProtese: 'MAMOPLASTIA DE AUMENTO (PRÓTESE)',
} as const;

/** O mês do lote da paginação: 14 meses atrás (fora da janela de 180 dias). */
export function mesDoLote(): { mes: number; ano: number } {
  const [a, m] = hojeSP().split('-').map(Number) as [number, number];
  const total = a * 12 + (m - 1) - 14;
  return { mes: (total % 12) + 1, ano: Math.floor(total / 12) };
}

export const dia = (n: number) => somarDias(hojeSP(), n);
export const diaBr = (n: number) => dataBr(dia(n));

/** O aviso de canto (o Flash do PHP) com o texto. */
export function aviso(page: Page, texto: string | RegExp): Locator {
  return page.locator('.portal-avisos .alert').filter({ hasText: texto });
}

/** Uma seção (cartão) da tela pelo título. */
export function secao(page: Page, titulo: string): Locator {
  return page.locator('section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });
}

/** Os selos do cabeçalho da ficha: status, alerta e (com prótese) o prazo. */
export function selos(page: Page): Locator {
  return page.locator('.card-body .d-flex .badge');
}

/** Abre a ficha pelo gesto: buscar na lista e clicar no nome. */
export async function abrirFicha(page: Page, paciente: string): Promise<void> {
  await page.goto('/app/enfermagem/pacientes');
  await page.getByLabel('Buscar').fill(paciente);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByRole('link', { name: paciente, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: paciente })).toBeVisible();
}

export async function idDaCirurgia(paciente: string): Promise<number> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query('SELECT id FROM enf_cirurgias WHERE paciente = ?', [
      paciente,
    ])) as unknown as [{ id: number }[]];
    return linhas[0]!.id;
  } finally {
    await banco.encerrar();
  }
}

interface Cirurgia {
  paciente: string;
  data: string;
  procedimento?: string;
  protese?: boolean;
  celular?: string | null;
  email?: string | null;
  extra?: Record<string, string | number | null>;
  tentativas?: { data: string; resultado: string; sucesso: 0 | 1; fase?: string; observacao?: string }[];
}

async function inserir(pool: Pick<Pool, 'query'>, c: Cirurgia): Promise<number> {
  const protese = c.protese ? 1 : 0;
  const colunas: Record<string, string | number | null> = {
    data_cirurgia: c.data,
    medico: MEDICO_E2E,
    paciente: c.paciente,
    celular: c.celular === undefined ? '00999990000' : c.celular,
    email: c.email ?? null,
    procedimento: c.procedimento ?? PROCEDIMENTOS.semProtese,
    protese,
    prazo_dias: protese ? 90 : 30,
    ...c.extra,
  };
  const nomes = Object.keys(colunas);
  const [r] = (await pool.query(
    `INSERT INTO enf_cirurgias (${nomes.join(', ')}) VALUES (${nomes.map(() => '?').join(', ')})`,
    Object.values(colunas),
  )) as unknown as [{ insertId: number }];
  for (const t of c.tentativas ?? []) {
    await pool.query(
      'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, observacao) VALUES (?, ?, ?, ?, ?, ?)',
      [r.insertId, t.fase ?? 'd30', t.data, t.resultado, t.sucesso, t.observacao ?? null],
    );
  }
  return r.insertId;
}

/** Questionário respondido "sem queixas" (todas as respostas negativas). */
const SEM_QUEIXAS = {
  contato_resultado: 'atendeu',
  febre: 0,
  vermelhidao: 0,
  dor: 0,
  secrecao: 'nao',
  ferida_abriu: 0,
  antibiotico: 0,
  retorno_medico: 'nao',
};

export async function limparEnfermagem(pool: Pool): Promise<void> {
  await pool.query('DELETE FROM enf_cirurgias WHERE paciente LIKE ?', [`${PREFIXO_ENF}%`]);
  await pool.query('DELETE FROM enf_medicos WHERE nome LIKE ?', [`${PREFIXO_ENF}%`]);
  await pool.query('DELETE FROM enf_procedimentos WHERE nome LIKE ?', [`${PREFIXO_ENF}%`]);
}

export async function prepararEnfermagem(pool: Pool): Promise<void> {
  await limparEnfermagem(pool);
  // As duas chaves da configuração no padrão (EF8, EF9).
  await pool.query(
    "DELETE FROM settings WHERE setting_key IN ('enf.resultados_encerram', 'enf.questionario_exige_todas')",
  );
  await pool.query('INSERT INTO enf_medicos (nome, ativo, ordem) VALUES (?, 1, 0)', [MEDICO_E2E]);

  await inserir(pool, { paciente: PACIENTES.ligar, data: dia(-35), celular: '00999990001' });
  await inserir(pool, {
    paciente: PACIENTES.andamento,
    data: dia(-40),
    procedimento: PROCEDIMENTOS.outro,
    tentativas: [{ data: dia(-5), resultado: 'nao_atendeu', sucesso: 0 }],
  });
  await inserir(pool, { paciente: PACIENTES.aguardando, data: dia(-10) });
  // Duas queixas leves (febre e vermelhidão) → AVISAR CCIH; contato depois do 30º dia → realizado.
  await inserir(pool, {
    paciente: PACIENTES.vermelho,
    data: dia(-45),
    extra: { ...SEM_QUEIXAS, contato_data: dia(-10), febre: 1, vermelhidao: 1 },
    tentativas: [{ data: dia(-10), resultado: 'atendeu', sucesso: 1 }],
  });
  // Prótese há 95 dias, contato de 30 dias feito e os retornos de 60 e 90 sem contato: vencidos.
  await inserir(pool, {
    paciente: PACIENTES.protese,
    data: dia(-95),
    procedimento: PROCEDIMENTOS.comProtese,
    protese: true,
    extra: { ...SEM_QUEIXAS, contato_data: dia(-60) },
    tentativas: [{ data: dia(-60), resultado: 'atendeu', sucesso: 1 }],
  });
  await inserir(pool, { paciente: PACIENTES.antigo, data: dia(-400), procedimento: PROCEDIMENTOS.outro });
  await inserir(pool, { paciente: PACIENTES.futuro, data: dia(5) });
  await inserir(pool, {
    paciente: PACIENTES.excluir,
    data: dia(-33),
    tentativas: [
      { data: dia(-2), resultado: 'nao_atendeu', sucesso: 0 },
      { data: dia(-1), resultado: 'caixa', sucesso: 0 },
    ],
  });
  await inserir(pool, { paciente: PACIENTES.questionario, data: dia(-36) });
  await inserir(pool, { paciente: PACIENTES.rede, data: dia(-34) });
  await inserir(pool, { paciente: PACIENTES.operador, data: dia(-37) });
  // Prótese há 70 dias: o retorno de 60 já pode ligar (vencido), o de 90 aguardando.
  await inserir(pool, {
    paciente: PACIENTES.retorno,
    data: dia(-70),
    procedimento: PROCEDIMENTOS.comProtese,
    protese: true,
    extra: { ...SEM_QUEIXAS, contato_data: dia(-38) },
    tentativas: [{ data: dia(-38), resultado: 'atendeu', sucesso: 1 }],
  });

  // Casos do roteiro (ENF-08 a ENF-22).
  await inserir(pool, {
    paciente: ROTEIRO.duasTentativas,
    data: dia(-40),
    tentativas: [
      { data: dia(-6), resultado: 'nao_atendeu', sucesso: 0 },
      { data: dia(-4), resultado: 'nao_atendeu', sucesso: 0 },
    ],
  });
  await inserir(pool, { paciente: ROTEIRO.sinais, data: dia(-35) });
  await inserir(pool, { paciente: ROTEIRO.cedo, data: dia(-10) });
  await inserir(pool, {
    paciente: ROTEIRO.contatoFeito,
    data: dia(-35),
    extra: { ...SEM_QUEIXAS, contato_data: dia(-4) },
    tentativas: [{ data: dia(-4), resultado: 'atendeu', sucesso: 1 }],
  });
  await inserir(pool, { paciente: ROTEIRO.obito, data: dia(-33) });
  await inserir(pool, { paciente: ROTEIRO.recusou, data: dia(-31) });
  await inserir(pool, { paciente: ROTEIRO.incorreto, data: dia(-31) });
  await inserir(pool, { paciente: ROTEIRO.marcada, data: dia(10) });
  // Prótese há 65 dias: contato de 30 e retorno de 60 feitos; o de 90 aguardando.
  await inserir(pool, {
    paciente: ROTEIRO.noventa,
    data: dia(-65),
    procedimento: PROCEDIMENTOS.comProtese,
    protese: true,
    extra: {
      ...SEM_QUEIXAS,
      contato_data: dia(-34),
      contato60_data: dia(-3),
      contato60_resultado: 'atendeu',
      contato60_sinais: 0,
    },
    tentativas: [
      { data: dia(-34), resultado: 'atendeu', sucesso: 1 },
      { data: dia(-3), resultado: 'atendeu', sucesso: 1, fase: 'd60' },
    ],
  });
  // Prótese há 70 dias, contato de 30 feito sem queixas: o retorno de 60 já pode ligar.
  await inserir(pool, {
    paciente: ROTEIRO.sessenta,
    data: dia(-70),
    procedimento: PROCEDIMENTOS.comProtese,
    protese: true,
    extra: { ...SEM_QUEIXAS, contato_data: dia(-38) },
    tentativas: [{ data: dia(-38), resultado: 'atendeu', sucesso: 1 }],
  });

  // Revisão, rodada 1 (web1-01, web1-03, web1-05, carga1-02).
  await inserir(pool, { paciente: REVISAO.sessao, data: dia(-36) });
  await inserir(pool, { paciente: REVISAO.rede, data: dia(-36) });
  await inserir(pool, { paciente: REVISAO.edicao, data: dia(-37), celular: '00999990077' });
  await inserir(pool, {
    paciente: REVISAO.caixa,
    data: dia(-33),
    tentativas: [{ data: dia(-1), resultado: 'caixa', sucesso: 0 }],
  });
  // 250 ligações sem sucesso: a ficha mostra as 200 mais recentes e o total.
  await inserir(pool, {
    paciente: REVISAO.muitas,
    data: dia(-50),
    tentativas: Array.from({ length: 250 }, (_, i) => ({
      data: dia(-49 + Math.floor(i / 6)),
      resultado: 'nao_atendeu',
      sucesso: 0 as const,
    })),
  });

  // Revisão, rodada 2 (fid2-01, web2-01, web2-03, web2-05).
  await inserir(pool, { paciente: REVISAO2.edicao, data: dia(-37), celular: '00999990088' });
  await inserir(pool, { paciente: REVISAO2.releitura, data: dia(-31) });
  // Nome de 70 caracteres na fila do painel ("ligar" desde há 28 dias: no topo).
  await inserir(pool, { paciente: REVISAO2.nomeLongo, data: dia(-58) });
  // fid2-01: data zerada no questionário e no retorno de 60 (só fora do modo
  // estrito: banco antigo, envio forjado), numa conexão própria.
  const conexao = await pool.getConnection();
  try {
    await conexao.query("SET SESSION sql_mode = ''");
    await inserir(conexao, {
      paciente: REVISAO2.zerada,
      data: dia(-43),
      extra: { ...SEM_QUEIXAS, contato_data: '0000-00-00' },
    });
    await inserir(conexao, {
      paciente: REVISAO2.retornoZerado,
      data: dia(-104),
      procedimento: PROCEDIMENTOS.comProtese,
      protese: true,
      extra: {
        ...SEM_QUEIXAS,
        contato_data: dia(-70),
        contato60_data: '0000-00-00',
        contato60_resultado: 'atendeu',
      },
    });
  } finally {
    await conexao.query('SET SESSION sql_mode = DEFAULT').catch(() => undefined);
    conexao.release();
  }

  // Lote da paginação: 26 cirurgias nos dias 1 a 26 do mês do lote.
  const { mes, ano } = mesDoLote();
  for (let i = 1; i <= 26; i++) {
    const data = `${ano}-${String(mes).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
    await inserir(pool, {
      paciente: `${PREFIXO_ENF}Lote ${String(i).padStart(2, '0')}`,
      data,
      celular: null,
    });
  }
}
