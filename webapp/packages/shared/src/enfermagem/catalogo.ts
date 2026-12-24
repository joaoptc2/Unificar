/**
 * Catálogo da Busca Fonada da CCIH (docs/porte-enfermagem.md): os
 * vocabulários normativos (ANVISA), os rótulos e as cores dos selos, os
 * prazos, os limites de ano, os tamanhos das colunas, os tetos e os padrões a
 * confirmar pelo dono (§4 da especificação). Os textos são cópia exata de
 * modules/enfermagem/lib.php e das páginas; o arquivo e a linha estão nos
 * requisitos EF da especificação.
 */

// ── Resultados de contato (EF7, lib.php:27-46) ──────────────────────────────

export const CHAVES_RESULTADO = [
  'atendeu',
  'whatsapp',
  'nao_atendeu',
  'caixa',
  'incorreto',
  'desligou',
  'recusou',
  'duplicado',
  'faleceu',
] as const;
export type ChaveResultado = (typeof CHAVES_RESULTADO)[number];

/** Rótulo e se o resultado conta como "falou com o paciente". */
export const RESULTADOS_CONTATO: Readonly<Record<ChaveResultado, { rotulo: string; sucesso: boolean }>> = {
  atendeu: { rotulo: 'ATENDEU', sucesso: true },
  whatsapp: { rotulo: 'RESPONDEU POR WHATSAPP/E-MAIL', sucesso: true },
  nao_atendeu: { rotulo: 'NÃO ATENDEU', sucesso: false },
  caixa: { rotulo: 'CAIXA POSTAL', sucesso: false },
  incorreto: { rotulo: 'NÚMERO INCORRETO', sucesso: false },
  desligou: { rotulo: 'PACIENTE DESLIGOU', sucesso: false },
  recusou: { rotulo: 'PACIENTE RECUSOU', sucesso: false },
  duplicado: { rotulo: 'PACIENTE DUPLICADO', sucesso: false },
  faleceu: { rotulo: 'PACIENTE FALECEU', sucesso: false },
};

/** Os dois jeitos de "falar" que o questionário aceita (paciente.php:112). */
export const RESULTADOS_DO_QUESTIONARIO = ['atendeu', 'whatsapp'] as const;

/** Nomes dos resultados na linha "Encerrado (...)" do relatório (lib.php:90-94). */
export const NOMES_NO_ROTULO_ENCERRADO: Readonly<Partial<Record<ChaveResultado, string>>> = {
  faleceu: 'faleceu',
  recusou: 'recusou',
  duplicado: 'duplicado',
  nao_atendeu: 'não atendeu',
  caixa: 'caixa postal',
  incorreto: 'número incorreto',
  desligou: 'desligou',
};

// ── Configuração em settings (EF8, EF9) ─────────────────────────────────────

export const CONFIGURACOES_ENFERMAGEM = {
  /** Lista separada por vírgula; ausente ou NULL → o padrão; vazia → nenhum encerra (lib.php:61-75). */
  resultadosEncerram: { chave: 'enf.resultados_encerram', padrao: 'faleceu,recusou,duplicado' },
  /** '0', 'nao', 'não', 'false', 'off' (sem caixa, aparado) desligam; qualquer outro liga (lib.php:108-112). */
  questionarioExigeTodas: {
    chave: 'enf.questionario_exige_todas',
    padrao: '1',
    desligam: ['0', 'nao', 'não', 'false', 'off'],
  },
} as const;

// ── Opções dos formulários (EF10) ───────────────────────────────────────────

export const OPCOES_SECRECAO = [
  ['nao', 'NÃO'],
  ['clara', 'SIM — CLARA/AMARELADA'],
  ['pus', 'SIM — COM PUS (grossa, esverdeada, cheiro ruim)'],
] as const;

export const OPCOES_RETORNO_MEDICO = [
  ['nao', 'NÃO'],
  ['rotina', 'SIM — CONSULTA DE ROTINA'],
  ['extra', 'SIM — CONSULTA EXTRA POR QUEIXA'],
  ['reinternacao', 'SIM — REINTERNAÇÃO'],
  ['reoperacao', 'SIM — REOPERAÇÃO'],
] as const;

