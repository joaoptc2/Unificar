/**
 * Textos do Meu espaço e do Assistente, copiados do PHP (modules/meu/pages,
 * core/src/Assistente.php e core/controllers/admin_assistente.php). O
 * arquivo:linha de cada um está no requisito do porte (docs/porte-meu-espaco.md).
 * Os textos novos (só do app) ficam em NOVAS_MENSAGENS_MEU, separados.
 */

export const MENSAGENS_MEU = {
  paginaNaoEncontrada: 'Página não encontrada no Meu espaço.',
  // Hoje
  esperandoResposta: (n: number) => `${n} pessoa(s) estão esperando sua resposta.`,
  tarefasVencidas: (n: number) => `${n} tarefa(s) com prazo vencido.`,
  semCompromissoHoje: 'Nenhum compromisso hoje.',
  nadaPendente: 'Nada pendente.',
  semTitulo: 'Sem título',
  // Agenda
  informeTituloEDia: 'Informe ao menos o título e o dia.',
  compromissoCriado: 'Compromisso criado.',
  compromissoAtualizado: 'Compromisso atualizado.',
  compromissoExcluido: 'Compromisso excluído.',
  fimViraDiaSeguinte: 'Fim antes do início vira o dia seguinte (plantão noturno).',
  compromissos: (n: number) => `${n} compromisso(s)`,
  livre: 'Livre',
  // Notas
  notaVazia: 'A nota está vazia.',
  notaCriada: 'Nota criada.',
  notaSalva: 'Nota salva.',
  notaExcluida: 'Nota excluída.',
  confirmarExcluirNota: 'Excluir esta nota? Não é reversível.',
  nenhumaNota: 'Nenhuma nota ainda.',
  nenhumaNotaArquivada: 'Nenhuma nota arquivada.',
  // Tarefas
  tarefaSemTitulo: 'A tarefa precisa de um título.',
  tarefaCriada: 'Tarefa criada.',
  tarefaAtualizada: 'Tarefa atualizada.',
  tarefaExcluida: 'Tarefa excluída.',
  emAberto: (n: number) => `${n} em aberto`,
  nadaPendenteAproveite: 'Nada pendente. Aproveite.',
  // Solicitações
  escolhaPessoaAtiva: 'Escolha uma pessoa ativa para receber a solicitação.',
  paraVoceMesmo: 'Para você mesmo, use as tarefas — é o que elas são.',
  descrevaOPedido: 'Descreva em uma linha o que você precisa.',
  solicitacaoEnviada: (nome: string) => `Solicitação enviada para ${nome}.`,
  solicitacaoNaoEncontrada: 'Solicitação não encontrada.',
  respostaRegistrada: 'Resposta registrada.',
  solicitacaoCancelada: 'Solicitação cancelada.',
  ninguemPediu: 'Ninguém pediu nada a você.',
  voceNaoPediu: 'Você não pediu nada a ninguém.',
  /** Aviso ao destinatário (Notifications::add em solicitacoes.php). */
  avisoNovaSolicitacao: (nome: string) => `Nova solicitação de ${nome}`,
  /** Aviso ao remetente: "Solicitação Aceita: <título cortado em 120>". */
  avisoResposta: (rotuloSituacao: string, titulo: string) => `Solicitação ${rotuloSituacao}: ${titulo}`,
  /** Detalhe da tarefa criada ao aceitar (solicitacoes.php:96): a mensagem só quando há. */
  detalheDaTarefa: (nome: string, mensagem: string | null) =>
    `Solicitação de ${nome}${mensagem ? `\n\n${mensagem}` : ''}`,
  // Formulários
  formularioSemTitulo: 'O formulário precisa de um título.',
  formularioNaoEncontrado: 'Formulário não encontrado.',
  formularioSalvo: 'Formulário salvo.',
  formularioExcluido: 'Formulário excluído.',
  formularioCongeladoExcluir: (n: number) =>
    `Este formulário já gerou ${n} solicitação(ões). Desative-o em vez de excluir — excluir levaria junto as respostas.`,
  ninguemPublicou: 'Ninguém publicou formulários ainda.',
  formularioDesativado: 'Formulário não encontrado ou desativado.',
  donoInativo: 'A pessoa dona deste formulário não está mais ativa.',
  formularioEhSeu: 'Este formulário é seu — para editá-lo, use a tela de formulários.',
  enviadoPara: (nome: string) => `Enviado para ${nome}.`,
  avisoFormularioPreenchido: (nome: string) => `Formulário preenchido por ${nome}`,
  // E-mail
  informeEmailCompleto: 'Informe o endereço de e-mail completo.',
  servidorInvalido:
    'Servidor de e-mail inválido: informe um endereço público (não é permitido apontar para redes internas).',
  caixaConfigurada: 'Caixa configurada. Agora informe a senha de aplicativo para abrir.',
  senhaPorHttp:
    'A senha não foi aceita: esta requisição chegou por http, e a senha trafegaria em texto claro. Acesse o portal por https.',
  informeSenha: 'Informe a senha de aplicativo.',
  caixaAberta: 'Caixa aberta. A senha vale até você sair do sistema.',
  naoAbriuCaixa: (motivo: string) => `Não consegui abrir a caixa: ${motivo}`,
  senhaEsquecida: 'Senha esquecida nesta sessão.',
  caixaTrancada: 'A caixa está trancada.',
  confiraDestinatario: 'Confira o destinatário e escreva a resposta.',
  smtpInvalido: 'Servidor SMTP inválido: reconfigure a caixa com um endereço público.',
  respostaEnviada: (para: string) => `Resposta enviada para ${para}.`,
  naoEnviou: (motivo: string) => `Não consegui enviar: ${motivo}`,
  // Assistente (página)
  assistenteDesligado:
    'O assistente não está ligado nesta instalação. Um administrador pode ligá-lo em Administração › Assistente.',
  escrevaOuCole: 'Escreva ou cole o texto.',
  nadaParaResumir: 'Não há nada para resumir: você não tem solicitações abertas.',
  confirmoSemPaciente: 'Confirmo que não há dado de paciente neste texto',
  // Assistente (administração)
  configuracaoSalva: 'Configuração do assistente salva.',
  naoLigouSemChave: 'O assistente não foi ligado: falta a chave da API.',
  auditoriaChaveAtualizada: 'Chave da API do assistente atualizada',
  auditoriaChaveRemovida: 'Chave da API do assistente removida',
  testeFuncionou: (trecho: string, entrada: number, saida: number, ms: number) =>
    `Funcionou. A API respondeu: "${trecho}" (${entrada} tokens de entrada, ${saida} de saída, ${ms} ms).`,
} as const;

