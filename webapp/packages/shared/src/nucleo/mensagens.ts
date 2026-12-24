/**
 * Textos do núcleo que chegam à tela, à fila de e-mail ou à saída das
 * tarefas. Os que vêm do PHP são cópia exata (arquivo e linha nos requisitos
 * de docs/porte-nucleo.md); os marcados "novo" existem só no app novo
 * (divergências XN registradas lá). Nenhum leva destinatário, assunto ou
 * nome de pessoa: os parâmetros são números, códigos, rótulos fixos ou a
 * resposta do servidor SMTP (que só vai para mail_queue.last_error e para a
 * tela de teste, nunca para log).
 */

export const MENSAGENS_NUCLEO = {
  // Notificações e sino (NC11–NC14; core/views/layout.php, auth.php, app.js)
  notificacoes: 'Notificações',
  marcarTodasComoLidas: 'Marcar todas como lidas',
  marcarTodasComoLidasDoSino: 'marcar todas como lidas',
  verTodas: 'ver todas',
  nenhumaNotificacao: 'Nenhuma notificação.',
  seloSemModulo: 'portal',
  avisoSemTitulo: 'Notificação',
  agora: 'agora',
  haMinutos: (n: number) => `há ${n} min`,
  haHoras: (n: number) => `há ${n} h`,
  contadorTeto: '99+',
  /** novo (XN1) */
  notificacaoSemEndereco: 'Esta notificação não tem um endereço no sistema.',

  // Auditoria (NC36, NC37; admin.php, N/Auth.php:558)
  acessoRestritoAdmin: 'Acesso restrito aos administradores da plataforma.',
  auditoriaTitulo: 'Log de auditoria',
  auditoriaAba: 'Auditoria',
  todosOsModulos: 'Todos os módulos',
  colunasAuditoria: ['Quando', 'Usuário', 'Módulo', 'Ação', 'Entidade', 'IP'] as const,
  atividadeRecente: 'Atividade recente',
  seloModuloNulo: 'core',
  semUsuario: '—',
  /** novo (XN10, XN11) */
  mostrarIp: 'Mostrar IP',
  maisAntigos: 'Mais antigos',

  // Envio de e-mail (NC20, NC22; N/Mailer.php)
  destinoInvalido: 'Endereço de destino inválido.',
  remetenteInvalido: (remetente: string) => `Endereço do remetente inválido: ${remetente}`,
  envioDesligado: 'Envio de e-mail desligado (Administração > E-mail).',
  semServidor: 'Nenhum servidor SMTP configurado (Administração > E-mail).',
  dnsFalhou: (host: string) => `Não foi possível resolver o endereço do servidor (${host}).`,
  conexaoFalhou: (host: string, porta: number, detalhe: string) =>
    `Conexão com ${host}:${porta} falhou: ${detalhe === '' ? 'sem detalhe' : detalhe}.`,
  conversaEstourou: 'A conversa com o servidor passou do tempo previsto.',
  /** novo (carga1-02): resposta sem fim (continuação sem a última linha ou bytes sem quebra) */
  respostaGrandeDemais: 'A resposta do servidor passou do tamanho aceito.',
  /** novo (seg1-05): o detalhe do tlsFalhou quando sobra texto em claro depois do 220 do STARTTLS */
  dadosEmClaroNoStarttls: 'o servidor mandou dados em claro junto com a resposta ao STARTTLS',
  servidorNaoRespondeu: (segundos: number) => `O servidor não respondeu em ${segundos}s.`,
  saudacaoInesperada: (resposta: string) => `O servidor não apresentou a saudação esperada: ${resposta}`,
  certificadoInvalido: (detalhe: string) => `O certificado do servidor não pôde ser validado: ${detalhe}`,
  tlsFalhou: (detalhe: string) =>
    detalhe === '' ? 'A negociação TLS falhou.' : `A negociação TLS falhou: ${detalhe}`,
  semAuth:
    'O servidor não anunciou suporte a autenticação (AUTH). Se ele não exige usuário e senha, deixe esses campos em branco.',
  authNaoImplementada: (anunciou: string) =>
    `O servidor só aceita métodos de autenticação que o sistema não implementa (anunciou: ${anunciou}).`,
  etapaRecusada: (rotulo: string, resposta: string) => `O servidor recusou na etapa "${rotulo}": ${resposta}`,
  conexaoCaiuDurante: (rotulo: string) => `A conexão caiu durante ${rotulo}.`,
  conexaoCaiuNaMensagem: 'A conexão caiu durante o envio da mensagem.',
  mensagemRecusada: (resposta: string) => `A mensagem foi recusada pelo servidor: ${resposta}`,
  falhaNoEnvio: 'Falha no envio.',
  /** Rótulos das etapas como aparecem em etapaRecusada e conexaoCaiuDurante. */
  rotulosSmtp: {
    ehlo: 'EHLO',
    starttls: 'STARTTLS',
    ehloTls: 'EHLO (após TLS)',
    authLogin: 'AUTH LOGIN',
    usuario: 'usuário',
    senha: 'senha',
    authPlain: 'autenticação',
    remetente: 'remetente (MAIL FROM)',
    destinatario: 'destinatário (RCPT TO)',
    data: 'DATA',
  },
  segredoNaTranscricao: '••••••',
  mensagemNaTranscricao: (bytes: number) => `<mensagem de ${bytes} bytes>`,

  // Tarefas (§3.4; as linhas "[core] ..." do cron.php não são repetidas: o
  // registro de execução as substitui, §3.5)
  /** novo (XN15) */
  executorEhPhp: 'executor é o PHP (cron.executor); nada a fazer',
  /** novo (XN14), mesmo sentido do "já há um cron em andamento" (cron.php:51) */
  tarefaEmAndamento: (nome: string) => `já há uma execução de ${nome} em andamento; esta não faz nada.`,
  /** novo (fid1-04): em produção a fila não roda sem a chave das senhas guardadas */
  filaSemAppKey:
    'fila-email recusada: APP_KEY vazio no webapp.env. Copie o valor exato da app.key do config.php; se o config.php não tem app.key, use APP_KEY=sem-chave; se a app.key do config.php é vazia, gere uma, grave-a nos dois e cadastre de novo as senhas do e-mail',
  /** a dica do cron.php:63, na rodada com retidas (carga2-02) */
  filaRetida: 'fila-email: as retidas esperam conserto da configuração (Administração > E-mail)',
  /**
   * novo (XN31; ver1-carga-02): por que a rodada devolve zeros com mensagens
   * pendentes — elas esperam a próxima tentativa. `quando` é o
   * `proximaTentativa` da estatística (relógio do banco, "AAAA-MM-DD HH:MM:SS").
   */
  filaEsperando: (n: number, esperaMin: number, quando: string | null) =>
    `fila-email: ${n} esperando a próxima tentativa (${esperaMin} min entre as tentativas)` +
    (quando
      ? `; a primeira volta à fila em ${quando.replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*$/, '$3/$2/$1 $4')} (horário do banco) e sai na rodada seguinte`
      : ''),
  /** novo (carga2-05): SIGTERM do systemd (parada, prazo da unit) ou SIGINT de quem roda à mão */
  tarefaInterrompida: (nome: string, sinal: 'SIGTERM' | 'SIGINT' = 'SIGTERM') =>
    `${nome}: ${sinal} recebido; termina o que está em voo, não começa mais nada e sai`,
  redefinicaoVencida:
    'O link de redefinição venceu, já foi usado ou não pôde ser montado: a mensagem não foi enviada (a pessoa pode pedir outro).',
  /** novo (XN12) */
  limpezaSemBackup: 'limpeza recusada: sem o comprovante do backup do dia; só a simulação foi feita',
  limpezaDesativada: '[core] limpeza: desativada nas configurações',

  // Limpeza pela tela (NC47; admin.php:1512-1521, tela da etapa 3)
  limpezaSimulada: (total: number, resumo: string) =>
    `Simulação — seriam removidos ${total} registro(s). ${resumo}`,
  limpezaConcluida: (total: number, resumo: string) =>
    `Limpeza concluída — removidos ${total} registro(s). ${resumo}`,
  limpezaNadaForaDoPrazo: 'nada fora do prazo',

  // Arquivos (NC53, NC55; RH Upload.php e DownloadController.php)
  nenhumArquivoEnviado: 'Nenhum arquivo enviado.',
  arquivoExcedeMb: (mb: string) => `Arquivo excede o tamanho máximo permitido (${mb}MB).`,
  extensaoNaoPermitida: (ext: string) => `Extensão de arquivo não permitida: .${ext}`,
  tipoNaoPermitido: (mime: string) => `Tipo de arquivo não permitido: ${mime}`,
  erroAoMover: 'Erro ao mover o arquivo. Verifique as permissões do diretório.',
  uploadIncompleto: 'Upload incompleto.',
  erroDesconhecidoNoUpload: 'Erro desconhecido no upload.',
  requisicaoInvalida: 'Requisição inválida.',
  tipoInvalido: 'Tipo inválido.',
  arquivoNaoEncontrado: 'Arquivo não encontrado.',
  arquivoNaoDisponivel: 'Arquivo não disponível.',
} as const;
