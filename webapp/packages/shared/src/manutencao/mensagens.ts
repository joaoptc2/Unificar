/**
 * Textos exatos do PHP da Manutenção (avisos, erros, confirmações, textos
 * gravados no histórico, nas notificações e nas OS do QR), usados pela API e
 * pela web. A origem de cada um está no requisito citado em
 * docs/porte-manutencao.md. Os textos gravados pelas páginas públicas são
 * SEM acento, como o PHP grava (MA80, MA81): a paridade dos dados conta mais
 * que a ortografia. Os marcados "app" não existem no PHP (divergências XM).
 */
import { formatarCodigo } from './codigo';

const mil = (n: number) => n.toLocaleString('pt-BR');

/** `$setor ? ' - Setor: ' . $setor : ''` do PHP: vazio e "0" são falsos. */
const comSetor = (setor: string | null) => (setor && setor !== '0' ? ` - Setor: ${setor}` : '');

export const MENSAGENS_MANUTENCAO = {
  // ── Setores e categorias (MA24-MA27) ──────────────────────────────────────
  informeNomeSetor: 'Informe o nome do setor.',
  setorAdicionado: 'Setor adicionado!',
  setorAtualizado: 'Setor atualizado!',
  setorNaoEncontrado: 'Setor não encontrado.',
  setorEmUso: (n: number) =>
    `Este setor possui ${n} equipamento(s) vinculado(s). Transfira-os para outro setor ou marque o setor como inativo.`,
  setorRemovido: 'Setor removido.',
  informeNomeCategoria: 'Informe o nome da categoria.',
  categoriaAdicionada: 'Categoria adicionada.',
  categoriaAtualizada: 'Categoria atualizada.',
  categoriaNaoEncontrada: 'Categoria não encontrada.',
  categoriaEmUso: (n: number) =>
    `Esta categoria está em uso por ${n} equipamento(s) e não pode ser excluída.`,
  categoriaRemovida: 'Categoria removida.',
  /** app (XM9). */
  nomeSetorLongo: 'O nome pode ter até 150 caracteres.',

  // ── Equipamentos (MA32, MA35-MA38, MA41, MA47, MA48, MA54) ───────────────
  nomeEquipamentoObrigatorio: 'Nome do equipamento é obrigatório.',
  codigoInvalido:
    'Código de identificação inválido: informe 12 dígitos com dígito verificador correto (ou deixe em branco para gerar automaticamente).',
  codigoEmUso: (codigo: string) =>
    `O código de identificação ${formatarCodigo(codigo)} já está em uso por outro equipamento.`,
  dataEquipamentoInvalida:
    'Data de aquisição ou de instalação inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  equipamentoAdicionado: (codigo: string) =>
    `Equipamento adicionado! Código de identificação: ${formatarCodigo(codigo)}`,
  falhaSalvarEquipamento:
    'Não foi possível salvar o equipamento. Tente novamente; se persistir, avise o suporte.',
  equipamentoNaoEncontrado: 'Equipamento não encontrado.',
  /**
   * app (web1-06): a Nova OS aberta com um equipamento que não está ativo (o
   * botão "Nova OS" do histórico de um equipamento em manutenção). A lista só
   * tem os ativos, como no PHP, e a OS sairia sem equipamento sem ninguém ver.
   */
  equipamentoNaoAtivoNaNovaOs:
    'O equipamento pedido não está ativo e não aparece na lista (só os ativos recebem uma nova OS, como no sistema antigo). A OS será criada sem equipamento, a menos que você escolha outro.',
  equipamentoAtualizado: 'Equipamento atualizado!',
  equipamentoDesativado: 'Equipamento desativado.',
  falhaDesativarEquipamento: 'Não foi possível desativar o equipamento. Tente novamente.',
  confirmarDesativar: (nome: string) => `Deseja desativar o equipamento ${nome}?`,
  codigoUnicoFalhou: 'Não foi possível gerar um código de identificação único.',
  /** app (XM1): a lista não grava; o texto do PHP falava das aberturas da tela. */
  faltamCodigos: (n: number) =>
    `Ainda faltam ${n} equipamento(s) sem código de identificação. Eles recebem o código pela rotina automática do módulo.`,
  /** app (XM1, DM6). */
  codigoNaoGerado: 'Código de identificação não gerado.',
  buscaCodigoDvInvalido: (codigo: string) =>
    `Código ${formatarCodigo(codigo)} inválido (dígito verificador não confere). Verifique a leitura.`,
  buscaNadaEncontrado: (texto: string) => `Nenhum equipamento encontrado para "${texto}".`,
  nenhumEquipamentoEtiqueta: 'Nenhum equipamento selecionado para etiqueta.',
  /** app (XM24). */
  etiquetasSemCodigo: (n: number) =>
    `${n} equipamento(s) sem código ficaram de fora: gere o código na lista.`,
  /** app (XM9). */
  nomeEquipamentoLongo: 'O nome do equipamento pode ter até 200 caracteres.',
  campoLongo: (campo: string, max: number) => `${campo} pode ter até ${max} caracteres.`,
  vidaUtilInvalida: 'Vida útil inválida.',
  textoLongo: (campo: string) => `${campo} é longo demais.`,

  // ── Ordens de serviço (MA62-MA68) ─────────────────────────────────────────
  tituloObrigatorio: 'Título é obrigatório.',
  dataOsInvalida: 'Data agendada inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  osCriada: (numero: string) => `OS ${numero} criada com sucesso!`,
  falhaCriarOs: 'Erro ao criar OS. Verifique os dados e tente novamente.',
  statusAtualizado: 'Status atualizado!',
  falhaOperacao: 'Não foi possível concluir a operação. Tente novamente.',
  osNaoEncontrada: 'OS não encontrada.',
  osAtualizada: 'OS atualizada!',
  osExcluida: 'OS excluída.',
  falhaExcluirOs: 'Erro ao excluir. Verifique os dados e tente novamente.',
  confirmarExcluirOs: (numero: string) => `Excluir OS ${numero}?`,
  /** app (XM14). */
  fotoRecusada: 'A foto não foi aceita (tipo ou tamanho) e a OS foi gravada sem ela.',
  /** app (XM9). */
  dadosInvalidos: 'Dados inválidos.',
  tituloLongo: 'O título pode ter até 255 caracteres.',
  horasInvalidas: 'Horas de trabalho inválidas.',
  custoHoraInvalido: 'Custo por hora inválido.',
  responsavelNaoEncontrado: 'Responsável não encontrado.',
  /** app (XM7). */
  csvAcimaDoTeto: (teto: number) => `Há mais de ${mil(teto)} ordens de serviço: o arquivo não foi gerado.`,

  // ── Peças da OS (MA69-MA71) ───────────────────────────────────────────────
  pecaNaoEncontrada: 'Peça não encontrada.',
  estoqueInsuficiente: 'Estoque insuficiente para esta peça.',
  pecaAdicionada: 'Peça adicionada.',
  falhaAdicionarPeca: 'Erro ao adicionar peça. Verifique os dados e tente novamente.',
  pecaRemovida: 'Peça removida.',
  falhaRemoverPeca: 'Erro ao remover peça. Verifique os dados e tente novamente.',
  confirmarRemoverPeca: 'Remover esta peça?',

  // ── Assinatura e link anônimo (MA73, MA74) ────────────────────────────────
  assinaturaSalva: 'Assinatura salva.',
  assinaturaInvalida: 'Assinatura inválida.',
  falhaAssinatura: 'Erro ao salvar assinatura. Verifique os dados e tente novamente.',
  /** app (web2-01): campo que a pessoa editou e que outra aba gravou nesse meio-tempo. */
  camposAlteradosPorOutraPessoa: (campos: readonly string[]) =>
    `Enquanto você editava, esta OS foi alterada em outra tela: ${campos.join(', ')}. Ao salvar, o que está no formulário substitui o que foi gravado.`,
  /** app (web2-03): a página do QR não carregou por rede, servidor ou limite (não é QR inválido). */
  qrNaoFoiPossivelCarregar: 'Não foi possível carregar',
  /** app (web2-03). */
  tentarDeNovo: 'Tentar de novo',
  /** app (web2-04): status escolhido na lista e ainda não aplicado. */
  aplicarStatus: 'Aplicar',
  linkAnonimoGerado: (token: string) => `Link anônimo gerado! Token: ${token}`,

  // ── Locais com QR (MA76, MA77) ────────────────────────────────────────────
  nomeLocalObrigatorio: 'Nome do local é obrigatório.',
  localCriado: (token: string) => `Local criado! Token: ${token}`,
  localAtualizado: 'Local atualizado!',
  localRemovido: 'Local removido.',
  confirmarExcluirLocal: (nome: string) => `Excluir '${nome}'?`,
  /** app (XM21, XM9). */
  localNaoEncontrado: 'Local não encontrado.',
  nomeLocalLongo: 'O nome do local pode ter até 200 caracteres.',

  // ── Páginas públicas (MA78-MA84) ──────────────────────────────────────────
  qrSemToken: 'QR Code inválido — token não informado.',
  qrLocalNaoEncontrado: 'Local não encontrado ou desativado.',
  limpezaRegistrada: (numero: string, local: string) =>
    `Solicitacao de limpeza registrada (OS ${numero}) para o local "${local}". A equipe sera notificada.`,
  falhaLimpeza: 'Erro ao registrar solicitacao de limpeza.',
  informeTituloChamado: 'Informe um título para o chamado.',
  chamadoAberto: (numero: string, local: string) =>
    `Chamado ${numero} aberto com sucesso para o local "${local}".`,
  falhaChamado: 'Erro ao abrir chamado.',
  osAnonimaSemToken: 'Token não informado.',
  osAnonimaNaoEncontrada: 'Ordem de serviço não encontrada.',
  falhaBuscarOs: 'Erro ao buscar OS.',
  rastreamentoSemToken: 'Token de rastreamento não informado.',
  rastreamentoNaoEncontrado: 'Ordem de serviço não encontrada com este token.',
  /**
   * app (DM8): o limite por IP (a rede de quem pede, em todos os locais) e o
   * limite por local e IP têm textos próprios, com a espera real (seg1-01).
   */
  muitasSolicitacoesDaRede: (minutos: number) =>
    `Muitas solicitações enviadas desta rede. Aguarde ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} e tente de novo.`,
  /** app (carga1-02, carga1-03): etiquetas, CSV e impressão das OS, um por pessoa e poucos no processo. */
  pesadoEmAndamento: 'Você já tem uma exportação ou impressão de etiquetas em andamento. Aguarde terminar.',
  pesadoLotado: 'Muitas exportações e etiquetas em andamento agora. Tente de novo em instantes.',
  muitasSolicitacoesDoLocal: (minutos: number) =>
    `Muitas solicitações para este local. Aguarde ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} e tente de novo.`,

  // ── Notificações do módulo (MA85-MA87) ────────────────────────────────────
  todasMarcadasLidas: 'Todas as notificações marcadas como lidas.',
  lidasRemovidas: 'Notificações lidas removidas.',
  confirmarLimparLidas: 'Remover todas as notificações já lidas?',
  tituloManutencaoAtrasada: 'Manutenção Atrasada',
  manutencaoAtrasada: (plano: string, equipamento: string) =>
    `Manutenção "${plano}" do equipamento "${equipamento}" está atrasada.`,
  tituloEstoqueBaixo: 'Estoque Baixo',
  estoqueBaixo: (peca: string, quantidade: number, minimo: number) =>
    `Peça "${peca}" com estoque baixo: ${quantidade}/${minimo}.`,

  // ── Busca (MA91) ──────────────────────────────────────────────────────────
  buscaCurta: 'Digite ao menos 2 caracteres.',
} as const;

