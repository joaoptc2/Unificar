/**
 * Textos da Aparência que chegam à tela, exatos como o PHP os escreve
 * (core/controllers/admin_appearance.php, core/src/Branding.php,
 * core/src/Themes.php, core/controllers/auth.php), mais os novos das
 * divergências (docs/porte-aparencia.md §2, §5).
 */

/** "X,X" com uma casa e vírgula (number_format($n, 1, ',', '.')). */
export function umaCasaComVirgula(n: number): string {
  const [inteira = '0', fracao = '0'] = (Math.round(n * 10) / 10).toFixed(1).split('.');
  return `${inteira.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fracao}`;
}

export const MENSAGENS_APARENCIA = {
  // Gravação (AP39)
  salva: 'Aparência salva.',
  salvaMas: (avisos: readonly string[]) => `Aparência salva, mas: ${avisos.join(' ')}`,
  semAlteracoes: 'Identidade visual salva sem alterações',
  cssCortado: (caracteres: number) =>
    `o CSS tem ${umaCasaComVirgula(caracteres / 1024)} KB e o limite é 16 KB — só os primeiros 16 KB foram gravados.`,
  cssRecusado:
    'o CSS foi recusado inteiro pelo filtro de segurança (texto construído para escapar do filtro, como @import aninhado).',
  cssAlterado:
    'o filtro de segurança alterou o CSS (remove @import, endereço externo e script, e desfaz escapes com barra invertida, como \\: ou \\" — um seletor ou um texto escrito assim pode ter mudado de sentido). Confira o texto gravado abaixo.',
  avisoDeImagem: (rotulo: string, erro: string) => `${rotulo}: ${erro}`,
  // Tetos novos do app (XA14): o PHP derrubava só o pedido (Data too long).
  cssGrandeParaOBanco:
    'O CSS filtrado passa do tamanho que o banco guarda (64 KB). Reduza o texto e salve de novo; nada foi gravado.',
  muralGrandeParaOBanco:
    'O mural filtrado passa do tamanho que o banco guarda (64 KB). Reduza o texto e salve de novo; nada foi gravado.',
  // Revisão 1 (fid1-01): acima do teto do pedido, nada é gravado e a tela diz por quê.
  formularioGrande: (limite: string) =>
    `O formulário passa do limite de envio (${limite}): reduza o CSS ou o mural e salve de novo; nada foi gravado.`,
  // Revisão 1 (seg1-03): a CSP do app só deixa carregar imagem das pastas do portal.
  muralImagemDeFora:
    'o mural tem imagem de outro endereço, que não aparece no portal (por segurança e pela LGPD, só aparecem imagens enviadas ao próprio portal).',
  // Revisão 1 (web1-01): cor fora do formato no pedido (a tela já não envia).
  corInvalida: (rotulo: string) => `${rotulo}: cor inválida, mantida a anterior.`,

  // Imagens (AP43)
  imagemCampoDesconhecido: 'Campo de imagem desconhecido.',
  imagemAcimaDoEnvio: (limite: string) => `Imagem maior que o limite de envio (${limite}).`,
  imagemInterrompida: 'O envio foi interrompido; tente novamente.',
  imagemFalhou: 'Falha no envio da imagem.',
  imagemGrande: 'Imagem maior que 2 MB.',
  imagemFormato: 'Formato não aceito: envie PNG, JPG, GIF, WEBP ou SVG.',
  imagemFormatoFavicon: 'Formato não aceito: envie PNG, JPG, GIF, WEBP ou SVG/ICO.',
  svgRecusado: 'SVG inválido ou com conteúdo não permitido.',
  pastaImagens: 'Não foi possível criar a pasta de imagens.',
  gravarImagem: 'Não foi possível gravar a imagem.',
  falhaNoEnvio: 'falha no envio.',
  // A tela grava a imagem na hora (XA20): no PHP ela ia junto com "Salvar".
  imagemGravada: (rotulo: string) => `${rotulo}: imagem gravada.`,
  imagemRemovida: (rotulo: string) => `${rotulo}: imagem removida.`,
  confirmarRemoverImagem: (rotulo: string) => `Remover agora a imagem "${rotulo}"?`,

  // Restaurar e importar (AP57, AP59)
  restaurada: 'Identidade visual restaurada para o padrão.',
  restauradaAuditoria: 'Identidade visual restaurada',
  confirmarRestaurar: 'Restaurar a identidade visual padrão?',
  importado: 'Tema importado. As imagens (logotipo, favicon) continuam as desta instalação.',
  importadoAuditoria: 'Tema importado de arquivo',
  importarSemArquivo: 'Nenhum arquivo de tema recebido.',
  importarInvalido: 'Arquivo de tema inválido.',
  importarNaoJson: 'O arquivo não é um tema válido (JSON esperado).',

  // Temas (AP50–AP54)
  temaSalvo: 'Tema salvo. Ele guarda todos os valores de aparência que estão valendo agora.',
  temaNaoSalvo: 'Não foi possível salvar o tema.',
  temaAplicado: 'Tema aplicado. A aparência anterior ficou guardada em "Desfazer".',
  temaNaoAplicado: 'Não foi possível aplicar o tema.',
  temaNaoEncontrado: 'Tema não encontrado.',
  temaVazio: 'O tema está vazio ou corrompido.',
  temaExcluido: 'Tema excluído. A aparência em uso não mudou.',
  temaRetornoDescricao: 'Gerado automaticamente para permitir desfazer.',
  temaProntoDescricao: (chave: string) => `Tema pronto do sistema (${chave})`,
  confirmarAplicar: (nome: string) =>
    `Aplicar o tema '${nome}'? A aparência atual será guardada para desfazer.`,
  confirmarExcluir: (nome: string) => `Excluir o tema '${nome}'? A aparência em uso não muda.`,
  confirmarVoltar: 'Voltar para esta aparência?',
  nenhumTema: 'Nenhum tema salvo ainda.',
  desfazer: (n: number) => `Desfazer — ${n} estado(s) guardado(s) automaticamente`,

  // Unidade (AP61; XA12)
  unidadeSalva: 'Identidade da unidade salva. O que ficou em branco herda do portal.',
  unidadeInvalida: 'Unidade inválida.',

  // Avisos de contraste (AP36): a razão com ponto (%.1f do sprintf).
  contrasteQuaseSome: (rotulo: string, razao: number) =>
    `${rotulo} quase some no fundo escolhido (contraste ${razao.toFixed(1)}:1; o mínimo legível é 4,5:1).`,
  contrasteNoLimite: (rotulo: string, razao: number) =>
    `${rotulo} está no limite da legibilidade (contraste ${razao.toFixed(1)}:1).`,
  contrasteRotuloMenu: 'O texto do menu lateral',
  contrasteRotuloPrimaria: 'A cor primária sobre o fundo da área de trabalho',
  contrasteSemAviso:
    'O sistema calcula sozinho os tons de foco e a cor do texto sobre cada fundo, então o contraste continua legível mesmo com cores claras.',
  cssFiltradoAoServir:
    'O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual: as páginas já recebem a versão filtrada (sem @import, endereço externo, image-set() ou escapes com barra invertida). Confira o texto e salve a aparência para gravar a versão filtrada.',

  // Selo de contraste (contrast.js:77-81)
  seloOk: 'Contraste suficiente para texto normal (WCAG AA exige 4,5:1).',
  seloAviso:
    'Passa só em texto grande (≥ 24px, ou 19px em negrito). Para texto normal, a WCAG AA exige 4,5:1.',
  seloErro: 'Combinação ilegível: a WCAG AA exige 4,5:1 para texto normal e 3:1 para texto grande.',

  // Página inicial (AP26–AP30)
  saudacaoPadrao: (primeiro: string) => `Olá, ${primeiro} 👋`,
  linhaDeApoioPadrao: 'Escolha um módulo para começar.',
  semModulos:
    'Você ainda não tem acesso a nenhum módulo. Solicite a liberação ao administrador da plataforma.',
  moodleDescricao: 'Plataforma de ensino a distância.',
  moodleRotuloPadrao: 'Moodle',

  // Tema e menu (AP20, AP21)
  temaAlternar: 'Tema claro/escuro',
  temaParaClaro: 'Mudar para tema claro',
  temaParaEscuro: 'Mudar para tema escuro',
  menuRecolher: 'Recolher menu',
  menuExpandir: 'Expandir menu',
} as const;