export const OPCOES_CLASSIFICACAO = [
  ['sem_infeccao', 'SEM INFECÇÃO'],
  ['em_investigacao', 'EM INVESTIGAÇÃO'],
  ['isc_superficial', 'ISC INCISIONAL SUPERFICIAL'],
  ['isc_profunda', 'ISC INCISIONAL PROFUNDA'],
  ['isc_orgao', 'ISC ÓRGÃO/CAVIDADE'],
  ['outra', 'OUTRA COMPLICAÇÃO (NÃO INFECCIOSA)'],
] as const;

/** Classificações que contam como ISC confirmada (lib.php:147-150). */
export const CLASSIFICACOES_ISC = ['isc_superficial', 'isc_profunda', 'isc_orgao'] as const;

export const OPCOES_NOTIFICADO = [
  ['sim', 'SIM'],
  ['nao', 'NÃO'],
  ['na', 'NÃO SE APLICA'],
] as const;

/** "Como falou" no questionário (paciente.php:393-394). */
export const OPCOES_COMO_FALOU = [
  ['atendeu', 'Atendeu (telefone)'],
  ['whatsapp', 'WhatsApp / e-mail'],
] as const;

/** As sete perguntas do questionário, na ordem da ficha (paciente.php:399-436). */
export const PERGUNTAS_QUESTIONARIO = [
  ['febre', '1. Febre ≥ 37,8 °C'],
  ['vermelhidao', '2. Vermelhidão/calor/inchaço'],
  ['dor', '3. Dor piorando'],
  ['secrecao', '4. Secreção (líquido)'],
  ['feridaAbriu', '5. Ferida abriu'],
  ['antibiotico', '6. Usou antibiótico'],
  ['retornoMedico', '7. Voltou ao médico'],
] as const;

// ── Selos (EF10) ────────────────────────────────────────────────────────────

export const CHAVES_STATUS = [
  'aguardando',
  'ligar',
  'em_andamento',
  'realizado',
  'nao_localizado',
  'encerrado',
] as const;
export type ChaveStatus = (typeof CHAVES_STATUS)[number];

/** Rótulo e classe do selo (Bootstrap 5.3), como enf_status_meta (lib.php:158-168). */
export const SELOS_STATUS: Readonly<Record<ChaveStatus, { rotulo: string; classe: string }>> = {
  aguardando: { rotulo: 'Aguardando 30 dias', classe: 'text-bg-primary' },
  ligar: { rotulo: 'Ligar', classe: 'text-bg-warning' },
  em_andamento: { rotulo: 'Em andamento', classe: 'text-bg-info' },
  realizado: { rotulo: 'Contato realizado', classe: 'text-bg-success' },
  nao_localizado: { rotulo: 'Não localizado', classe: 'text-bg-secondary' },
  encerrado: { rotulo: 'Encerrado', classe: 'text-bg-dark' },
};

export const CHAVES_ALERTA = ['vermelho', 'amarelo', 'verde', ''] as const;
export type ChaveAlerta = (typeof CHAVES_ALERTA)[number];

/** enf_alerta_meta (lib.php:171-179); '' = questionário ainda não preenchido. */
export const SELOS_ALERTA: Readonly<Record<ChaveAlerta, { rotulo: string; classe: string }>> = {
  vermelho: { rotulo: 'AVISAR CCIH', classe: 'text-bg-danger' },
  amarelo: { rotulo: 'Observar', classe: 'text-bg-warning' },
  verde: { rotulo: 'Sem queixas', classe: 'text-bg-success' },
  '': { rotulo: '—', classe: 'text-bg-light border' },
};

export const CHAVES_ESTADO_RETORNO = ['realizado', 'vencido', 'encerrado', 'aguardando', 'na'] as const;
export type ChaveEstadoRetorno = (typeof CHAVES_ESTADO_RETORNO)[number];

