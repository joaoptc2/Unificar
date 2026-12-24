/**
 * Textos de Conta e Administração que chegam à tela. Os que vêm do PHP são
 * cópia exata (arquivo e linha nos requisitos AD de
 * docs/porte-administracao.md); os marcados "novo" existem só no app
 * (divergências XA). Nenhum leva nome, e-mail, senha ou token: os
 * parâmetros são números e rótulos do catálogo.
 */
export const MENSAGENS_ADMINISTRACAO = {
  // Recuperação de senha (AD2–AD6; C/auth.php:283-332, 734-774)
  recuperarTitulo: 'Recuperar senha',
  recuperarTexto: 'Informe seu e-mail e enviaremos um link para redefinir a senha.',
  enviarLink: 'Enviar link',
  voltarAoLogin: 'Voltar ao login',
  esqueciMinhaSenha: 'Esqueci minha senha',
  recuperacaoEnviada: 'Se o e-mail existir, enviaremos as instruções de redefinição.',
  assuntoRecuperacao: 'Redefinição de senha',
  redefinirTitulo: 'Redefinir senha',
  redefinirTexto: 'Defina sua nova senha.',
  linkInvalido: 'Link inválido ou expirado.',
  senhaCurtaOuDivergente: 'Senha muito curta ou confirmação divergente.',
  senhaRedefinida: 'Senha redefinida. Faça login.',

  // Perfil (AD8–AD10; C/auth.php:159-172, 577-640)
  meuPerfil: 'Meu perfil',
  meusAcessos: 'Meus acessos',
  contaVinculadaMoodle: 'Conta vinculada ao Moodle.',
  informeONome: 'Informe o nome.',
  perfilAtualizado: 'Perfil atualizado.',
  permissoesDoModulo: (efetivas: number, total: number) => `${efetivas}/${total} permissões`,
  /** novo (XA5, XA10) */
  nomeLongo: 'O nome pode ter no máximo 150 caracteres.',
  /** novo (XA5) */
  telefoneLongo: 'O telefone pode ter no máximo 40 caracteres.',

  // Senha e 2FA (AD11–AD20; C/auth.php:238-276, 642-732)
  segurancaTitulo: 'Senha e verificação em duas etapas',
  trocaObrigatoria: 'Você precisa definir uma nova senha antes de continuar.',
  contaSoMoodle:
    'Sua conta autentica pelo Moodle. Definir uma senha local é opcional (permite entrar mesmo se o Moodle estiver fora do ar).',
  doisFatoresAtivo: 'Sua conta exige código do autenticador ao entrar.',
  doisFatoresPasso1: '1. Adicione a chave abaixo no Google/Microsoft Authenticator (ou leia o QR):',
  doisFatoresPasso2: '2. Digite o código gerado para confirmar:',
  doisFatoresSemScript: 'Sem JavaScript o QR não aparece: digite a chave acima no aplicativo.',
  doisFatoresConvite: 'Proteja sua conta exigindo um código do aplicativo autenticador além da senha.',
  doisFatoresAtivado: 'Verificação em duas etapas ativada.',
  doisFatoresNaoAtivado: 'Código inválido — o 2FA não foi ativado.',
  doisFatoresDesativado: 'Verificação em duas etapas desativada.',
  doisFatoresContinuaAtivo: 'Código inválido — o 2FA continua ativo.',
  /** novo (XA8): a configuração expirou ou foi aberta em outra sessão */
  doisFatoresConfigurarDeNovo: 'A configuração expirou. Clique em "Configurar 2FA" de novo.',

  // Contas de administrador (DA2, AD113–AD117)
  /** novo (DA2): substitui o texto que mandava ao PHP */
  contaDeAdministrador:
    'Contas de administrador são alteradas pelo comando do servidor (unificar-contas), não por esta tela. Peça ao responsável pelo servidor.',

  // Usuários (AD28–AD35; C/admin.php:477-760)
  usuarios: 'Usuários',
  novoUsuario: 'Novo usuário',
  editarUsuario: 'Editar usuário',
  buscarUsuarios: 'Buscar por nome, e-mail ou usuário',
  preenchaUsuario: 'Preencha nome, usuário e e-mail.',
  usuarioComDoisPontos: 'O nome de usuário não pode conter ":".',
  emailComDoisPontos: 'O e-mail não pode conter ":".',
  usuarioDuplicado: 'Já existe um usuário com esse e-mail ou nome de usuário.',
  definaSenhaInicial: 'Defina uma senha inicial.',
  usuarioSalvo: 'Usuário salvo.',
  usuarioDesativado: 'Usuário desativado.',
  confirmarDesativar: 'Desativar este usuário?',
  /** novo (XA10) */
  usuarioLongo: 'O nome de usuário pode ter no máximo 100 caracteres.',
  /** novo (XA10) */
  emailInvalido: 'Informe um e-mail válido.',
  /** novo (XA10; o PHP só protegia o botão Desativar) */
  naoDesativarPropria: 'Você não pode desativar a sua própria conta.',
  /** novo (XA10) */
  naoRebaixarPropria: 'Você não pode tirar o seu próprio papel de administrador global.',
  /** novo (AD114) */
  ultimoAdministrador: 'Este é o último administrador ativo: a operação foi recusada.',
  usuarioNaoEncontrado: 'Usuário não encontrado.',

  // Ficha de permissões (AD36–AD43; C/admin.php:762-894)
  adminTemTudo:
    'Este usuário é administrador global e possui todas as permissões automaticamente — a matriz abaixo não se aplica enquanto essa opção estiver ativa.',
  legendaHerdada:
    '= herdada de grupo. Desmarcar uma permissão herdada cria uma exceção individual (negação) para este usuário; marcar uma não herdada cria uma concessão individual.',
  permissoesDeAdminGravadas:
    'Permissões individuais gravadas. Enquanto for administrador global, este usuário continua com todas as permissões.',
  nenhumaPermissaoAlterada: 'Nenhuma permissão foi alterada.',
  permissoesAtualizadas: (concedidas: number, revogadas: number) =>
    `Permissões do usuário atualizadas: ${concedidas} concedida(s), ${revogadas} revogada(s).`,
  revogadas: (resumo: string) => `Revogadas: ${resumo}.`,
  herdadaDeGrupo: 'Herdada de grupo',
  marcarTudo: 'Marcar tudo',
  limpar: 'Limpar',
  todas: 'todas',

  // Grupos (AD44–AD47; C/admin.php:898-1072)
  grupos: 'Grupos de permissões',
  gruposTexto:
    'Defina as permissões uma vez no grupo e todos os membros as herdam. Exceções individuais podem ser feitas na tela de permissões de cada usuário.',
  nenhumGrupo: 'Nenhum grupo criado.',
  informeNomeGrupo: 'Informe o nome do grupo.',
  grupoDuplicado: 'Já existe um grupo com esse nome.',
  grupoSalvo: 'Grupo salvo.',
  grupoExcluido: 'Grupo excluído.',
  confirmarExcluirGrupo: 'Excluir este grupo? Os membros perdem as permissões herdadas dele.',
  grupoNaoEncontrado: 'Grupo não encontrado.',

  // Módulos (AD48–AD50; C/admin.php:1076-1158)
  modulosAtualizados: 'Módulos atualizados.',
  arquivosAusentes: 'arquivos ausentes',

  // Visão geral e painéis (AD51–AD55; C/admin.php:241-388)
  administracao: 'Administração',
  administracaoDaPlataforma: 'Administração da plataforma',
  visaoGeralNaoAdmin:
    'Você tem acesso às configurações abaixo. A gestão de usuários, grupos e permissões é feita pelos administradores da plataforma.',
  alertaFila: (pendentes: number, falhas: number) =>
    `Fila de e-mails: ${pendentes} pendente(s), ${falhas} com falha — gerenciar.`,
  painelInexistente: 'Este módulo não possui painel de configuração.',
  painelSemPermissao: 'Você não tem permissão para configurar este módulo.',
  abaSemPermissao: 'Você não tem permissão para esta configuração.',
  abrirModulo: 'Abrir o módulo',

  // Configurações e limpeza (AD57–AD61; C/admin.php:1160-1524)
  configuracoesSalvas: 'Configurações salvas.',
  prazosSalvos: 'Prazos de limpeza salvos.',
  confirmarLimpar: 'Executar a limpeza agora? Os registros fora do prazo serão apagados.',
  /** novo (XA16) */
  limpezaSemBackup: 'Sem o backup do dia, a limpeza só simula.',

  // E-mail (AD65–AD92; C/admin_mail.php, N/MailConfig.php, N/MailTester.php, N/MailInbox.php)
  /** O texto do PHP com o arquivo do app: o bloco do config.php virou o MAIL_* do webapp.env (DA5). */
  emailTravado: 'A configuração de e-mail está travada no webapp.env (MAIL_LOCK).',
  emailSalvo: 'Configuração de e-mail salva.',
  emailSenhaApagada: ' A senha foi apagada.',
  emailSenhaGuardada: ' A senha foi guardada cifrada.',
  /** Idem (DA5): "o arquivo" é o webapp.env. */
  emailDevolvido: 'Configuração devolvida ao que está no webapp.env.',
  enderecoDestinoInvalido: 'Endereço de destino inválido.',
  limiteDeTestes: 'Limite de 12 testes por hora atingido. Tente novamente mais tarde.',
  /** carga_deploy2-01: a vez do teste não chegou em 5 s (outros testes na frente). */
  testeOcupado: 'Outros testes de e-mail estão em andamento. Tente novamente em instantes.',
  testeInterrompido: 'O teste não terminou (tempo de execução esgotado?).',
  testesRestantes: (n: number) => `${n} de 12 testes restantes nesta hora`,
  historicoExpurgo: 'Os registros são apagados depois de 90 dias.',
  nenhumTeste: 'Nenhum teste ainda.',
  filaVazia: 'A fila está vazia.',
  processado: (enviados: number, falhas: number, reagendados: number) =>
    `Processado: ${enviados} enviado(s), ${falhas} falha(s), ${reagendados} reagendado(s).`,
  /**
   * XN31 (porte-nucleo.md §21.5, item 4): as pendentes que esperam a próxima
   * tentativa — nem a rotina nem o "Processar agora" as pegam antes da
   * espera. `quando` é o `proximaTentativa` da estatística (relógio do banco).
   */
  filaEsperando: (n: number, esperaMin: number, quando: string | null) =>
    `${n} mensagem(ns) esperando a próxima tentativa: depois de uma falha, a fila espera ${esperaMin} min antes de tentar de novo, e o "Processar agora" também espera.` +
    (quando
      ? ` A primeira volta à fila em ${quando.replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*$/, '$3/$2/$1 $4')} (horário do banco).`
      : ''),
  reenfileirados: (n: number) => `${n} e-mail(s) reenfileirado(s).`,
  caixaSalva: 'Configuração de recebimento salva.',
  senhaDaCaixaRemovida: 'Senha da caixa removida.',
  semServidorCaixa: 'Informe o servidor de recebimento (IMAP ou POP3).',
  semUsuarioCaixa: 'Informe o usuário da caixa.',
  layoutRestaurado: 'Layout dos e-mails restaurado ao padrão.',
  layoutSalvo: 'Layout dos e-mails salvo. Vale para os próximos envios, inclusive os que já estão na fila.',
  layoutBaixoContraste: (pares: string) =>
    `Layout salvo, mas com baixo contraste em: ${pares}. A WCAG pede 4,5:1 para texto normal — quem abrir o e-mail pode não conseguir ler.`,
  /** novo (XA17) */
  enderecoInterno:
    'O servidor informado aponta para um endereço interno. Use um servidor público ou peça a liberação da rede no servidor (EMAIL_REDES_PERMITIDAS).',

  // Atualizações de banco (AD93–AD100; C/admin.php:1443-1494, core/views/layout.php:215-224)
  atualizacoesTitulo: 'Atualizações de banco de dados',
  nenhumArquivoMigracao: 'Nenhum arquivo de migração.',
  pendentesNoTopo: 'Atualizações de banco pendentes.',
  pendentesNoTopoTexto:
    'Há alterações de estrutura desta versão do sistema que ainda não foram aplicadas — algumas funções podem falhar até que sejam executadas.',
  /** web2-02: o app não aplica (XA24); o botão do PHP era "Aplicar agora". */
  pendentesNoTopoServidor: 'A aplicação é feita no servidor, pelo responsável:',
  verAtualizacoes: 'Ver atualizações',

  // Checkup e backup (AD103–AD106)
  checkupTitulo: 'Checkup de saúde do sistema',
  checkupSoLeitura:
    'Todos os itens são apenas leitura: esta página não altera nada no sistema. O que estiver marcado como problema vem com o que fazer a respeito.',
  /** novo (DA1) */
  semBackupRegistrado: 'Nenhum backup registrado neste servidor.',
} as const;