/**
 * Textos gravados no banco (histórico da OS, OS do QR, notificações,
 * movimentações e auditoria): a paridade dos dados com o PHP.
 */
export const TEXTOS_GRAVADOS_MANUTENCAO = {
  /** Histórico da OS (MA62, MA63, MA65). */
  historicoOsCriada: 'OS criada',
  detalheOsCriada: (tipo: string, prioridade: string) => `Tipo: ${tipo}, Prioridade: ${prioridade}`,
  historicoStatusAlterado: 'Status alterado',
  detalheStatusAlterado: (rotulo: string) => `Novo status: ${rotulo}`,
  historicoOsEditada: 'OS editada',
  detalheOsEditada: (titulo: string) => `Título: ${titulo}`,
  /** Nome no histórico quando não há pessoa (rotina, QR). */
  usuarioSistema: 'Sistema',
  /** Auditoria (§2.Q). */
  auditoriaStatus: (status: string) => `Status: ${status}`,
  auditoriaCodigo: (codigo: string) => `asset_code=${codigo}`,
  auditoriaExportacao: (quantidade: number, formato: 'csv' | 'print') =>
    `count=${quantidade} format=${formato}`,
  /** Movimentações de estoque (MA70, MA71, MA68). */
  movimentoSaida: (osId: number) => `Peça utilizada na OS #${osId}`,
  movimentoEntrada: (osId: number) => `Peça devolvida da OS #${osId}`,
  /** OS de limpeza pelo QR do local (MA80), sem acento como o PHP grava. */
  tituloLimpeza: (local: string) => `Solicitacao de limpeza - ${local}`,
  descricaoLimpeza: 'Solicitacao de limpeza realizada via QR Code.',
  observacaoLocal: (local: string, setor: string | null) => `Local: ${local}${comSetor(setor)}`,
  historicoLimpeza: 'Solicitacao de limpeza via QR',
  detalheLocal: (local: string) => `Local: ${local}`,
  notificacaoLimpezaTitulo: 'Solicitacao de limpeza',
  notificacaoLimpezaMensagem: (local: string, setor: string | null, numero: string) =>
    `Local: ${local}${comSetor(setor)} (OS ${numero})`,
  /** Link gravado na notificação, no formato antigo (DM7). */
  linkDaOs: (osId: number) => `index.php?m=manutencao&page=service-orders&action=edit&id=${osId}`,
  /** Chamado de manutenção pelo QR do local (MA81). */
  historicoChamado: 'Criacao via QR Code',
  /** Assunto do e-mail do módulo (MA19). */
  assuntoEmail: (titulo: string) => `[Manutenção] ${titulo}`,
} as const;