/** Selo do cartão do retorno na ficha (paciente.php:459-466); 'na' não aparece (sem prótese, sem cartão). */
export const SELOS_RETORNO: Readonly<Record<ChaveEstadoRetorno, { rotulo: string; classe: string }>> = {
  realizado: { rotulo: 'Realizado', classe: 'text-bg-success' },
  vencido: { rotulo: 'Vencido — ligar', classe: 'text-bg-warning' },
  encerrado: { rotulo: 'Encerrado', classe: 'text-bg-dark' },
  aguardando: { rotulo: 'Aguardando', classe: 'text-bg-light border' },
  na: { rotulo: 'Aguardando', classe: 'text-bg-light border' },
};

/** Meses em minúsculas (lib.php:661-665); as telas mostram com a primeira letra maiúscula. */
export const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

// ── Prazos e datas (EF11, EF13, EF16) ───────────────────────────────────────

export const PRAZO_SEM_PROTESE = 30;
export const PRAZO_COM_PROTESE = 90;
/** "Ligar a partir de" = data + 30 (a cirurgia é o dia 0; C14 em aberto, PE9). */
export const MARCO_CONTATO_DIAS = 30;
export const MARCOS_RETORNO_DIAS = [60, 90] as const;

/** Menor ano aceito nas datas digitadas (enf_ano_minimo, lib.php:205-208). */
export const ANO_MINIMO = 2000;

/** Maior ano aceito: o ano que vem (enf_ano_maximo, lib.php:211-214), a partir do "hoje" de São Paulo. */
export function anoMaximo(hoje: string): number {
  return Number(hoje.slice(0, 4)) + 1;
}

// ── Tamanhos das colunas: o servidor corta como o PHP (mb_substr) ───────────

export const TAMANHOS = {
  paciente: 200,
  medico: 160,
  celular: 20,
  email: 190,
  procedimento: 200,
  observacaoTentativa: 500,
  observacoesQuestionario: 5000,
  responsavelCcih: 160,
  nomeProcedimento: 200,
  nomeMedico: 160,
} as const;

/** Barreira de abuso dos contratos para textos curtos (bem acima das colunas; quem corta é o servidor). */
export const TEXTO_CURTO_MAX_CONTRATO = 10_000;
/** Barreira de abuso para as observações do questionário (TEXT). */
export const TEXTO_LONGO_MAX_CONTRATO = 100_000;

// ── Telas (EF28-EF33) ───────────────────────────────────────────────────────

/** Itens por página da lista (pacientes.php:21). */
export const POR_PAGINA = 25;
/** Itens da fila "Ligações do dia" no painel (painel.php:81). */
export const ITENS_FILA_PAINEL = 30;
/** Itens das listas "Avisar CCIH" e "Retornos vencidos" no painel (painel.php:110, 129). */
export const ITENS_ALERTAS_PAINEL = 10;

// ── Padrões a confirmar pelo dono (§4 da especificação) ─────────────────────

/** PE1: janela de vigilância do painel e da lista padrão (data da cirurgia ≥ hoje − N dias). */
export const JANELA_VIGILANCIA_DIAS = 180;
/** PE2: abrir a ficha não audita (como o PHP). */
export const AUDITAR_LEITURA_DA_FICHA = false;
/** PE3: texto que a pessoa digita para confirmar a exclusão. */
export const CONFIRMACAO_EXCLUSAO = 'EXCLUIR';
/** PE5: título da aba da ficha (sem o nome do paciente). */
export const TITULO_FICHA = 'Ficha da cirurgia';
/** PE6: linhas de dados por importação (acima: recusa antes de gravar). */
export const TETO_LINHAS_IMPORTACAO = 10_000;
/** PE7: cirurgias derivadas por consulta da lista com filtro de status, alerta ou retorno. */
export const TETO_CIRURGIAS_POR_CONSULTA = 20_000;
/**
 * XE20: cálculos da vigilância (painel, lista com filtro calculado,
 * relatório) ao mesmo tempo num processo do Node. Cada um carrega milhares de
 * cirurgias e tentativas na memória; sem teto, 10 painéis e 10 relatórios
 * juntos passaram dos 512 MB de heap do processo (docs/porte-enfermagem.md,
 * §15.6). Os outros esperam na fila, até
 * CALCULOS_NA_FILA pedidos e CALCULOS_ESPERA_MS cada; além disso, 503.
 */
