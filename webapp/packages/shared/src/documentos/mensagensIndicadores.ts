/**
 * Textos exatos e limites da parte 2 do módulo Documentos (indicadores,
 * lançamentos, importação, modelos, planos de ação, Dashboard e rotina de
 * vencimento) — docs/porte-documentos-parte2.md, §2. Os textos são os do PHP
 * (M/controllers/indicators.php, M/views/indicators/*, M/cron/check_expiring.php);
 * os marcados "app" são das divergências da §4.
 */

/** Dica do ponto de milhar (F7, M/controllers/indicators.php:752-754). */
export const DICA_MILHAR =
  'Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale.';

export const MENSAGENS_INDICADORES = {
  indicadorNaoEncontrado: 'Indicador não encontrado.',
  /** app (XI1). */
  lancamentoNaoEncontrado: 'Lançamento não encontrado.',
  acaoNaoEncontrada: 'Ação não encontrada.',
  nomeObrigatorio: 'Nome do indicador é obrigatório.',
  periodicidadeInvalida: 'Periodicidade inválida.',
  direcaoInvalida: 'Direção da meta inválida.',
  tipoGraficoInvalido: 'Tipo de gráfico inválido.',
  formulaSemVariaveis: 'Defina ao menos uma variável para usar a fórmula.',
  criado: 'Indicador criado com sucesso!',
  atualizado: 'Indicador atualizado com sucesso!',
  removido: 'Indicador removido.',
  /** O PHP acrescenta ". Verifique os logs..." ou o texto do banco; o app, só o ponto (XI15). */
  erroCriar: 'Erro ao criar indicador.',
  erroAtualizar: 'Erro ao atualizar indicador.',
  erroRemover: 'Erro ao remover indicador.',
  dataInvalida: 'Data de referência inválida.',
  valorObrigatorio: 'Valor numérico é obrigatório.',
  lancado: 'Dados lançados com sucesso!',
  erroLancar: 'Erro ao salvar dados.',
  lancamentoRemovido: 'Lançamento removido.',
  erroRemoverLancamento: 'Erro ao remover lançamento.',
  selecioneCsv: 'Selecione um arquivo CSV.',
  erroAbrirCsv: 'Erro ao abrir arquivo.',
  csvVazio: 'Arquivo vazio ou formato inválido.',
  csvSemData: 'Coluna "data" não encontrada no cabeçalho.',
  /** app (XI13). */
  csvGrande: 'O arquivo passa do limite de 2 MB.',
  /** app (XI13). */
  csvLinhasDemais: 'O arquivo passa de 5000 linhas; divida em partes.',
  /** app (XI13). */
  importacoesDemais: 'Há uma importação sua em andamento. Espere terminar.',
  /** carga2-05: lista ou série de indicadores em andamento demais para a mesma pessoa. */
  consultasDemais: 'Há consultas de indicadores suas em andamento. Tente de novo em instantes.',
  tituloAcaoObrigatorio: 'Título da ação é obrigatório.',
  selecioneIndicador: 'Selecione o indicador ao qual o plano de ação pertence.',
  indicadorForaDosSetores: 'Indicador não encontrado nos seus setores.',
  acaoRegistrada: 'Ação registrada com sucesso.',
  erroRegistrarAcao: 'Erro ao registrar ação.',
  situacaoInvalida: 'Status inválido.',
  situacaoAtualizada: 'Status atualizado.',
  erroSituacao: 'Erro ao atualizar status.',
  destinoInvalido: 'Selecione um indicador válido dos seus setores.',
  erroVinculo: 'Erro ao vincular o indicador.',
  modeloCarregado: (nome: string) => `Template carregado: ${nome}. Revise os campos e salve.`,
  variavelIncompleta: (n: number) => `Variável #${n}: código e rótulo são obrigatórios.`,
  codigoInvalido: (codigo: string) => `Código '${codigo}' inválido (use letras, começando com letra).`,
  codigoDuplicado: (codigo: string) => `Código de variável duplicado: '${codigo}'.`,
  formulaInvalida: (mensagem: string) => `Fórmula inválida: ${mensagem}`,
  erroNaFormula: (mensagem: string) => `Erro na fórmula: ${mensagem}`,
  variavelComMilhar: (rotulo: string, texto: string) =>
    `Valor com ponto de milhar para: ${rotulo} (${texto}). ${DICA_MILHAR}`,
  variavelObrigatoria: (rotulo: string) => `Valor numérico obrigatório para: ${rotulo}.`,
  valorComMilhar: (texto: string) => `Valor com ponto de milhar (${texto}). ${DICA_MILHAR}`,
  /** app (XI23, padrão a confirmar): meta, tolerância e referência com a leitura F7. */
  campoNumericoComMilhar: (campo: 'Meta' | 'Tolerância' | 'Referência', texto: string) =>
    `${campo} com ponto de milhar (${texto}). ${DICA_MILHAR}`,
  /** app (XI19). */
  campoLongo: (campo: string, maximo: number) => `${campo}: no máximo ${maximo} caracteres.`,
  /** app (XI6). */
  variavelComValores: (codigo: string, lancamentos: number) =>
    `Remover a variável ${codigo} apaga os valores dela em ${lancamentos} lançamentos.`,
  vinculado: (nome: string) => `Plano de ação vinculado a "${nome}".`,
  linhaDataInvalida: (linha: number) => `Linha ${linha}: data inválida.`,
  linhaVariavelInvalida: (linha: number, codigo: string) =>
    `Linha ${linha}: valor inválido para '${codigo}'.`,
  linhaVariavelComMilhar: (linha: number, codigo: string, texto: string) =>
    `Linha ${linha}: valor com ponto de milhar para '${codigo}' (${texto}). ${DICA_MILHAR}`,
  linhaValorComMilhar: (linha: number, texto: string) =>
    `Linha ${linha}: valor com ponto de milhar (${texto}). ${DICA_MILHAR}`,
  linhaErroFormula: (linha: number, mensagem: string) => `Linha ${linha}: erro na fórmula (${mensagem})`,
  linhaSemValor: (linha: number) => `Linha ${linha}: valor não calculado.`,
  /** app (XI15): o PHP mostra os 100 primeiros caracteres da mensagem do banco. */
  linhaErroGravar: (linha: number) => `Linha ${linha}: erro ao gravar.`,
  /** app (XI2). */
  listaLimitada: (mostrados: number, total: number) =>
    `Mostrando os ${mostrados} primeiros de ${total} indicadores (ordem pelo nome).`,
  /** app (seg1-01): o cabeçalho ou uma linha do CSV com colunas demais (recusado antes de gravar). */
  csvColunasDemais: (linha: number, maximo: number) =>
    `Linha ${linha}: mais de ${maximo} colunas. Confira o separador (;) do arquivo.`,
  /** app (seg1-02, seg1-03): texto acima da coluna TEXT (65 535 bytes), nada gravado. */
  campoLongoBytes: (campo: string, maximo: number) =>
    `${campo}: texto longo demais (no máximo ${maximo} bytes; letras acentuadas contam como 2).`,
  /** app (seg1-02): observações da linha do CSV acima da coluna. */
  linhaObservacaoLonga: (linha: number, maximo: number) =>
    `Linha ${linha}: observações longas demais (no máximo ${maximo} bytes).`,
  /** app (carga1-01): a exportação passaria do teto de bytes (DOCUMENTOS_EXPORTACAO_MAX_BYTES). */
  exportacaoGrande:
    'A exportação deste indicador passa do limite de tamanho (observações longas ou variáveis demais).',
  /** app (carga1-03): a lista cortou as séries mais longas para caber no teto do pedido. */
  seriesLimitadas: (pontos: number) =>
    `Indicadores com muitos lançamentos (marcados com *): a tendência de cada um usa os ${pontos} lançamentos mais recentes.`,
  /** app (carga1-03): o texto para leitor de tela da tendência calculada sobre a série cortada. */
  tendenciaRecortada: (pontos: number) => `dos ${pontos} lançamentos mais recentes`,
} as const;

