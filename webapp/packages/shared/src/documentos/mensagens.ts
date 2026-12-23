/**
 * Textos que a API devolve e a tela mostra (os avisos "flash" e as páginas de
 * erro do PHP). Os que vêm do PHP são cópia exata — o arquivo e a linha estão
 * nos requisitos de docs/porte-documentos.md; os marcados "novo" existem só no
 * app novo (divergências X registradas lá).
 */
import { UPLOAD_DOCUMENTOS } from './catalogo';

export const MENSAGENS_DOCUMENTOS = {
  // Acesso (index.php da raiz, M/index.php, Core\Perms)
  moduloDesativado: 'Módulo não encontrado ou desativado.',
  semAcessoAoModulo: 'Você não tem acesso a este módulo. Solicite ao administrador.',
  semPermissao: 'Você não tem permissão para esta ação. Solicite ao administrador.',
  paginaNaoEncontrada: 'Página não encontrada neste módulo.',
  erroInterno: 'Ocorreu um erro interno. Tente novamente ou contate o administrador.',
  csrfInvalido: 'Token CSRF inválido. Recarregue a página e tente novamente.',

  // Listas e CSV (controllers/documents.php, views/documents/*)
  listaControladosVazia: (comFoco: boolean) =>
    `Nenhum documento controlado encontrado${comFoco ? ' no setor em foco' : ''}.`,
  listaNaoControladosVazia: (comFoco: boolean) =>
    `Nenhum documento não controlado encontrado${comFoco ? ' no setor em foco' : ''}.`,
  erroExportar: 'Erro ao exportar.',

  // Formulário, validação e gravação
  documentoNaoEncontrado: 'Documento não encontrado.',
  tituloObrigatorio: 'Título é obrigatório.',
  categoriaObrigatoria: 'Categoria é obrigatória.',
  validadeObrigatoria: 'Data de validade é obrigatória para documentos controlados.',
  validadeInvalida: 'Data de validade inválida.',
  escrevaConteudo: 'Escreva o conteúdo do documento.',
  semLayoutAtivo:
    'Nenhum layout de documento ativo — cadastre um em Administração > Padronização > Layouts de documentos.',
  envieArquivoOuEscreva: 'Envie um arquivo ou escreva o documento no sistema.',
  envieArquivo: 'Envie o arquivo do documento.',
  erroSalvarArquivo: 'Erro ao salvar o arquivo.',
  documentoCadastrado: 'Documento cadastrado com sucesso!',
  erroSalvarDocumento: 'Erro ao salvar documento.',
  documentoAtualizado: (novaVersao: boolean) =>
    `Documento atualizado com sucesso!${novaVersao ? ' Nova versão registrada.' : ''}`,
  erroAtualizarDocumento: 'Erro ao atualizar documento.',

  // Arquivo (includes/security.php: validate_upload, stream_download)
  erroEnvioArquivo: (codigo: number | string) => `Erro no envio do arquivo (código ${codigo}).`,
  arquivoGrande: `Arquivo excede o tamanho máximo permitido (${UPLOAD_DOCUMENTOS.rotuloMaxArquivo}).`,
  extensaoNaoPermitida: (ext: string) => `Tipo de arquivo não permitido (${ext}).`,
  mimeNaoPermitido: (mime: string) => `Tipo MIME do arquivo não é permitido (${mime}).`,
  arquivoNaoEncontrado: 'Arquivo não encontrado.',
  arquivoNaoAcessivel: 'Arquivo não acessível.',
  versaoNaoEncontrada: 'Versão não encontrada.',

  // Papel (documents_print)
  versaoSemConteudo: 'Versão não encontrada ou sem conteúdo do editor.',
  arquivoEnviadoUseDownload: 'Este documento é um arquivo enviado — use o download.',
  nenhumLayoutCadastrado:
    'Nenhum layout de documento cadastrado — crie um em Administração > Padronização > Layouts de documentos.',

  // Fluxo, ciência, revisão e exclusão
  naoControladoSemFluxo: 'Documentos não controlados não possuem fluxo de aprovação/revisão.',
  enviadoParaRevisao: 'Documento enviado para revisão.',
  erroEnviarRevisao: 'Erro ao enviar para revisão.',
  documentoAprovado: 'Documento aprovado.',
  erroAprovar: 'Erro ao aprovar.',
  devolvidoRascunho: 'Documento devolvido para rascunho.',
  erroRejeitar: 'Erro ao rejeitar.',
  cienciaRegistrada: 'Ciência registrada.',
  erroCiencia: 'Erro ao registrar ciência.',
  revisaoRegistrada: (meses: number) => `Revisão registrada. Próxima em ${meses} meses.`,
  erroRevisao: 'Erro ao registrar revisão.',
  documentoRemovido: 'Documento removido com sucesso.',
  erroRemoverDocumento: 'Erro ao remover documento.',

  // Setor em foco (dashboard_switch_sector)
  setorNaoEncontradoOuInativo: 'Setor não encontrado ou inativo.',

  // Configuração (controllers/admin.php, core/controllers/admin.php, admin_panel.php)
  semPermissaoConfigurarModulo: 'Você não tem permissão para configurar este módulo.',
  semPermissaoConfiguracao: 'Você não tem permissão para esta configuração.',
  abaDesconhecida: 'Aba de configuração desconhecida.',
  semPainel: 'Este módulo não possui painel de configuração.',
  nomeSetorObrigatorio: 'Nome do setor é obrigatório.',
  setorCriado: 'Setor criado com sucesso!',
  erroCriarSetor: 'Erro ao criar setor.',
  dadosInvalidos: 'Dados inválidos.',
  setorAtualizado: 'Setor atualizado.',
  erroAtualizarSetor: 'Erro ao atualizar setor.',
  setorNaoEncontrado: 'Setor não encontrado.',
  setorRemovido: 'Setor removido.',
  erroRemoverSetor: 'Erro ao remover setor.',
  usuariosDoSetorAtualizados: (incluidos: number, removidos: number) =>
    `Usuários do setor atualizados (${incluidos} incluído(s), ${removidos} removido(s)).`,
  erroGravarUsuariosDoSetor: 'Erro ao gravar os usuários do setor.',
  nomeCategoriaObrigatorio: 'Nome da categoria é obrigatório.',
  categoriaCriada: 'Categoria criada com sucesso!',
  erroCriarCategoria: 'Erro ao criar categoria (nome duplicado?).',
  categoriaAtualizada: 'Categoria atualizada.',
  erroAtualizarCategoria: 'Erro ao atualizar categoria.',
  categoriaRemovida: 'Categoria removida.',
  erroRemoverCategoria: 'Erro ao remover categoria.',

  // Notificações (controllers/notifications.php)
  notificacoesTodasLidas: 'Todas as notificações foram marcadas como lidas.',
  erroAtualizarNotificacoes: 'Erro ao atualizar notificações.',
  notificacoesVazia: 'Nenhuma notificação encontrada.',

  // Confirmações (data-confirm das telas)
  confirmarRemoverDocumento: 'Remover este documento?',
  confirmarRemoverSetor:
    'Remover este setor? Documentos e indicadores vinculados ficam sem setor (institucionais, visíveis a todos) e os usuários perdem o vínculo.',
  confirmarRemoverCategoria: 'Remover esta categoria? Documentos existentes mantêm o nome da categoria.',
  confirmarRemoverNotificacao: 'Remover esta notificação?',

  // Novo: limites que no PHP terminavam em "Erro ao salvar documento." (X6, X7, X14)
  campoLongo: (campo: string, max: number) => `O campo "${campo}" pode ter no máximo ${max} caracteres.`,
  campoGrande: (campo: string) => `O campo "${campo}" passa do tamanho máximo.`,
  pedidoGrande: `O envio passa do limite de ${UPLOAD_DOCUMENTOS.rotuloMaxPedido}.`,
  enviosDemais: 'Há envios demais em andamento. Tente de novo em instantes.',
  downloadsDemais: 'Há downloads demais em andamento. Tente de novo em instantes.',
  /** carga-01: exportações CSV em andamento acima do teto (por pessoa ou no processo). */
  exportacoesDemais: 'Há exportações demais em andamento. Tente de novo em instantes.',
  /** carga-02: gravação com texto grande (editor ou capa) sem vaga para sanitizar. */
  gravacoesGrandesDemais: 'Muitos documentos grandes sendo gravados agora. Tente de novo em alguns segundos.',
  /** seg-01: rota que audita pedida como subrecurso de outra página (<img>, CSS, script...). */
  subrecursoRecusado: 'Este endereço só abre pela tela do sistema.',
} as const;