export const CALCULOS_SIMULTANEOS = 2;
export const CALCULOS_NA_FILA = 30;
export const CALCULOS_ESPERA_MS = 30_000;
/**
 * XE20 (revisão, rodada 1, carga1-03): cada pessoa tem um cálculo por vez e
 * até N esperando a vez dela, antes da fila do processo — uma sessão só não
 * ocupa as vagas e a fila de todos.
 */
export const CALCULOS_POR_PESSOA_NA_FILA = 2;
/**
 * carga1-02: a ficha mostra as N ligações mais recentes e o total; status e
 * alerta continuam calculados com todas (agrupadas no banco). O PHP mostrava
 * todas e, com centenas de milhares, o pedido estourava o memory_limit.
 */
export const TENTATIVAS_NA_FICHA = 200;
/**
 * seg2-01 (revisão, rodada 2): nomes por resposta nas opções dos filtros e
 * do cadastro (/opcoes) e itens de cada lista nas Listas (/listas). A
 * importação aceita médico novo a cada linha (EF22): 100 000 nomes longos
 * faziam cada abertura do cadastro ler, ordenar e mandar todos (dezenas de
 * MB por pedido; 32 abertos juntos derrubavam o processo). Acima do teto, a
 * resposta diz que cortou e a tela avisa; o filtro de médico vira campo de
 * texto com sugestões (docs/porte-enfermagem.md, XE23).
 */
export const TETO_NOMES_POR_RESPOSTA = 2_000;

// ── Importação (EF64-EF73) ──────────────────────────────────────────────────

/** 5 MB do PHP (filesize > 5 * 1024 * 1024, importar.php:60). */
export const TETO_BYTES_IMPORTACAO = 5 * 1024 * 1024;
/** Nome da parte do arquivo no multipart (o name="arquivo" do PHP). */
export const CAMPO_ARQUIVO_IMPORTACAO = 'arquivo';
/** Mensagens de linha pulada mostradas (importar.php:115, 123). */
export const MAX_MENSAGENS_IMPORTACAO = 15;

/**
 * Cabeçalhos aceitos, já normalizados (minúsculas, sem acento, só letras).
 * `colocouprotesesimounao` é o apelido que o PHP quis aceitar e nunca casou
 * (PDE2, XE9).
 */
export const APELIDOS_COLUNAS_IMPORTACAO = {
  data: ['datadacirurgia', 'datacirurgia', 'data'],
  paciente: ['paciente', 'nome'],
  medico: ['medico'],
  procedimento: ['procedimento'],
  celular: ['celular', 'telefone'],
  email: ['email'],
  protese: ['colocouprotese', 'protese', 'colocouprotesesimounao'],
} as const;

/** Valores da coluna de prótese que valem "sim" (sem caixa; importar.php:111). */
export const VALORES_PROTESE_SIM = ['sim', 's', '1', 'true', 'x'] as const;

/**
 * Modelo CSV (importar.php:14-25): BOM, vírgula, as mesmas linhas. O e-mail
 * de exemplo usa o domínio reservado example.com (XE15).
 */
export const MODELO_CSV = {
  nomeArquivo: 'modelo_busca_fonada.csv',
  linhas: [
    ['DATA DA CIRURGIA', 'MEDICO', 'PACIENTE', 'CELULAR', 'E-MAIL', 'PROCEDIMENTO', 'COLOCOU PROTESE'],
    [
      '18/12/2025',
      'DR. FULANO',
      'MARIA DA SILVA',
      '31999990000',
      'maria@example.com',
      'MAMOPLASTIA DE AUMENTO (PRÓTESE)',
      'SIM',
    ],
    ['11/12/2025', 'DRA. BELTRANA', 'JOANA SOUZA', '31988887777', '', 'ABDOMINOPLASTIA', 'NAO'],
  ],
} as const;

// ── Relatório (EF76, relatorio.php:22-77) ───────────────────────────────────

