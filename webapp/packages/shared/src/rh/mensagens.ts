/**
 * Textos exatos do PHP do RH (avisos, erros, textos gravados no histórico e
 * na agenda), usados pela API e pela web. A origem de cada um está no
 * requisito citado em docs/porte-rh.md. Os textos sem acento ("Titulo
 * obrigatorio.") são assim no PHP e ficam iguais. Os marcados "app" não
 * existem no PHP (divergências XR). Avisos que no PHP eram HTML cru viram
 * texto (XR12): `<code>` e `<br>` não entram aqui.
 */
import { formatarCpf } from './comum';

const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** De onde vem a senha padrão do acesso (EmployeeAccess::defaultPassword; XR38). */
export type RegraDaSenha = 'nascimento' | 'cpf';
const TEXTO_DA_REGRA: Record<RegraDaSenha, string> = {
  nascimento: 'a data de nascimento (ddmmaaaa)',
  cpf: 'o CPF, só os números (o cadastro não tem data de nascimento válida)',
};

export const MENSAGENS_RH = {
  // ── Comuns ────────────────────────────────────────────────────────────
  funcionarioNaoEncontrado: 'Funcionário não encontrado.',

  // ── Cadastro (RHA41, RHA45, RHA46, RHA49, RHA50, RHA53, RHA54) ─────────
  nomeObrigatorio: 'Nome completo é obrigatório.',
  cpfObrigatorio: 'CPF é obrigatório.',
  cpfInvalido: 'CPF inválido.',
  nascimentoObrigatorio: 'Data de nascimento é obrigatória.',
  sexoObrigatorio: 'Sexo é obrigatório.',
  admissaoObrigatoria: 'Data de admissão é obrigatória.',
  asoUltimoObrigatorio: 'Data do último exame admissional/periódico é obrigatória.',
  asoProximoObrigatorio: 'Data do próximo exame (ASO) é obrigatória.',
  asoProximoDepois: 'A data do próximo ASO deve ser posterior ao último exame.',
  conselhoInvalido: 'Conselho Regional inválido.',
  conselhoNumeroObrigatorio: 'Número do conselho é obrigatório.',
  conselhoValidadeObrigatoria: 'Data de validade do conselho é obrigatória.',
  cpfDuplicado: 'Já existe um funcionário com este CPF.',
  falhaCadastro: 'Falha ao cadastrar funcionário. Verifique os dados e tente novamente.',
  cadastrado: 'Funcionário cadastrado com sucesso.',
  acessoNaoCriado: (motivo: string) => `Acesso ao portal não criado: ${motivo}`,
  atualizado: 'Funcionário atualizado com sucesso.',
  /** app (XR14). */
  valorInvalido: (campo: string) => `Valor inválido em ${campo}.`,
  /** app (XR13). */
  textoLongo: (campo: string, max: number) => `${campo}: até ${max} caracteres.`,
  /** app (XR1): escolher um departamento ou cargo inativo que não era o gravado. */
  departamentoInativo: 'Departamento inativo: escolha um departamento ativo.',
  cargoInativo: 'Cargo inativo: escolha um cargo ativo.',
  /** app (XR5). */
  falhaNoEnvio: (erro: string) => `Erro no upload: ${erro}`,

  // ── Textos gravados no histórico e nos vencimentos (RHA48, RHA53, RHA55) ─
  registroAdmissao: 'Funcionário cadastrado no sistema',
  registroStatus: (de: string, para: string) => `Status alterado de ${de} para ${para}`,
  asoTitulo: 'ASO Periódico',
  asoDescricao: 'Gerado automaticamente a partir do cadastro.',
  conselhoTitulo: (conselho: string, numero: string) => `Conselho Regional — ${conselho} ${numero}`,
  agendaVencimento: (titulo: string) => `Vencimento: ${titulo}`,

  // ── Acesso ao portal (RHA68-RHA73) ────────────────────────────────────
  acessoCpfInvalido: (cpf: string) =>
    `CPF inválido (${cpf !== '' ? formatarCpf(cpf) : 'vazio'}) — acesso não criado. Corrija o CPF na ficha do funcionário.`,
  acessoJaExiste: (login: string) => `O funcionário já possui acesso (login ${login}).`,
  acessoCpfDeOutro: (cpf: string) =>
    `Já existe um usuário com o CPF ${formatarCpf(cpf)} vinculado a outro funcionário — acesso não criado.`,
  acessoVinculadoPorCpf: (cpf: string) =>
    `Já existia um usuário com o CPF ${formatarCpf(cpf)} — vinculado ao funcionário (senha mantida).`,
  acessoEmailCpf: (cpf: string) =>
    `Já existe um usuário cujo e-mail é o CPF ${formatarCpf(cpf)} — acesso não criado. Corrija o e-mail daquele usuário na administração.`,
  acessoVinculoRecusado: (cpf: string, motivo: 'conta_sem_senha_do_portal' | 'conta_do_moodle') =>
    `Já existe um usuário com o CPF ${formatarCpf(cpf)}, ` +
    (motivo === 'conta_sem_senha_do_portal' ? 'sem senha do portal' : 'criado pelo login do Moodle') +
    ', e ele NÃO foi vinculado ao funcionário: qualquer pessoa pode ter criado essa conta. ' +
    'Confira com o funcionário se a conta é dele (nome e e-mail em Administração > Usuários) e, ' +
    'se for, vincule pela ficha do funcionário ("Vincular usuário existente").',
  /**
   * app (XR6): o PHP mostra a senha; o app diz só a regra. XR38 (fid2-03 da
   * revisão 2): sem data de nascimento válida (0000-00-00, dia zero) a senha
   * é o CPF, e o aviso diz isso — não manda a pessoa digitar uma data.
   */
  acessoCriado: (cpf: string, regra: RegraDaSenha = 'nascimento') =>
    `Acesso criado: login ${formatarCpf(cpf)}; a senha inicial é ${TEXTO_DA_REGRA[regra]}, com troca obrigatória no primeiro acesso.`,
  anonimizadoSemAcesso: 'Funcionário anonimizado não pode receber acesso.',
  semAcessoAinda: 'O funcionário ainda não possui acesso ao sistema.',
  semAcessoCrieAntes: 'O funcionário não possui acesso — crie o acesso primeiro.',
  /** app (XR6; XR38: sem nascimento válido, o CPF). */
  senhaRedefinida: (regra: RegraDaSenha = 'nascimento') =>
    `Senha redefinida para o padrão (${regra === 'cpf' ? 'o CPF, só os números' : 'data de nascimento, ddmmaaaa'}), com troca obrigatória no próximo acesso.`,
  selecioneUsuario: 'Selecione o usuário a vincular.',
  jaPossuiUsuario: 'O funcionário já possui um usuário vinculado.',
  usuarioNaoEncontrado: 'Usuário não encontrado.',
  usuarioDeOutro: 'Este usuário já está vinculado a outro funcionário.',
  usuarioVinculado: (nome: string, login: string) => `Usuário ${nome} (${login}) vinculado ao funcionário.`,
  /**
   * app (DR19, seg1-01): conta com permissões ou grupos além do perfil de
   * funcionário, ou desativada — vincular só quem gerencia os acessos, com
   * confirmação; nunca pelo CPF, no cadastro.
   */
  contaComPermissoesSemGerencia:
    'Este usuário tem permissões ou grupos além do perfil de funcionário, ou está desativado: só quem gerencia os acessos dos funcionários pode vinculá-lo, com confirmação.',
  contaComPermissoesConfirmar:
    'Este usuário tem permissões ou grupos além do perfil de funcionário, ou está desativado. Confirme para vinculá-lo mesmo assim.',
  acessoVinculoRecusadoPermissoes: (cpf: string) =>
    `Já existe um usuário com o CPF ${formatarCpf(cpf)} com permissões ou grupos além do perfil de funcionário, ou desativado, e ele NÃO foi vinculado ao funcionário. ` +
    'Quem gerencia os acessos dos funcionários pode vinculá-lo pela ficha ("Vincular usuário existente"), com confirmação.',
  /** app (DR19): redefinir a senha de quem tem permissões que quem age não tem. */
  contaComPermissoesAlem:
    'Este usuário tem permissões que você não tem: a senha não foi redefinida. Quem tem essas permissões (ou o administrador) pode redefini-la.',
  /** app (XR31): o anonimizado não volta a ser editado nem recebe senha. */
  anonimizadoNaoEdita: 'Funcionário anonimizado não pode ser editado.',
  anonimizadoSemRedefinir: 'Funcionário anonimizado: o acesso dele não pode ser redefinido nem vinculado.',
  /** app (carga1-03): a trava do "criar para todos". */
  criarTodosEmAndamento:
    'Já há uma criação de acessos para todos em andamento. Aguarde terminar e confira de novo.',
  /** app (carga1-02): a falha de um funcionário não para os outros; a causa vai só para o registro do servidor. */
  criarTodosFalhaGravar: 'falha ao gravar (o erro foi registrado no log do servidor).',
  /** app (XR10): conta de administrador global não é vinculada nem redefinida pelo RH. */
  contaAdministrador: 'Conta de administrador global não pode ser vinculada nem redefinida pelo RH.',
  criarTodos: (criados: number, vinculados: number, falhas: number) =>
    `Acessos criados: ${criados}. Usuários existentes vinculados: ${vinculados}. Falhas: ${falhas}.`,
  /** XR38: quem não tem data de nascimento válida recebe o CPF (só os números). */
  criarTodosSenha:
    ' Senha inicial = data de nascimento (ddmmaaaa) ou, sem data de nascimento válida, o CPF (só os números), com troca obrigatória.',

  // ── Reenvio em massa (RHA93-RHA96) ────────────────────────────────────
  reenvioConfirmacaoErrada:
    'Confirmação incorreta: digite REENVIAR para confirmar. Nenhuma senha foi alterada.',
  /** app (carga1-05): o PHP aponta o scripts/senhas-reenviar.php, que não existe depois da virada. */
  reenvioDemais:
    'São contas demais para redefinir pela tela de uma vez: peça ao suporte o comando do servidor rh-senhas-reenviar (deploy/vps/README.md, §20, "RH no servidor"). Nenhuma senha foi alterada.',
  reenvioEmAndamento:
    'Já há um reenvio da senha padrão em andamento. Aguarde terminar e confira de novo. Nenhuma senha foi alterada.',
  reenvioMudou:
    'A lista de contas mudou desde que a prévia foi aberta. Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.',
  /** app: o PHP cita o php_errors.log; o app cita o registro do servidor. */
  reenvioFalha:
    'Falha ao gravar: nenhuma senha foi alterada. O erro foi registrado no log do servidor; avise o suporte antes de tentar de novo.',
  reenvioFeito: (redefinidas: number, fora: number, propria: boolean) =>
    `Senha padrão reenviada: ${redefinidas} conta(s) redefinida(s). ` +
    'Cada pessoa entra com o CPF e a data de nascimento (ddmmaaaa) e troca a senha no primeiro acesso; ' +
    'as sessões abertas dessas contas foram encerradas.' +
    (fora ? ` Ficaram de fora: ${fora} (veja os motivos em "Reenviar a senha padrão").` : '') +
    (propria ? ' A sua conta também estava na lista: por isso o sistema pediu a sua senha nova.' : ''),

  // ── Anonimização e exclusão (RHA97-RHA99) ─────────────────────────────
  soDesligados: 'Apenas funcionários desligados podem ser anonimizados.',
  jaAnonimizado: 'Funcionário já foi anonimizado.',
  falhaAnonimizar: 'Falha ao anonimizar funcionário.',
  excluido: 'Funcionário excluído com sucesso.',
  anonimizado:
    'Funcionário anonimizado conforme LGPD. Registros estatísticos foram preservados; o usuário vinculado (se houver) foi desativado e anonimizado.',
  /** app (XR13): teto do CSV. */
  csvGrande: (max: number) =>
    `A exportação passaria de ${max} linhas: filtre por situação ou departamento antes de exportar.`,
  /** app (XR36): sem vaga para exportar agora (uma por pessoa; poucas no servidor). */
  csvOcupado: 'Há uma exportação em andamento. Aguarde alguns segundos e tente de novo.',
  /** app (DR1): consulta do CEP pelo servidor. */
  cepInvalido: 'CEP inválido: informe os 8 dígitos.',
  cepNaoEncontrado: 'CEP não encontrado.',
  cepIndisponivel: 'A consulta de CEP não respondeu. Preencha o endereço à mão.',
  cepMuitasConsultas: 'Muitas consultas de CEP em pouco tempo. Aguarde um minuto.',
  /** app (XR5): a foto aceita só imagem. */
  dadosInvalidos: 'Dados inválidos. Confira os campos e tente novamente.',

  // ── Departamentos e cargos (RHA31-RHA38) ──────────────────────────────
  nomeObrigatorioDepto: 'Nome é obrigatório.',
  departamentoDuplicado: 'Já existe um departamento com este nome.',
  departamentoCriado: 'Departamento criado com sucesso.',
  departamentoAtualizado: 'Departamento atualizado.',
  departamentoNaoEncontrado: 'Departamento não encontrado.',
  comFuncionarios: 'Não é possível excluir: existem funcionários vinculados.',
  departamentoExcluido: 'Departamento excluído.',
  /** app (XR15). */
  tituloObrigatorio: 'Título é obrigatório.',
  cargoCriado: 'Cargo criado com sucesso.',
  cargoAtualizado: 'Cargo atualizado.',
  cargoNaoEncontrado: 'Cargo não encontrado.',
  cargoExcluido: 'Cargo excluído.',
  abaDesconhecida: 'Aba de configuração desconhecida.',

  // ── Ficha: documentos, atestado, salário, pontos, elogios (RHA73-RHA82) ─
  preenchaObrigatoriosDoc: 'Preencha todos os campos obrigatórios.',
  documentoEnviado: 'Documento enviado com sucesso.',
  documentoExcluido: 'Documento excluído.',
  preenchaObrigatoriosAtestado: 'Preencha os campos obrigatórios.',
  falhaAtestado: 'Falha ao cadastrar atestado. Verifique os dados e tente novamente.',
  atestadoCadastrado: (retornoIso: string) =>
    `Atestado cadastrado. Funcionário marcado como afastado até ${dataBr(retornoIso)}.`,
  /** app (XR4): o histórico e a agenda não levam o CID. */
  registroAfastamento: (dias: number, retornoIso: string) =>
    `Afastado por atestado médico de ${dias} dia(s). Retorno previsto: ${dataBr(retornoIso)}.`,
  agendaRetornoTitulo: 'Retorno de afastamento',
  /** app (XR4). */
  agendaRetornoDescricao: (dias: number) => `Fim previsto do atestado médico (${dias} dia(s))`,
  preenchaTodos: 'Preencha todos os campos.',
  salarioAtualizado: 'Historico salarial atualizado.',
  registroRemovido: 'Registro removido.',
  pontosObrigatorios: 'Preencha funcionário, pontuação (diferente de zero) e motivo.',
  pontosFaixa: 'Valor fora da faixa permitida (-1000 a +1000).',
  pontosLancados: 'Pontos lançados com sucesso.',
  lancamentoRemovido: 'Lançamento removido.',
  elogioObrigatorio: 'Informe o funcionário e a mensagem do elogio.',
  elogioLongo: 'Mensagem muito longa (máx. 2000 caracteres).',
  elogioRegistrado: 'Elogio registrado.',
  elogioRemovido: 'Elogio removido.',

  // ── Treinamentos e rotas sem tela (RHA83-RHA89) ───────────────────────
  treinamentosVencendo: (n: number) => `${n} treinamento(s) vencem nos proximos 30 dias.`,
  tituloObrigatorioTreino: 'Titulo obrigatorio.',
  treinamentoAdicionado: 'Treinamento adicionado ao catalogo.',
  preenchaObrigatoriosTreino: 'Preencha os campos obrigatorios.',
  treinamentoRegistrado: 'Treinamento registrado.',
  agendaTreinamento: (titulo: string) => `Treinamento: ${titulo}`,
  agendaTreinamentoDescricao: 'Vencimento de treinamento',
  advertenciaRegistrada: 'Advertencia registrada.',
  advertenciaRemovida: 'Advertencia removida.',
  dependenteNomeObrigatorio: 'Nome obrigatorio.',
  dependenteCadastrado: 'Dependente cadastrado.',
  dependenteRemovido: 'Dependente removido.',
  assinaturaDadosInsuficientes: 'Dados insuficientes para assinatura.',
  assinado: 'Documento assinado digitalmente.',
  assinaturaNaoEncontrada: 'Assinatura nao encontrada',

  // ── Download (RHA19-RHA21) ────────────────────────────────────────────
  requisicaoInvalida: 'Requisição inválida.',
  tipoInvalido: 'Tipo inválido.',
  arquivoNaoEncontrado: 'Arquivo não encontrado.',
  arquivoIndisponivel: 'Arquivo não disponível.',
} as const;