/**
 * Avisos das rotas que o navegador abre direto (download): o PHP redireciona
 * com um aviso; o app novo responde 303 para a tela com ?aviso=<código>, e a
 * tela mostra o texto daqui — nunca um texto vindo da URL.
 */
export const AVISOS_POR_CODIGO = {
  'documento-nao-encontrado': MENSAGENS_DOCUMENTOS.documentoNaoEncontrado,
  'arquivo-nao-encontrado': MENSAGENS_DOCUMENTOS.arquivoNaoEncontrado,
  'versao-nao-encontrada': MENSAGENS_DOCUMENTOS.versaoNaoEncontrada,
  'versao-sem-conteudo': MENSAGENS_DOCUMENTOS.versaoSemConteudo,
  'arquivo-enviado': MENSAGENS_DOCUMENTOS.arquivoEnviadoUseDownload,
  /** web-02: o "Baixar" (link) no teto de downloads da pessoa (X14). */
  'downloads-demais': MENSAGENS_DOCUMENTOS.downloadsDemais,
  /** Parte 2 (XI26): o CSV de um indicador que não existe (ou saiu do escopo) volta à lista com o aviso. */
  'indicador-nao-encontrado': 'Indicador não encontrado.',
  /** Parte 2 (carga1-01): o CSV passaria do teto de bytes da exportação; volta à visualização com o aviso. */
  'exportacao-grande':
    'A exportação deste indicador passa do limite de tamanho (observações longas ou variáveis demais).',
  /** Parte 2 (web2-01): o CSV no teto de exportações (da pessoa ou do processo) volta à visualização. */
  'exportacoes-demais': MENSAGENS_DOCUMENTOS.exportacoesDemais,
  /** Parte 2 (web2-01): o CSV sem a permissão de exportar (tirada depois de abrir a tela). */
  'sem-permissao': MENSAGENS_DOCUMENTOS.semPermissao,
} as const;
export type CodigoAviso = keyof typeof AVISOS_POR_CODIGO;