/** Chaves numéricas da contagem (enf_contar, lib.php:531-549), na ordem do PHP. */
export const CHAVES_CONTAGEM = [
  'cirurgias',
  'com_protese',
  'sem_protese',
  'sem_info_protese',
  'realizado',
  'em_andamento',
  'ligar',
  'aguardando',
  'nao_localizado',
  'encerrado',
  'tent_total',
  'febre',
  'vermelhidao',
  'dor',
  'sec_pus',
  'sec_clara',
  'ferida',
  'antibiotico',
  'extra',
  'reinternacao',
  'reoperacao',
  'a_vermelho',
  'a_amarelo',
  'a_verde',
  'c60_ok',
  'c60_venc',
  'c60_sinais',
  'c90_ok',
  'c90_venc',
  'c90_sinais',
  'cl_sem',
  'cl_inv',
  'cl_sup',
  'cl_prof',
  'cl_orgao',
  'cl_outra',
  'isc_total',
  'isc_protese',
  'notificados',
  'isc_nao_notif',
] as const;
export type ChaveContagem = (typeof CHAVES_CONTAGEM)[number];
export const CHAVES_PERCENTUAL = ['pct_vigilancia', 'taxa_isc', 'taxa_isc_protese'] as const;
export type ChavePercentual = (typeof CHAVES_PERCENTUAL)[number];

export type LinhaRelatorio =
  | { secao: string }
  | {
      /** null = o rótulo de enf_rotulo_encerrado(), calculado da configuração (EF8). */
      rotulo: string | null;
      chave: ChaveContagem | ChavePercentual;
      destaque?: true;
    };

export const LINHAS_RELATORIO: readonly LinhaRelatorio[] = [
  { secao: '1. CIRURGIAS' },
  { rotulo: 'Cirurgias cadastradas', chave: 'cirurgias' },
  { rotulo: 'Com prótese / implante', chave: 'com_protese' },
  { rotulo: 'Sem prótese', chave: 'sem_protese' },
  { secao: '2. CONTATO DE 30 DIAS' },
  { rotulo: 'Contato realizado (falou com o paciente)', chave: 'realizado' },
  { rotulo: 'Em andamento (tentando)', chave: 'em_andamento' },
  { rotulo: 'Pendente — já pode ligar', chave: 'ligar' },
  { rotulo: 'Aguardando os 30 dias', chave: 'aguardando' },
  { rotulo: 'Não localizado após 3 tentativas', chave: 'nao_localizado' },
  { rotulo: null, chave: 'encerrado' },
  { rotulo: '% de vigilância pós-alta realizada (indicador ANVISA)', chave: 'pct_vigilancia' },
  { secao: '3. TENTATIVAS DE LIGAÇÃO' },
  { rotulo: 'Total de ligações feitas', chave: 'tent_total' },
  { secao: '4. RELATOS DOS PACIENTES (sobre questionários respondidos)' },
  { rotulo: 'Febre', chave: 'febre' },
  { rotulo: 'Vermelhidão / calor / inchaço', chave: 'vermelhidao' },
  { rotulo: 'Dor piorando', chave: 'dor' },
  { rotulo: 'Secreção COM PUS', chave: 'sec_pus' },
  { rotulo: 'Secreção clara/amarelada', chave: 'sec_clara' },
  { rotulo: 'Ferida abriu', chave: 'ferida' },
  { rotulo: 'Usou antibiótico após a alta', chave: 'antibiotico' },
  { rotulo: 'Consulta extra por queixa', chave: 'extra' },
  { rotulo: 'Reinternação', chave: 'reinternacao' },
  { rotulo: 'Reoperação', chave: 'reoperacao' },
  { secao: '5. ALERTAS' },
  { rotulo: 'Avisar CCIH (suspeita de infecção)', chave: 'a_vermelho' },
  { rotulo: 'Observar', chave: 'a_amarelo' },
  { rotulo: 'Sem queixas', chave: 'a_verde' },
  { secao: '6. RETORNOS 60 / 90 DIAS (só prótese)' },
  { rotulo: '60 dias — contato realizado', chave: 'c60_ok' },
  { rotulo: '60 dias — vencido e sem contato', chave: 'c60_venc' },
  { rotulo: '60 dias — sinais de infecção relatados', chave: 'c60_sinais' },
  { rotulo: '90 dias — contato realizado', chave: 'c90_ok' },
  { rotulo: '90 dias — vencido e sem contato', chave: 'c90_venc' },
  { rotulo: '90 dias — sinais de infecção relatados', chave: 'c90_sinais' },
  { secao: '7. CLASSIFICAÇÃO FINAL DA CCIH (ANVISA)' },
  { rotulo: 'Sem infecção', chave: 'cl_sem' },
  { rotulo: 'Em investigação', chave: 'cl_inv' },
  { rotulo: 'ISC incisional superficial', chave: 'cl_sup' },
  { rotulo: 'ISC incisional profunda', chave: 'cl_prof' },
  { rotulo: 'ISC órgão/cavidade', chave: 'cl_orgao' },
  { rotulo: 'Outra complicação (não infecciosa)', chave: 'cl_outra' },
  { rotulo: 'TOTAL DE ISC CONFIRMADAS', chave: 'isc_total', destaque: true },
  { rotulo: 'Taxa de ISC (%) = ISC ÷ cirurgias', chave: 'taxa_isc' },
  { rotulo: 'Taxa de ISC em cirurgias com prótese (%)', chave: 'taxa_isc_protese' },
  { rotulo: 'Casos notificados', chave: 'notificados' },
  { rotulo: 'ISC confirmadas ainda NÃO notificadas', chave: 'isc_nao_notif', destaque: true },
];