/** Tamanho das colunas (sql/modules/documentos.sql), conferido antes de gravar (XI19). */
export const LIMITES_INDICADOR = {
  nome: 200,
  unidade: 50,
  meta: 50,
  variaveisLegado: 500,
  formula: 500,
  fonteReferencia: 200,
  acreditacao: 200,
  modelo: 100,
  categoria: 100,
  codigoVariavel: 30,
  rotuloVariavel: 150,
  unidadeVariavel: 50,
  tituloAcao: 200,
  responsavelAcao: 150,
  casasMax: 6,
  /** Colunas TEXT (observações do lançamento, descrição, causa raiz e verificação da ação), em bytes UTF-8. */
  textoBytes: 65_535,
} as const;

/** Tetos e quantidades das telas (DI9, DI36, DI68, XI2). */
export const TETOS_INDICADORES = {
  /** A lista e a Conformidade param nos 500 primeiros pelo nome, como o PHP. */
  indicadoresNaLista: 500,
  /** Lançamentos na visualização e no gráfico. */
  lancamentosNaTela: 200,
  /** Lançamentos na exportação CSV e JSON. */
  lancamentosNaExportacao: 10_000,
  /** Valores da sparkline. */
  sparkline: 12,
  /** app (XI2). */
  planosNaLista: 1_000,
  /** Erros mostrados depois da importação (os demais viram "... e mais N erros"). */
  errosNaTelaDaImportacao: 10,
  /** app (seg1-01): colunas de uma linha do CSV (cabeçalho ou dados); acima, o arquivo é recusado. */
  colunasNaImportacao: 1_000,
} as const;

/** Tamanho em bytes UTF-8 de um texto (o limite das colunas TEXT do MariaDB). */
export function bytesUtf8(texto: string): number {
  let n = 0;
  for (let k = 0; k < texto.length; k++) {
    const c = texto.charCodeAt(k);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && k + 1 < texto.length) {
      const d = texto.charCodeAt(k + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        k++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/** Rótulos das telas do PHP. */
export const ROTULOS_PERIODICIDADE: Record<string, string> = {
  daily: 'Diário',
  weekly: 'Semanal',
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  semester: 'Semestral',
  yearly: 'Anual',
};
export const ROTULOS_DIRECAO: Record<string, string> = {
  higher_better: 'Quanto maior, melhor',
  lower_better: 'Quanto menor, melhor',
  target: 'Alvo exato',
};
export const ROTULOS_SITUACAO_META: Record<string, string> = {
  met: 'Na meta',
  tolerance: 'Dentro da tolerância',
  missed: 'Fora da meta',
};
export const ROTULOS_TIPO_ACAO: Record<string, string> = {
  corrective: 'Corretiva',
  preventive: 'Preventiva',
  improvement: 'Melhoria',
};
export const ROTULOS_SITUACAO_ACAO: Record<string, string> = {
  pending: 'Pendente',
  in_progress: 'Em andamento',
  done: 'Concluída',
  cancelled: 'Cancelada',
};
