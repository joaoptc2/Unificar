/**
 * Textos do PHP da parte (d) (Minha Área, solicitações, brindes, painel e
 * busca) e os poucos textos novos do app (DR317). Os do PHP são conferidos
 * contra o fonte em test/rh-parte-d.test.ts.
 */
import { ROTULOS_STATUS_SOLICITACAO, type StatusSolicitacao } from './solicitacoes';
import { SITUACAO_DO_AVISO_DE_RESGATE } from './brindes';

/** Textos fixos, iguais aos do PHP. */
export const MENSAGENS_RH_D = {
  semVinculoComPainel:
    'Seu usuário não está vinculado a um funcionário — a Minha Área é exclusiva de funcionários.',
  semVinculo: 'Seu usuário ainda não está vinculado a um funcionário. Procure o RH.',
  funcionarioNaoEncontrado: 'Registro de funcionário não encontrado.',
  semVinculoNaAcao: 'Seu usuário não está vinculado a um funcionário.',
  informeAssunto: 'Informe o assunto da solicitação.',
  solicitacaoEnviada: 'Solicitação enviada ao RH.',
  solicitacaoNaoEncontrada: 'Solicitação não encontrada.',
  respostaPadraoSolicitacao: 'O RH respondeu à sua solicitação.',
  brindeNaoEncontrado: 'Brinde não encontrado.',
  brindeCadastrado: 'Brinde cadastrado.',
  brindeAtualizado: 'Brinde atualizado.',
  brindeDesativado: 'O brinde possui resgates e foi apenas desativado.',
  brindeExcluido: 'Brinde excluído.',
  nomeECusto: 'Informe o nome e o custo em pontos (maior que zero).',
  brindeIndisponivel: 'Brinde indisponível.',
  esgotadoReservado: 'Brinde esgotado: as unidades restantes já estão reservadas por resgates pendentes.',
  esgotado: 'Brinde esgotado.',
  resgateNaoEncontrado: 'Resgate não encontrado.',
  acaoInvalida: 'Ação inválida para o status atual.',
  semEstoqueParaAprovar: 'Brinde sem estoque — não é possível aprovar.',
  falhaGenerica: 'Não foi possível concluir a operação. Tente novamente.',
  semPontos: 'Você ainda não tem pontos lançados.',
  semElogios: 'Nenhum elogio registrado ainda — continue o bom trabalho!',
  semFerias: 'Nenhum período de férias registrado.',
  semSolicitacoesProprias: 'Nenhuma solicitação enviada.',
  semResgates: 'Você ainda não resgatou nenhum brinde.',
  catalogoVazio: 'Nenhum brinde disponível no momento.',
  semSolicitacoes: 'Nenhuma solicitação.',
  semBrindes: 'Nenhum brinde cadastrado.',
  semVencimentosProximos: 'Nenhum vencimento próximo.',
  semCompromissosHoje: 'Nenhum compromisso hoje.',
  feriasNaAba: 'Férias são solicitadas na aba Férias.',
  graficosIndisponiveis: 'Gráficos indisponíveis (biblioteca não carregada).',
} as const;

/** Textos da busca (A/global-search.js e V/layout/footer.php). */
export const MENSAGENS_BUSCA_RH = {
  minimo: 'Digite ao menos 2 caracteres para buscar.',
  buscando: 'Buscando...',
  nada: 'Nenhum resultado encontrado.',
  erro: 'Erro ao buscar.',
} as const;

/** Textos novos do app (DR317). */
export const MENSAGENS_APP_RH_D = {
  jaRespondida: 'Esta solicitação já foi respondida.',
  termoDaBusca: 'Informe um termo de 2 a 100 caracteres.',
  tetoTexto: (n: number) => `O texto passa do limite de ${n} caracteres.`,
  /** O cartão das vacinas quando as vagas das leituras pesadas estavam lotadas (carga1-vc-01). */
  vacinasIndisponiveis: 'Contagem indisponível agora: muitas consultas pesadas ao mesmo tempo.',
  tentarDeNovo: 'Tentar de novo',
} as const;

/** Links que o PHP grava nos avisos (o tradutor leva ao app, DR313). */
export const LINKS_AVISOS_RH_D = {
  solicitacoesPendentes: 'index.php?m=rh&page=requests&status=pendente',
  minhasSolicitacoes: 'index.php?m=rh&page=my#solicitacoes',
  resgatesPendentes: 'index.php?m=rh&page=rewards&status=pendente',
  meusBrindes: 'index.php?m=rh&page=my#brindes',
} as const;

const minusculo = (s: StatusSolicitacao) => ROTULOS_STATUS_SOLICITACAO[s].toLocaleLowerCase('pt-BR');

export const tituloNovaSolicitacao = (assunto: string) => `Nova solicitação: ${assunto}`;
export const mensagemNovaSolicitacao = (nome: string) => `${nome} abriu uma solicitação.`;
export const tituloSolicitacaoRespondida = (s: StatusSolicitacao, assunto: string) =>
  `Solicitação ${minusculo(s)}: ${assunto}`;
export const solicitacaoRespondida = (s: StatusSolicitacao) => `Solicitação ${minusculo(s)}.`;
export const tituloResgate = (brinde: string) => `Resgate de brinde: ${brinde}`;
export const mensagemResgate = (funcionario: string, brinde: string, custo: number | string) =>
  `${funcionario} solicitou o brinde "${brinde}" por ${custo} pontos.`;
export const tituloBrindeRespondido = (s: keyof typeof SITUACAO_DO_AVISO_DE_RESGATE, brinde: string) =>
  `Brinde ${SITUACAO_DO_AVISO_DE_RESGATE[s]}: ${brinde}`;
export const mensagemBrindeRespondido = (s: keyof typeof SITUACAO_DO_AVISO_DE_RESGATE) =>
  `Seu resgate foi ${SITUACAO_DO_AVISO_DE_RESGATE[s]}.`;
export const resgateRespondido = (status: string) => `Resgate ${status}.`;
export const resgateSolicitado = (custo: number | string) =>
  `Resgate solicitado! O RH vai avaliar e você será avisado. (${custo} pontos reservados)`;
export const saldoInsuficiente = (disponivel: number | string, custo: number | string) =>
  `Saldo insuficiente: você tem ${disponivel} ponto(s) disponíveis e o brinde custa ${custo}.`;
export const erroDaImagem = (erro: string) => `Imagem: ${erro}`;