// ── Roteiro da ligação (EF78, roteiro.php:10-25) ────────────────────────────

/** As oito perguntas do roteiro (título, texto). O resto do roteiro é texto fixo da tela. */
export const PERGUNTAS_ROTEIRO = [
  [
    '1. Febre',
    '"Depois que saiu do hospital, teve febre? Mediu? Deu mais de 37,8?" → SIM se febre medida ≥ 37,8 °C ou relato de calafrios/febre sem medir.',
  ],
  [
    '2. Vermelhidão / calor / inchaço',
    '"A pele em volta da cicatriz está vermelha, quente ou inchada — mais do que nos primeiros dias?" → SIM se está piorando ou apareceu depois.',
  ],
  [
    '3. Dor',
    '"A dor no local está melhorando a cada dia, ou piorando?" → SIM se está piorando ou voltou a doer depois de melhorar.',
  ],
  [
    '4. Secreção (líquido)',
    '"Saiu algum líquido pela cicatriz ou pelo dreno? Qual a cor? Era grosso? Cheiro ruim?" → NÃO / CLARA-AMARELADA (fino, claro) / COM PUS (grosso, escuro/esverdeado, cheiro ruim).',
  ],
  ['5. Ferida abriu', '"Algum ponto abriu ou a cicatriz se abriu em algum lugar?" → SIM / NÃO.'],
  [
    '6. Antibiótico',
    '"Algum médico passou antibiótico depois da alta? Qual o nome?" → SIM / NÃO. Anote o remédio nas observações.',
  ],
  [
    '7. Voltou ao médico',
    '"Precisou voltar ao médico, a um pronto-socorro, ou ficou internado por causa da cirurgia?" → rotina / extra por queixa / reinternação / reoperação.',
  ],
  ['8. Aberta', '"Tem mais alguma coisa que notou e quer contar?" → anote nas observações.'],
] as const;

/** O que fazer depois da ligação (cor do selo, título, texto). */
export const AVISOS_ROTEIRO = [
  [
    'danger',
    'AVISAR CCIH (vermelho)',
    'Comunique a enfermeira da CCIH NO MESMO DIA (WhatsApp institucional / ramal). Não oriente tratamento nem diga que é infecção: quem avalia é a CCIH e o cirurgião.',
  ],
  [
    'warning',
    'OBSERVAR (amarelo)',
    'Informe a CCIH na rotina (fim do dia). Geralmente é secreção clara ou consulta extra sem outros sinais.',
  ],
  [
    'success',
    'SEM QUEIXAS (verde)',
    'Nada a fazer. Se for paciente com prótese, o sistema já marca as próximas ligações (60 e 90 dias).',
  ],
] as const;
