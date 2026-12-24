/**
 * Textos do módulo Comunicação (docs/porte-chat.md): os do PHP
 * (modules/chat/app/controllers/*.php, helpers/Upload.php), exatamente como
 * a tela do PHP os mostra, e os novos das divergências da §5.
 */
export const MENSAGENS_CHAT = {
  // Acesso e regra geral (CH3)
  acessoNegado: 'Acesso negado.',
  naoMembro: 'Você não é membro deste canal.',
  semPermissao: 'Você não tem permissão para esta ação.',
  semPermissaoFixar: 'Sem permissão para fixar mensagens (requer moderação do chat).',
  semPermissaoCurta: 'Sem permissão.',
  descontinuada: 'Função descontinuada: o módulo Comunicação agora é somente chat.',

  // Canais (CH5–CH16)
  canalNaoEncontrado: 'Canal não encontrado.',
  canalNaoEncontradoOuNaoParticipa: 'Canal não encontrado ou você não participa dele.',
  canalNaoPublico: 'Canal não encontrado ou não é público.',
  nomeCanalObrigatorio: 'O nome do canal é obrigatório.',
  canalCriado: 'Canal criado com sucesso.',
  canalAtualizado: 'Canal atualizado com sucesso.',
  semPermissaoEditarCanal: 'Você não tem permissão para editar este canal.',
  configuracoesAtualizadas: 'Configurações do canal atualizadas.',
  geralNaoArquiva: 'O canal geral não pode ser arquivado.',
  semPermissaoArquivar: 'Você não tem permissão para arquivar este canal.',
  canalArquivado: 'Canal arquivado com sucesso.',
  geralNaoSai: 'Não é possível sair do canal geral.',
  entrouNoCanal: (canal: string) => `Você entrou no canal #${canal}.`,
  saiuDoCanal: (canal: string) => `Você saiu do canal #${canal}.`,
  dadosInvalidos: 'Dados inválidos.',
  semPermissaoMembros: 'Sem permissão para gerenciar membros deste canal.',
  usuarioNaoEncontrado: 'Usuário não encontrado.',
  usuarioInvalido: 'Usuário inválido.',
  jaMembro: 'Usuário já é membro deste canal.',
  naoEhMembro: 'Usuário não é membro deste canal.',
  membroAdicionado: 'Membro adicionado com sucesso.',
  membroRemovido: 'Membro removido com sucesso.',
  /** XC3: conversa direta não se arquiva nem se deixa. */
  diretaNaoArquiva: 'Uma conversa direta não pode ser arquivada.',
  diretaNaoSai: 'Não é possível sair de uma conversa direta.',
  /** XC15: a descrição passa do TEXT do banco. */
  descricaoLonga: 'A descrição do canal é longa demais.',

  // Mensagens de sistema gravadas no canal
  sistemaEntrou: (nome: string) => `${nome} entrou no canal.`,
  sistemaSaiu: (nome: string) => `${nome} saiu do canal.`,
  sistemaArquivado: (nome: string) => `Este canal foi arquivado por ${nome}.`,

  // Mensagens (CH17–CH24)
  canalInvalido: 'Canal inválido.',
  somenteLeitura: 'Este canal está em modo somente leitura.',
  modoLento: (segundos: number) => `Modo lento: aguarde ${segundos}s para enviar outra mensagem.`,
  mensagemVazia: 'Mensagem vazia.',
  paiInvalido: 'Mensagem pai inválida.',
  threadsDesativadas: 'Threads desativadas neste canal.',
  semPermissaoEditar: 'Sem permissão para editar.',
  mensagemNaoEncontrada: 'Mensagem não encontrada.',
  semPermissaoExcluir: 'Sem permissão para excluir.',
  janelaExclusao: (janela: string) => `Só é possível excluir mensagens até ${janela} após o envio.`,
  exclusaoDesabilitada: 'A exclusão de mensagens está desabilitada neste portal.',
  emojiInvalido: 'Emoji inválido.',
  limiteFixadas: (max: number) => `Limite de ${max} mensagens fixadas atingido neste canal.`,
  statusInvalido: 'Status inválido.',

  // Anexos (CH28, CH29)
  anexoNaoEncontrado: 'Anexo não encontrado.',
  anexoInvalido: 'Anexo inválido.',
  arquivoIndisponivel: 'Arquivo indisponível.',
  envioGrande: 'Envio maior que o limite do servidor. Reduza o arquivo.',
  semPastaDeEnvio: 'Falha ao preparar a pasta de uploads.',
  falhaAoSalvar: 'Falha ao salvar arquivo.',

  // Notificações (CH25, CH26, CH11)
  avisoDm: (quem: string) => `${quem} enviou uma mensagem`,
  avisoDmArquivo: 'Enviou um arquivo',
  avisoThread: (quem: string, canal: string) => `${quem} respondeu sua mensagem em #${canal}`,
  avisoMencao: (quem: string, onde: string) => `${quem} mencionou você em ${onde}`,
  avisoMencaoGrupo: (quem: string, grupo: string, onde: string) => `${quem} mencionou @${grupo} em ${onde}`,
  avisoAdicionado: (quem: string, canal: string) => `${quem} adicionou você ao canal #${canal}`,
  ondeDireta: 'mensagem direta',
  alguem: 'Alguém',
  usuario: 'Usuário',

  // Configuração (CH38–CH40)
  nomeCategoriaObrigatorio: 'O nome da categoria é obrigatório.',
  categoriaNaoEncontrada: 'Categoria não encontrada.',
  categoriaSalva: 'Categoria salva.',
  categoriaRemovida: 'Categoria removida.',
  nomeEmojiObrigatorio: 'Informe o nome do emoji (letras minúsculas, números e "_").',
  emojiRepetido: (nome: string) => `Já existe um emoji com o nome :${nome}:.`,
  emojiAdicionado: (nome: string) => `Emoji :${nome}: adicionado.`,
  emojiRemovido: 'Emoji removido.',
  nenhumArquivo: 'Nenhum arquivo enviado.',
  /** D5: teto reduzido da imagem do emoji. */
  emojiGrande: (teto: string) => `Arquivo muito grande (máximo ${teto}).`,
  configuracoesSalvas: 'Configurações salvas.',

  // JS antigo no dia da virada (CH46)
  jsAntigo: 'O chat foi atualizado. A página será recarregada.',

  // Tetos do processo único (revisão, rodada 2 — porte-chat.md §17)
  canaisDemais: 'Muitos canais criados em pouco tempo. Aguarde um minuto e tente de novo.',
  membrosIniciaisDemais: (max: number) =>
    `Selecione no máximo ${max} membros ao criar o canal; os demais podem ser adicionados depois, pelos membros do canal.`,
  buscaEmAndamento: 'Sua busca anterior ainda está em andamento. Aguarde ela terminar.',
  buscasDemais: 'Muitas buscas ao mesmo tempo. Tente de novo em alguns segundos.',
  buscaDemorada: 'A busca demorou demais. Use um termo mais específico.',
} as const;
