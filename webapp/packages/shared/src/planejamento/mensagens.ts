/**
 * Textos que a API devolve e a tela mostra. Os que vêm do PHP são cópia
 * exata (o arquivo e a linha estão nos requisitos de
 * docs/porte-planejamento.md; o teste diferencial procura cada um,
 * literalmente, no PHP); os marcados "novo" existem só no app novo
 * (divergências XPL registradas lá).
 */
import { LIMITES_PLANEJAMENTO, ROTULOS_STATUS_PLANO, type StatusPlanoEditavel } from './comum';

export const MENSAGENS_PLANEJAMENTO = {
  // Roteamento e API (index.php, pages/api.php)
  paginaNaoEncontrada: 'Página não encontrada no módulo Planejamento.',
  acaoInvalida: 'Ação inválida.',
  metodoNaoPermitido: 'Método não permitido.',
  sessaoExpiradaApi: 'Sessão expirada ou token inválido. Recarregue a página.',
  sessaoExpiradaDiagrama: 'Sessão expirada. Recarregue a página e tente novamente.',
  semPermissaoApi: 'Você não tem permissão para esta ação.',

  // Planos (pages/plans.php)
  planoNaoEncontrado: 'Plano não encontrado.',
  planoArquivadoEditar: 'Plano arquivado: desarquive para editar.',
  informeTituloPlano: 'Informe o título do plano.',
  terminoAntesDoInicio: 'A data de término deve ser posterior ao início.',
  planoAtualizado: 'Plano atualizado.',
  planoCriadoDoModelo: (modelo: string) => `Plano criado a partir do modelo "${modelo}".`,
  planoCriado: 'Plano criado. Adicione os objetivos, metas e ações.',
  planoArquivado: 'Plano arquivado.',
  planoDesarquivado: 'Plano desarquivado (status: Ativo).',
  planoExcluido: 'Plano excluído.',
  statusAlterado: (status: StatusPlanoEditavel) => `Status alterado para "${ROTULOS_STATUS_PLANO[status]}".`,
  confirmarExcluirPlano: 'Excluir o plano e todos os seus itens?',
  semLayout: 'Nenhum layout de documento cadastrado — crie um em Administração > Layouts de documentos.',
  planoSomenteLeitura: 'Plano arquivado: somente leitura.',
  semDatasGantt: 'Informe datas de início/prazo nos itens (ou no plano) para montar o cronograma.',
  nenhumItem: 'Nenhum item cadastrado.',
  nenhumPlano: 'Nenhum plano encontrado.',

  // Itens (pages/api.php; assets/planejamento/plans.js)
  itemNaoEncontrado: 'Item não encontrado.',
  informeTituloItem: 'Informe o título do item.',
  itemPaiInvalido: 'Item pai inválido.',
  tarefaSemSubitens: 'Tarefas não podem ter subitens.',
  itemAdicionado: 'Item adicionado.',
  itemSalvo: 'Item salvo.',
  itemConcluido: 'Item concluído.',
  itemReaberto: 'Item reaberto.',
  itemExcluido: 'Item excluído.',
  confirmarExcluirItem: (titulo: string, subitens: number) =>
    `Excluir "${titulo}"${subitens ? ` e seus ${subitens} subitem(ns)` : ''}?`,

  // Painel (pages/dashboard.php)
  painelSemPendencias: 'Nenhuma ação de plano ou cartão atribuído a você está pendente.',
  painelSemVencimentos: 'Nenhuma ação ou cartão com prazo nos próximos 30 dias.',
  painelSemPlanos: 'Nenhum plano em aberto.',
  painelSemQuadros: 'Nenhum quadro.',

  // Quadros (pages/boards.php)
  quadroNaoEncontrado: 'Quadro não encontrado.',
  quadroNaoEncontradoOuSemAcesso: 'Quadro não encontrado ou sem acesso.',
  quadroArquivadoConfigurar: 'Quadro arquivado: desarquive para alterar as configurações.',
  quadroArquivadoAlterar: 'Quadro arquivado: desarquive para alterar.',
  informeNomeQuadro: 'Informe o nome do quadro.',
  quadroAtualizado: 'Quadro atualizado.',
  quadroCriadoDoModelo: (modelo: string) => `Quadro criado a partir do modelo "${modelo}".`,
  quadroCriado: 'Quadro criado.',
  quadroArquivado: 'Quadro arquivado.',
  quadroDesarquivado: 'Quadro desarquivado.',
  quadroExcluido: 'Quadro excluído.',
  confirmarExcluirQuadro: 'Excluir o quadro e todos os cartões?',
  /** A tela põe "início" e "duração da sprint" em negrito (boards.php:408). */
  semBurndown: 'Defina o início e a duração da sprint em Configurar para ver o burndown.',
  quadroSemColunasTela: 'Este quadro não tem colunas.',
  nenhumQuadro: (arquivados: boolean) => `Nenhum quadro${arquivados ? ' arquivado' : ''}.`,
  /** novo (XPL17): a exclusão física pede a confirmação no corpo. */
  confirmeExclusaoQuadro: 'Confirme a exclusão do quadro.',

  // Cartões, colunas e comentários (pages/api.php; assets/planejamento/boards.js)
  cartaoNaoEncontrado: 'Cartão não encontrado.',
  informeTituloCartao: 'Informe o título do cartão.',
  quadroSemColunas: 'O quadro não tem colunas. Configure o quadro primeiro.',
  colunaInvalida: 'Coluna inválida.',
  limiteWip: (coluna: string, total: number, limite: number) =>
    `Limite WIP da coluna "${coluna}" excedido (${total}/${limite}).`,
  escrevaComentario: 'Escreva o comentário.',
  colunaNaoEncontrada: 'Coluna não encontrada.',
  informeNomeColuna: 'Informe o nome da coluna.',
  colunaComCartoes: (n: number) =>
    `A coluna tem ${n} cartão(ões). Escolha a coluna de destino para movê-los.`,
  escolhaDestinoColuna: 'Escolha a coluna de destino para os cartões.',
  cartaoSalvo: 'Cartão salvo.',
  cartaoExcluido: 'Cartão excluído.',
  colunaSalva: 'Coluna salva.',
  colunaExcluida: 'Coluna excluída.',
  /** novo (web2-03): Propriedades com o desenho que não pôde ser salvo antes. */
  propriedadesDesenhoNaoSalvo:
    'O desenho não pôde ser salvo (outra pessoa pode ter salvado este diagrama), e as propriedades não foram gravadas. Feche esta janela e use a faixa acima do desenho: Sobrescrever, Salvar como novo diagrama ou Baixar meu desenho.',
  /** novo (seg2-01, XPL34): o texto das etiquetas digitadas passa do teto de entrada. */
  etiquetasEntradaGrandes: (max: number) =>
    `As etiquetas digitadas passam de ${max.toLocaleString('pt-BR')} caracteres. Use até 30 etiquetas de até 40 caracteres, separadas por vírgula.`,
  /** novo (XPL7): as etiquetas unidas não cabem na coluna. */
  etiquetasGrandes: (max: number) =>
    `As etiquetas não cabem no limite de ${max} caracteres (somadas, com as vírgulas).`,
  /** novo (XPL7): o custo não cabe no DECIMAL(12,2) da coluna. */
  custoGrande: 'O campo "Quanto custa (R$)" passa do valor máximo (9.999.999.999,99).',
  /** novo (XPL7): a ordem do modelo não cabe no INT da coluna. */
  ordemGrande: 'A ordem do modelo passa do valor máximo (2.147.483.647).',
  /** novo (XPL7): texto acima do tamanho de uma coluna TEXT. */
  textoGrande: (campo: string) => `O campo "${campo}" passa do tamanho máximo (64 KB).`,

  // Notificações (pages/api.php:218,379,444)
  notificacaoResponsavelItem: 'Você é responsável por um item do plano',
  notificacaoCartaoAtribuido: 'Cartão atribuído a você',
  notificacaoComentario: 'Novo comentário no cartão',

  // Diagramas (pages/diagrams.php)
  diagramaNaoEncontrado: 'Diagrama não encontrado.',
  diagramaPrivado: 'Este diagrama é privado.',
  semPermissaoEditarDiagrama: 'Sem permissão para editar diagramas.',
  diagramaGrande: 'Diagrama muito grande (limite de 2 MB).',
  jsonInvalido: 'JSON inválido.',
  /** novo (XPL4): o PHP devolvia 'Erro ao gravar: ' + a mensagem da exceção. */
  erroGravarDiagrama: 'Erro ao gravar o diagrama. Tente novamente.',
  /** novo (XPL31): a mesma pessoa com outro diagrama grande em processamento. */
  diagramaPesadoEmAndamento:
    'Outro diagrama grande seu ainda está sendo processado. Aguarde alguns segundos e tente de novo.',
  /**
   * novo (vc-carga-01, XPL36): outro salvamento da mesma pessoa (abaixo do limiar dos diagramas
   * grandes) ainda segura a vaga dela — o editor tenta de novo sozinho depois do Retry-After.
   */
  salvamentoEmAndamento:
    'Outro salvamento seu ainda está em andamento. Aguarde alguns segundos e tente de novo.',
  /** novo (vc-carga-01): o editor espera o Retry-After e tenta salvar de novo, uma vez. */
  salvarDeNovoEm: (segundos: number) =>
    `O servidor ainda está processando outro salvamento seu. O editor tenta de novo em ${segundos} s; o desenho continua aqui.`,
  /** novo (XPL31): o teto de diagramas grandes do processo. */
  diagramasPesadosOcupado:
    'O servidor está processando outros diagramas grandes agora. Tente de novo em alguns segundos.',
  /** novo (XPL5): outra tela salvou antes. */
  diagramaSalvoEmOutraTela: (versao: number) =>
    `O diagrama foi salvo em outra tela (versão ${versao}). O seu desenho não foi gravado.`,
  /** novo (XPL5, web1-05): a faixa do editor no conflito, com quem salvou e quando. */
  conflitoDiagrama: (versao: number, autor: string | null, em: string) =>
    `A versão ${versao} foi salva em outra tela${autor ? ` por ${autor}` : ''}${em ? ` em ${em}` : ''}. ` +
    'O seu desenho continua aqui e ainda não foi gravado: sobrescreva (a outra versão fica no histórico), ' +
    'salve como novo diagrama ou baixe o JSON.',
  /** novo (XPL5, web1-05). */
  confirmarSobrescreverDiagrama: (versao: number) =>
    `Gravar o seu desenho por cima da versão ${versao}? Ela continua no histórico de versões e pode ser restaurada.`,
  /** novo (XPL5, web1-05). */
  diagramaSalvoComoNovo: 'O seu desenho foi salvo como um novo diagrama.',
  /** novo (web1-01): outra pessoa entrou no navegador depois de o formulário abrir. */
  outraPessoaNaTela: 'Outra pessoa entrou neste navegador. Nada foi enviado; recarregue a página.',
  modeloNaoEncontradoOuInativo: 'Modelo não encontrado ou inativo.',
  diagramaCriado: 'Diagrama criado. Edite-o e clique em Salvar para gravar as alterações.',
  diagramaExcluido: 'Diagrama excluído.',
  versaoNaoEncontrada: 'Versão não encontrada.',
  versaoRestaurada: (de: number, para: number) => `Versão ${de} restaurada como versão ${para}.`,
  notaRestaurada: (de: number) => `Restaurado da versão ${de}`,
  notaCriadoDoModelo: (modelo: string) => `Criado a partir do modelo "${modelo}"`,
  notaCriadoEmBranco: 'Criado em branco',
  tituloPadraoDiagrama: 'Novo diagrama',
  propriedadesAtualizadas: 'Propriedades atualizadas.',
  modeloNaoEncontrado: 'Modelo não encontrado.',
  modeloAtualizadoDoDiagrama: (nome: string) => `Modelo "${nome}" atualizado com o diagrama atual.`,
  modeloCriadoDoDiagrama: (nome: string) => `Modelo "${nome}" criado a partir deste diagrama.`,
  nenhumDiagrama: 'Nenhum diagrama encontrado.',
  nenhumaVersao: 'Nenhuma versão gravada.',
  confirmarRestaurar: (versao: number) => `Restaurar a versão ${versao}? Uma nova versão será criada.`,
  // Editor (assets/planejamento/diagram-editor.js; pages/diagrams.php:619,629)
  informeTituloDiagrama: 'Informe o título do diagrama.',
  diagramaSalvo: (versao: number) => `Diagrama salvo (versão ${versao}).`,
  diagramaSemAlteracao: 'Nenhuma alteração no desenho — título atualizado.',
  pngFalhou: 'Não foi possível gerar o PNG neste navegador.',

  // Modelos (pages/templates.php)
  modeloGrande: `O conteúdo do modelo é grande demais (máximo de ${LIMITES_PLANEJAMENTO.modeloMaxBytes / 1024} KB).`,
  modeloJsonInvalido: 'O conteúdo do modelo não é um JSON válido.',
  modeloPlanoSemItens: 'Informe ao menos um item (objetivo/meta/ação) no modelo de plano.',
  modeloQuadroSemColunas: 'Informe ao menos uma coluna no modelo de quadro.',
  modeloDiagramaSemNos:
    'O JSON do diagrama deve conter a lista "nodes" (e opcionalmente "edges" e "canvas").',
  modeloDiagramaNosDemais: (n: number) =>
    `O diagrama tem ${n} elementos — o máximo por modelo é ${LIMITES_PLANEJAMENTO.modeloMaxNos}.`,
  modeloDiagramaArestasDemais: `O diagrama tem conexões demais — o máximo por modelo é ${LIMITES_PLANEJAMENTO.modeloMaxArestas}.`,
  modeloElementoInvalido: (n: number) => `O elemento nº ${n} do diagrama é inválido.`,
  modeloConexaoInvalida: (n: number) => `A conexão nº ${n} do diagrama é inválida.`,
  tipoModeloInvalido: 'Tipo de modelo inválido.',
  informeNomeModelo: 'Informe o nome do modelo.',
  modeloAtualizado: 'Modelo atualizado.',
  modeloCriado: 'Modelo criado.',
  modeloDuplicado: 'Modelo duplicado. Ajuste o nome e o conteúdo da cópia.',
  modeloAtivado: 'Modelo ativado.',
  modeloDesativado: 'Modelo desativado (não aparece mais para uso).',
  modeloSistemaNaoExclui: 'Modelos fornecidos pelo sistema não podem ser excluídos — apenas desativados.',
  modeloExcluido: 'Modelo excluído.',
  sufixoCopia: ' (cópia)',
  // Telas dos modelos (templates.php:427; plans.js:375,500-515,465-489)
  confirmarExcluirModelo: 'Excluir o modelo definitivamente?',
  confirmarExcluirItemModelo: (titulo: string) => `Excluir "${titulo}" e seus subitens?`,
  modeloPlanoSemTitulo: 'Informe ao menos um item com título no modelo de plano.',
  modeloJsonSemNos: 'O JSON precisa de um objeto com a lista "nodes".',
  modeloJsonArestasNaoLista: '"edges" deve ser uma lista.',
  modeloJsonNoInvalido: (n: number) => `Nó #${n} inválido.`,
  modeloJsonConexaoInvalida: (n: number) => `Conexão #${n} inválida.`,
  modeloJsonSemOrigem: (n: number, id: string) => `Conexão #${n}: nó de origem "${id}" não existe.`,
  modeloJsonSemDestino: (n: number, id: string) => `Conexão #${n}: nó de destino "${id}" não existe.`,
  modeloJsonValido: (nos: number, arestas: number) =>
    `JSON válido: ${nos} elemento(s), ${arestas} conexão(ões).`,
} as const;
