/**
 * Indicadores e planos de ação para o e2e (docs/porte-documentos-parte2.md):
 * recriados a cada execução direto no banco do e2e, depois dos setores e das
 * contas (apoio/documentos.ts). Tudo fictício e com o prefixo "E2E ": o
 * preparo apaga os da execução anterior — os criados pelos testes também — e
 * os lançamentos, as variáveis e os planos vão junto (ON DELETE CASCADE).
 *
 * Os semeados são só lidos pelos testes (painel, visualização, gráficos,
 * escopo); quem grava cria o próprio indicador ("E2E ..." com sufixo único),
 * para dois workers não mexerem nos mesmos números.
 */
import type { abrirBanco } from './banco';
import { idDoSetor, hojeSP, somarDias, somarMeses } from './documentos';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const INDICADORES_SEMEADOS = {
  /** Qualidade, mensal, variáveis a/b, fórmula (a/b)*100, 14 lançamentos, meta 80 (≥), na meta. */
  qualidade: 'E2E Adesão à higiene das mãos (exemplo)',
  /** CCIH, valor direto, meta 2 (≤) com tolerância 0,5: o último (3,1) fora da meta. */
  ccih: 'E2E Densidade de IPCS (exemplo)',
  /** Sem setor (institucional) e sem lançamentos. */
  semDados: 'E2E Indicador sem dados (exemplo)',
} as const;

export const ACOES_SEMEADAS = {
  /** Pendente, prazo 10 dias atrás: "ATRASADA". */
  atrasada: 'E2E Revisar dispensadores de álcool (exemplo)',
  /** Em andamento, no indicador da CCIH. */
  andamento: 'E2E Treinar a equipe da CCIH (exemplo)',
} as const;

/** Os 14 resultados mensais do indicador da Qualidade (o mais antigo primeiro). */
export const SERIE_QUALIDADE = [80, 82, 78, 85, 88, 84, 90, 86, 83, 87, 89, 91, 84, 85] as const;
/** Os 3 valores do indicador da CCIH (o mais antigo primeiro). */
export const SERIE_CCIH = [1.8, 2.2, 3.1] as const;

/** O primeiro dia do mês, `meses` meses antes do atual ('AAAA-MM-01'). */
export function inicioDoMes(meses: number): string {
  return `${somarMeses(hojeSP(), -meses).slice(0, 7)}-01`;
}

async function inserir(pool: Pool, tabela: string, linha: Record<string, unknown>): Promise<number> {
  const colunas = Object.keys(linha);
  const [r] = (await pool.query(
    `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`,
    Object.values(linha),
  )) as unknown as [{ insertId: number }];
  return r.insertId;
}

export async function prepararIndicadores(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM doc_indicators WHERE name LIKE 'E2E %'");

  const [gestores] = (await pool.query(
    "SELECT id FROM users WHERE username = 'e2e_ind_gestor'",
  )) as unknown as [{ id: number }[]];
  const gestor = gestores[0]?.id ?? null;
  const qualidade = await idDoSetor(pool, 'Qualidade');
  const ccih = await idDoSetor(pool, 'CCIH');

  // 1) Qualidade: a = ações conformes, b = oportunidades (200 por mês).
  const q = await inserir(pool, 'doc_indicators', {
    hospital_id: 1,
    sector_id: qualidade,
    name: INDICADORES_SEMEADOS.qualidade,
    type: 'monthly',
    unit: '%',
    goal: '80',
    formula: '(a/b)*100',
    goal_numeric: '80',
    goal_direction: 'higher_better',
    goal_tolerance: '5',
    benchmark_value: '85',
    benchmark_source: 'Referência fictícia',
    responsible_user_id: gestor,
    accreditation: 'ONA, JCI',
    chart_type: 'line',
    category: 'Segurança do Paciente',
    decimal_places: 1,
    description: 'Indicador fictício do e2e: percentual de oportunidades com a higiene das mãos feita.',
    created_by: gestor,
  });
  const varA = await inserir(pool, 'doc_indicator_variables', {
    indicator_id: q,
    code: 'a',
    label: 'Ações conformes',
    unit: 'ações',
    display_order: 0,
  });
  const varB = await inserir(pool, 'doc_indicator_variables', {
    indicator_id: q,
    code: 'b',
    label: 'Oportunidades observadas',
    unit: 'oportunidades',
    display_order: 1,
  });
  let ultimoQ = 0;
  for (const [i, valor] of SERIE_QUALIDADE.entries()) {
    const meses = SERIE_QUALIDADE.length - i;
    const dado = await inserir(pool, 'doc_indicator_data', {
      indicator_id: q,
      reference_date: inicioDoMes(meses),
      value: String(valor),
      observations: i === SERIE_QUALIDADE.length - 1 ? 'Lançamento fictício do e2e.' : null,
      recorded_by: gestor,
    });
    await inserir(pool, 'doc_indicator_data_values', {
      data_id: dado,
      variable_id: varA,
      value: String(valor * 2),
    });
    await inserir(pool, 'doc_indicator_data_values', { data_id: dado, variable_id: varB, value: '200' });
    ultimoQ = dado;
  }

  // 2) CCIH: valor direto, quanto menor melhor.
  const c = await inserir(pool, 'doc_indicators', {
    hospital_id: 1,
    sector_id: ccih,
    name: INDICADORES_SEMEADOS.ccih,
    type: 'monthly',
    unit: 'por mil CVC-dia',
    goal: '2',
    goal_numeric: '2',
    goal_direction: 'lower_better',
    goal_tolerance: '0.5',
    chart_type: 'bar',
    category: 'Controle de Infecção',
    decimal_places: 2,
    description: 'Indicador fictício do e2e (CCIH).',
    created_by: gestor,
  });
  for (const [i, valor] of SERIE_CCIH.entries()) {
    await inserir(pool, 'doc_indicator_data', {
      indicator_id: c,
      reference_date: inicioDoMes(SERIE_CCIH.length - i),
      value: String(valor),
      recorded_by: gestor,
    });
  }

  // 3) Sem setor e sem dados.
  await inserir(pool, 'doc_indicators', {
    hospital_id: 1,
    sector_id: null,
    name: INDICADORES_SEMEADOS.semDados,
    type: 'yearly',
    unit: 'casos',
    goal_direction: 'higher_better',
    chart_type: 'line',
    category: 'Gestão',
    decimal_places: 0,
    created_by: gestor,
  });

  // Planos de ação: um atrasado na Qualidade, um em andamento na CCIH.
  const hoje = hojeSP();
  await inserir(pool, 'doc_indicator_actions', {
    indicator_id: q,
    data_id: ultimoQ,
    title: ACOES_SEMEADAS.atrasada,
    description: 'Ação fictícia do e2e.',
    action_type: 'corrective',
    responsible: 'Qualidade (fictício)',
    due_date: somarDias(hoje, -10),
    status: 'pending',
    created_by: gestor,
  });
  await inserir(pool, 'doc_indicator_actions', {
    indicator_id: c,
    title: ACOES_SEMEADAS.andamento,
    action_type: 'preventive',
    responsible: 'CCIH (fictício)',
    due_date: somarDias(hoje, 20),
    status: 'in_progress',
    created_by: gestor,
  });
}

/** O id de um indicador (não removido) pelo nome. */
export async function idDoIndicador(pool: Pool, nome: string): Promise<number> {
  const [linhas] = (await pool.query(
    'SELECT id FROM doc_indicators WHERE name = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
    [nome],
  )) as unknown as [{ id: number }[]];
  const id = linhas[0]?.id;
  if (!id) throw new Error(`indicador não achado: ${nome}`);
  return Number(id);
}
