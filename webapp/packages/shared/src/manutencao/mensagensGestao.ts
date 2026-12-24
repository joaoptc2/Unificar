/**
 * Mensagens da parte (b) da Manutenção (docs/porte-manutencao.md §18.2): os
 * textos do PHP (flash) na ordem em que o PHP confere, e os do app para o
 * que o PHP não dizia (404/409 de XM103/XM106, avisos de XM119, DM108,
 * DM110). Exatas: os diferenciais comparam com o flash do PHP.
 */
export const MENSAGENS_GESTAO_MANUTENCAO = {
  // ------------------------------------------------ preventivas (MA210-MA216)
  planoObrigatorios: 'Título, equipamento e próxima data são obrigatórios.',
  planoEdicaoObrigatorios: 'Título e próxima data são obrigatórios.',
  proximaDataInvalida: 'Próxima data inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  planoCriado: 'Plano de manutenção criado!',
  planoAtualizado: 'Plano atualizado!',
  planoRemovido: 'Plano removido.',
  planoNaoEncontrado: 'Plano não encontrado.',
  planoSemData:
    'Este plano está sem uma próxima data válida. Edite o plano, informe a data e execute de novo.',
  planoAlemDoLimite: (data: string) =>
    `A próxima manutenção cairia em ${data}, depois de 31/12/2100, o limite das datas do sistema. Edite o plano antes de executar.`,
  planoCorrida:
    'Este plano acabou de ser executado ou alterado por outra pessoa. Confira as OS e a próxima data antes de executar de novo.',
  osDoPlano: (numero: string, proxima: string) => `OS ${numero} criada! Próxima manutenção: ${proxima}`,
  tituloPlanoLongo: 'O título pode ter no máximo 200 caracteres.',

  // ------------------------------------------------- calibração (MA226-MA234)
  calibracaoObrigatorios: 'Equipamento, data da calibração e próxima data são obrigatórios.',
  calibracaoDataInvalida:
    'Data da calibração ou próxima calibração inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  equipamentoInvalido: 'Equipamento inválido.',
  certificadoFalhou: 'Falha no upload do certificado (aceitos: PDF, JPG, PNG; máx 5MB).',
  calibracaoRegistrada: 'Calibração registrada!',
  calibracaoAtualizada: 'Calibração atualizada!',
  calibracaoRemovida: 'Registro de calibração removido.',
  calibracaoErro: 'Erro ao salvar calibração.',
  calibracaoNaoEncontrada: 'Calibração não encontrada.',
  textoCurtoLongo: (campo: string, max: number) => `${campo} pode ter no máximo ${max} caracteres.`,
  custoForaDaFaixa: 'O custo passou do valor máximo (9.999.999.999,99).',

  // ---------------------------------------------------- estoque (MA237-MA242)
  pecaNomeObrigatorio: 'Nome da peça é obrigatório.',
  nomeObrigatorio: 'Nome é obrigatório.',
  pecaAdicionada: 'Peça adicionada ao estoque!',
  pecaAtualizada: 'Peça atualizada!',
  pecaNaoEncontrada: 'Peça não encontrada.',
  movimentacaoInvalida: 'Tipo de movimentação inválido.',
  movimentacaoRegistrada: 'Movimentação registrada!',
  pecaUsadaEmOs:
    'Esta peça já foi usada em ordens de serviço e não pode ser excluída. Para tirá-la de uso, edite a peça e mude a situação para Inativo.',
  pecaRemovida: 'Peça removida do estoque.',
  quantidadeForaDaFaixa: 'A quantidade passou do valor máximo.',

  // ---------------------------------------------------- técnicos (MA243-MA245)
  tecnicoAdicionado: 'Técnico adicionado!',
  tecnicoAtualizado: 'Técnico atualizado!',
  tecnicoRemovido: 'Técnico removido.',
  tecnicoNaoEncontrado: 'Técnico não encontrado.',

  // ----------------------------------------------------- limpeza (MA246-MA252)
  checklistObrigatorios: 'Título e ao menos um item de checklist são obrigatórios.',
  checklistCriado: 'Checklist criado!',
  checklistAtualizado: 'Checklist atualizado.',
  checklistRemovido: 'Checklist removido.',
  checklistNaoEncontrado: 'Checklist não encontrado.',
  setorInvalido: 'Setor inválido.',
  responsavelObrigatorio: 'Informe o nome do responsável pela execução.',
  limpezaRegistrada: 'Execução de limpeza registrada.',
  execucaoNaoEncontrada: 'Execução não encontrada.',
  assinaturaNaoGravada: 'A assinatura não foi gravada (formato ou tamanho inválido).',
  fotoNaoGravada: 'A foto não foi gravada (aceitos: JPG, PNG, WEBP; máx 5MB).',
  listaCortada: 'Mostrando as 200 mais recentes; use os filtros para ver as outras.',
  /**
   * seg1-02 (DM114): a lista que o PHP mostrava inteira parou num teto de linhas
   * ou de tamanho; mostra as primeiras na ordem da tela.
   */
  listaInteiraCortada: (mostradas: number, total: number, coisas: string) =>
    `Mostrando ${mostradas.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} ${coisas} (o limite de tamanho da lista); use os filtros ou exclua os que não servem mais para ver os outros.`,
  /** seg1-02: as vagas das listas inteiras e a fila estão cheias (503). */
  listasLotadas: 'Muitas listas grandes sendo montadas agora. Tente de novo em instantes.',
  /** carga2-02/carga2-03: as vagas de leitura pesada (Indicadores, ANVISA) estão cheias (503). */
  leiturasLotadas: 'Muitos relatórios sendo calculados agora. Tente de novo em instantes.',
  /** seg2-03: a cópia dos itens que cada execução grava (DM107) não caberia no registro. */
  checklistGrandeDemais:
    'Os itens do checklist são longos demais: cada execução guarda uma cópia deles e ela não caberia no registro. Encurte os itens ou divida o checklist.',
  /** seg1-02: a exportação passaria do teto de bytes (LIMITES_GESTAO_MANUTENCAO.exportacaoBytes). */
  exportacaoGrandeDemais: (mb: number) =>
    `A exportação passaria de ${mb} MB de texto: o arquivo não foi gerado. Use o filtro para exportar em partes.`,

  // ---------------------------------------------------- inspeções (MA253-MA257)
  rotaObrigatorios: 'Título e ao menos um local são obrigatórios.',
  rotaCriada: 'Rota de inspeção criada!',
  rotaAtualizada: 'Rota atualizada.',
  rotaErro: 'Erro ao salvar rota. Verifique os dados e tente novamente.',
  rotaRemovida: 'Rota removida.',
  rotaNaoEncontrada: 'Rota não encontrada.',
  rotaExecucoesMudaram: (n: number) =>
    `A rota tem agora ${n} inspeção(ões) registrada(s). Confirme de novo para excluir a rota e as inspeções dela.`,
  inspecaoObrigatorios: 'Rota e nome do executor são obrigatórios.',
  inspecaoRegistrada: 'Inspeção registrada com sucesso!',
  inspecaoErro: 'Erro ao registrar inspeção. Verifique os dados e tente novamente.',
  inspecaoNaoEncontrada: 'Inspeção não encontrada.',
  /** web1-01: os locais vistos no formulário não são mais os da rota (409; o preenchimento fica na tela). */
  rotaMudou: 'A rota mudou enquanto você preenchia; confira os pontos.',

  // ------------------------------------------------------- arquivos (MA271)
  arquivoIndisponivel: 'Arquivo não disponível.',
} as const;
