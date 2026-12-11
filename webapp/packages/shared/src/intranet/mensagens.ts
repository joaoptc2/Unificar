/**
 * Textos que a API devolve e a tela mostra (o equivalente às mensagens flash
 * e às páginas de erro do PHP). Os que vêm do PHP são cópia exata — o arquivo
 * e a linha de origem estão em docs/piloto-intranet.md; os marcados "novo"
 * existem só no app novo (divergências registradas ou o PDF do servidor).
 */

/** 600000 → "600 mil"; 1500 → "1.500". */
function milhares(n: number): string {
  if (n >= 1000 && n % 1000 === 0) return `${milhares(n / 1000)} mil`;
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export const MENSAGENS_INTRANET = {
  // Lista e exclusão (modules/intranet/pages/documents.php)
  documentoExcluido: 'Documento excluído.',
  listaVazia: 'Nenhum documento. Crie o primeiro em "Novo documento".',
  confirmarExclusao: 'Excluir o documento e todo o histórico?',

  // Editor (modules/intranet/pages/editor.php)
  documentoNaoEncontrado: 'Documento não encontrado.',
  informeTitulo: 'Informe o título do documento.',
  semLayoutAtivo: 'Nenhum layout de documento ativo — cadastre um em Administração > Layouts de documentos.',
  documentoCriado: 'Documento criado (v1).',
  salvoSemAlteracoes: 'Documento salvo (sem alterações de conteúdo).',
  salvoComVersao: (versao: number) => `Documento salvo — versão v${versao} registrada.`,
  notaCriacao: 'Criação do documento',
  copiaSoPublicada: 'A cópia pública só abre quando o status é "Publicado".',
  semPermissaoPublicar: 'Você não tem a permissão "Publicar / tornar público".',

  // Histórico (modules/intranet/pages/history.php)
  notaRestauracao: (versao: number) => `Restauração da versão v${versao}`,
  versaoRestaurada: (versao: number, nova: number) => `Versão v${versao} restaurada como v${nova}.`,
  confirmarRestauracao: (versao: number) =>
    `Restaurar a versão v${versao}? O conteúdo atual será preservado no histórico.`,

  // Visualização, impressão e cópia pública (modules/intranet/pages/render.php)
  nenhumLayoutCadastrado: 'Nenhum layout cadastrado — crie um em Administração > Layouts de documentos.',
  layoutNaoEncontrado: 'Layout não encontrado.',
  copiaIndisponivelTitulo: 'Documento não disponível',
  copiaIndisponivelTexto: 'O link é inválido ou o documento não está mais público.',

  // Núcleo (index.php, modules/intranet/index.php, Core\Perms)
  paginaNaoEncontrada: 'Página não encontrada na Intranet.',
  semAcessoAoModulo: 'Você não tem acesso a este módulo. Solicite ao administrador.',
  moduloDesativado: 'Módulo não encontrado ou desativado.',

  // Novo: limites que no PHP terminavam em erro 500 do banco (modo estrito)
  tituloLongo: 'O título pode ter no máximo 200 caracteres.',
  notaLonga: 'O registro da edição pode ter no máximo 255 caracteres.',
  conteudoGrande: 'O conteúdo do documento passa do tamanho máximo de 16 MB.',
  capaGrande: 'O conteúdo da capa passa do tamanho máximo de 16 MB.',
  /**
   * Novo (divergência D27, seg-08): HTML com nós demais (elementos, textos e
   * atributos) — no PHP, erro 500 de memória; aqui, 422 antes de a árvore
   * passar do teto.
   */
  conteudoDenso: (teto: number) =>
    `O conteúdo do documento tem marcação demais (mais de ${milhares(teto)} elementos, textos e atributos). ` +
    'Divida-o em documentos menores.',
  capaDensa: (teto: number) =>
    `O conteúdo da capa tem marcação demais (mais de ${milhares(teto)} elementos, textos e atributos).`,
  documentoDenso: (teto: number) =>
    `O documento tem marcação demais (mais de ${milhares(teto)} elementos, textos e atributos) ` +
    'e não pode ser aberto aqui.',
  /** D10 (fid-04): fonte ou tamanho da lista do layout maiores que a coluna (no PHP, erro 500). */
  fonteLonga:
    'O nome da fonte escolhida passa de 80 caracteres e não cabe no documento. Escolha outra fonte.',
  tamanhoLongo:
    'O tamanho de fonte escolhido passa de 10 caracteres e não cabe no documento. Escolha outro tamanho.',

  // Novo: PDF gerado no servidor
  pdfOcupado: 'O gerador de PDF está ocupado. Tente novamente em instantes.',
  pdfDemorou: 'O PDF demorou demais para ser gerado. Use "Salvar em PDF / Imprimir".',
  pdfImagensGrandes:
    'O documento tem imagens grandes demais para gerar o PDF no servidor. Use "Salvar em PDF / Imprimir".',
  pdfGrandeDemais: 'O PDF ficou grande demais para ser gerado no servidor. Use "Salvar em PDF / Imprimir".',
  pdfIndisponivel: 'Não foi possível gerar o PDF agora. Use "Salvar em PDF / Imprimir".',
  /** Novo: documento grande com as vagas (ou o teto da pessoa) tomadas — 503 com Retry-After. */
  documentoOcupado: 'Muitos documentos grandes sendo abertos agora. Tente de novo em alguns segundos.',
  /**
   * Novo (v3-carga_pdf-01/03): o papel da tela, medido antes de montar (texto,
   * capa e as partes do layout com as variáveis trocadas), passa de
   * PAPEL_MAX_MB — 422, antes de montar. No PHP, erro 500 de memória.
   */
  papelGrandeDemais:
    'Este documento ficou grande demais para ser aberto aqui (texto, capa, imagens e layout somados). ' +
    'Reduza as imagens ou divida o documento.',
} as const;

/** "52,5" — milímetros com vírgula, até uma casa. */
function formatarMm(mm: number): string {
  return (Math.round(mm * 10) / 10).toString().replace('.', ',');
}

export const MENSAGENS_LAYOUTS = {
  // core/controllers/admin_layouts.php
  semPermissao: 'Você não tem permissão para gerenciar layouts de documentos.',
  informeNome: 'Informe o nome do layout.',
  salvo: 'Layout salvo.',
  /** A gravação filtrou o CSS adicional (o texto gravado não é o digitado). Aviso, não sucesso. */
  salvoComCssFiltrado:
    'Layout salvo, mas o filtro de segurança alterou o CSS adicional (endereços externos, @import, expression, "<"…).',
  excluido: 'Layout excluído.',
  desativadoEmUso: 'Layout em uso por documentos — foi desativado em vez de excluído.',
  naoEncontrado: 'Layout não encontrado.',
  listaVazia: 'Nenhum layout cadastrado.',
  confirmarExclusao: 'Excluir este layout?',
  /** campoPhp: logo | background | cover_background; tipos: "PNG/JPG/WEBP" ou "PNG/JPG". */
  imagemInvalida: (campoPhp: string, tipos: string) => `Imagem inválida em "${campoPhp}": envie ${tipos}.`,
  imagemGrande: (campoPhp: string, megabytes: number) =>
    `Imagem "${campoPhp}" excede o tamanho máximo de ${megabytes} MB.`,
  falhaAoSalvarImagem: 'Falha ao salvar a imagem.',
  /**
   * Novo (fid-08): cabeçalho, rodapé ou modelo de capa maior que a coluna
   * (MEDIUMTEXT, 16 MB em bytes UTF-8) — no PHP, erro 500 do banco.
   */
  htmlGrande: (campo: string) => `O ${campo} passa do tamanho máximo de 16 MB.`,
  /**
   * Novo (§21.6, sondas ao vivo): cabeçalho, rodapé, modelo de capa e CSS
   * somados passam do max_allowed_packet do banco (16 MB no MariaDB local, 64
   * MB no VPS) — a gravação inteira vai num pacote só. Antes, conexão
   * derrubada, rollback falho e erro 500 (no PHP, também 500).
   */
  layoutGrandeParaOBanco: (megabytes: number) =>
    `O cabeçalho, o rodapé, o modelo de capa e o CSS somados passam do limite de ${megabytes} MB que o banco de dados aceita numa gravação. Diminua as imagens embutidas (ou use o logo e os fundos do layout).`,
  /** Novo (D27, seg-08): cabeçalho, rodapé ou modelo de capa com nós demais. */
  htmlDenso: (campo: string, teto: number) =>
    `O ${campo} tem marcação demais (mais de ${milhares(teto)} elementos, textos e atributos).`,
  /**
   * Novo (divergência D26): as margens e as alturas do cabeçalho e do rodapé
   * deixam menos que os 40 mm de corpo que o papel supõe. Desde a correção do
   * pdf-05 (nos dois lados), uma faixa acima de ¼ da página vai para o padding
   * clonado da célula e o texto não fica mais sob o cabeçalho; só neste layout
   * degenerado o papel fica como antes — e a capa também (a mesma conta, R68):
   * o texto da capa começa na margem, por baixo do cabeçalho. Aviso na
   * gravação e no formulário.
   */
  faixaGrandeDemais: (corpoMm: number) =>
    `As margens e as alturas do cabeçalho e do rodapé deixam só ${formatarMm(Math.max(0, corpoMm))} mm ` +
    `para o texto em cada folha (o mínimo é 40 mm): da 2ª folha em diante, o texto pode ficar por cima ` +
    `do cabeçalho ou por baixo do rodapé e, numa capa com este layout, o texto da capa fica por baixo ` +
    `do cabeçalho. Diminua as margens ou as alturas do cabeçalho e do rodapé.`,
  // Novo: aviso no formulário quando o CSS adicional tem trechos que o renderizador descarta
  cssSeraFiltrado:
    'O CSS adicional tem trechos que não são aplicados por segurança (endereços externos, @import, expression…).',
} as const;