/** Erros do Assistente::perguntar e do explicarErro (core/src/Assistente.php). */
export const ERROS_ASSISTENTE = {
  desligado: 'O assistente está desligado ou sem chave configurada.',
  semTexto: 'Não havia texto para enviar.',
  teto: 'O teto de gasto do mês foi atingido. Ele volta no dia 1º, ou pode ser aumentado em Administração › Assistente.',
  semRede: (motivo: string) => `Não foi possível falar com a API: ${motivo}.`,
  naoJson: (http: number) => `A API respondeu algo que não é JSON (HTTP ${http}).`,
  chaveRecusada: 'A chave da API foi recusada. Confira em Administração › Assistente.',
  semCredito: 'A conta da Anthropic está sem crédito ou com problema de pagamento.',
  modeloInexistente: 'O modelo escolhido não existe ou não está liberado para esta conta.',
  grandeDemais: 'O texto enviado é grande demais.',
  muitasChamadas: 'Muitas chamadas em pouco tempo. Tente de novo em alguns segundos.',
  indisponivel: (http: number) => `A API está indisponível no momento (HTTP ${http}). Tente mais tarde.`,
  recusou: (http: number, msg: string) =>
    `A API recusou a chamada (HTTP ${http})${msg !== '' ? `: ${msg}` : '.'}`,
  recusouResponder: 'O modelo recusou responder a este pedido.',
  respostaVazia: 'A resposta veio vazia.',
} as const;

/** Textos que só o app tem (cada um ligado a uma divergência XMS ou decisão DMS do porte). */
export const NOVAS_MENSAGENS_MEU = {
  horaInvalida: 'Informe a hora no formato HH:MM.',
  textoLongoDemais: 'O texto passou do tamanho que o banco aceita.',
  transicaoInvalida: 'Esta solicitação já foi respondida ou encerrada.',
  formularioMudou: 'O formulário recebeu um pedido enquanto você editava: as perguntas foram travadas.',
  compromissoNaoEncontrado: 'Compromisso não encontrado.',
  notaNaoEncontrada: 'Nota não encontrada.',
  tarefaNaoEncontrada: 'Tarefa não encontrada.',
  portaNaoPermitida: 'Porta de servidor de e-mail não permitida nesta instalação.',
  emailDesligado: 'A caixa de e-mail pessoal está desligada nesta instalação.',
  /** XMS8: conta antiga gravada com 'nenhuma' não conecta. */
  semCriptografia: 'Esta caixa foi configurada sem criptografia: reconfigure-a com SSL ou STARTTLS.',
  semModelos:
    'Nenhum modelo do assistente está configurado. Cadastre a lista de modelos e preços em Administração › Assistente.',
  previaVencida: 'O texto mudou ou a prévia venceu. Revise o que será enviado e confirme de novo.',
  textoCortado: (n: number) =>
    `O texto passou de ${n} caracteres e foi cortado: só a parte mostrada será enviada.`,
  confirmeMarcas: 'Marque a confirmação de que não há dado de paciente para enviar mesmo assim.',
  anexoSoNoWebmail: 'Anexos não são baixados aqui: abra pelo webmail.',
  imagensBloqueadas: 'Imagens externas desta mensagem foram bloqueadas.',
  /** Revisão 1 (seg1-01/carga1-02): a resposta do servidor passou do teto de bytes. */
  imapDadosDemais: 'O servidor de e-mail mandou dados demais para uma resposta; a conexão foi encerrada.',
  /** Revisão 1 (carga1-03): conversas IMAP simultâneas acima do teto. */
  caixaOcupada: 'A caixa de e-mail já está sendo consultada; tente de novo em instantes.',
  /** Revisão 2 (seg2-01; XMS33): falhas seguidas ao abrir a caixa. */
  muitasTentativasCaixa: (minutos: number) =>
    `Muitas tentativas de abrir a caixa sem sucesso. Aguarde ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} e tente de novo.`,
  /** Revisão 2 (carga2-01; XMS35): envios simultâneos acima do teto. */
  envioOcupado: 'Já há uma resposta sendo enviada por esta caixa; aguarde terminar e tente de novo.',
  /** Revisão 2 (carga2-04; XMS37): HTML grande demais para mostrar formatado. */
  htmlGrandeDemais:
    'Esta mensagem é grande demais para mostrar formatada: segue só o texto. Para ver como foi enviada, abra pelo webmail.',
  /** Revisão 2 (carga2-02; XMS36): o período tem mais compromissos do que a tela mostra. */
  periodoCheio: (n: number) =>
    `Este período tem compromissos demais para mostrar de uma vez: aparecem os ${n} primeiros. Use uma vista menor (mês ou semana).`,
  /** Revisão 2 (carga2-02; XMS36): teto de compromissos por pessoa. */
  compromissosDemais: (n: number) =>
    `Você já tem ${n} compromissos na agenda, o máximo por pessoa. Exclua os antigos para criar outros.`,
  /** Revisão 2 (fid2-02; XMS34): a mensagem não cabe no detalhe da tarefa que o aceite cria. */
  mensagemLongaDemaisParaTarefa: 'A mensagem passou do tamanho que a tarefa aceita. Encurte o texto.',
} as const;
