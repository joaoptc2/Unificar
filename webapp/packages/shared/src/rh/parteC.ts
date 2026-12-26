/**
 * Catálogos da parte (c) do RH (docs/porte-rh-parte-c.md): as páginas do
 * roteador desta parte, a aba da Administração, os tipos de download, os
 * passos da rotina, os ENUMs com os rótulos das telas e os limites. Valores
 * copiados do PHP; a origem de cada um está na especificação (RHC1–RHC85).
 *
 * Arquivo próprio para não tocar o catalogo.ts da parte (a), que a parte (b)
 * muda ao mesmo tempo: o encaixe nos catálogos comuns é da etapa de
 * construção (§12 da especificação).
 */
import type { PaginaRh, TipoDownload } from './catalogo';

/** Páginas do mapa do roteador (ROTAS_RH) que esta parte porta (RHC1). */
export const PAGINAS_PARTE_C = [
  'birthdays',
  'recruitment',
  'talent_pool',
  'public_recruitment',
  'privacy',
  'onboarding',
  'announcements',
  'surveys',
  'complaints',
  'complaint_track',
] as const satisfies readonly PaginaRh[];

/** Rotas sem login (module.php:413-415, RHC2): as duas públicas e a do canal (sem rastro). */
export const PAGINAS_PUBLICAS_PARTE_C = [
  'public_recruitment',
  'privacy',
] as const satisfies readonly PaginaRh[];
export const PAGINAS_SEM_RASTRO_PARTE_C = ['complaint_track'] as const satisfies readonly PaginaRh[];

/** Aba "Aniversariantes (A4)" da Administração (module.php:408; admin_panel.php:39,49-57; RHC5). */
export const ABA_ADMIN_ANIVERSARIANTES = {
  birthdays: {
    rotulo: 'Aniversariantes (A4)',
    icone: 'bi-gift',
    perm: 'birthdays.configure',
    acoes: ['configure', 'save_config', 'preview', 'to_advanced', 'reset_visual'],
  },
} as const;

/** Tipos de download desta parte (DownloadController.php:77-115; RHC6). */
export const TIPOS_DOWNLOAD_PARTE_C = [
  'announcement',
  'resume',
  'complaint',
] as const satisfies readonly TipoDownload[];

/**
 * Passos da `rh-rotina` desta parte, nesta ordem e antes dos da parte (b)
 * (§3.6): `canal` (notificações da comissão da hora encerrada, DR219) e
 * `aniversarios` (o check_birthdays.php, RHC82).
 */
export const PASSOS_ROTINA_PARTE_C = ['canal', 'aniversarios'] as const;
export type PassoRotinaParteC = (typeof PASSOS_ROTINA_PARTE_C)[number];

/** Itens do menu desta parte, nas posições do manifesto (module.php:372-392; RHC3). */
export const MENU_PARTE_C = [
  { rotulo: 'Aniversariantes', perm: 'birthdays.view', icone: 'bi-gift', pagina: 'birthdays' },
  { rotulo: 'Processos Seletivos', perm: 'recruitment.view', icone: 'bi-briefcase', pagina: 'recruitment' },
  { rotulo: 'Banco de Talentos', perm: 'talent_pool.view', icone: 'bi-star', pagina: 'talent_pool' },
  { rotulo: 'Comunicados', perm: 'announcements.view', icone: 'bi-megaphone', pagina: 'announcements' },
  { rotulo: 'Pesquisas', perm: 'surveys.view', icone: 'bi-clipboard-data', pagina: 'surveys' },
  { rotulo: 'Onboarding', perm: 'onboarding.view', icone: 'bi-list-check', pagina: 'onboarding' },
  { rotulo: 'Denúncias', perm: 'complaints.view', icone: 'bi-shield-exclamation', pagina: 'complaints' },
] as const;

// ── ENUMs com os rótulos das telas ─────────────────────────────────────────

/** Categorias da denúncia, na ordem (Complaint.php:15-41; RHC9). */
export const ROTULOS_CATEGORIA_DENUNCIA = {
  assedio_moral: 'Assédio moral',
  assedio_sexual: 'Assédio sexual',
  discriminacao: 'Discriminação',
  fraude: 'Fraude / desvio / corrupção',
  seguranca: 'Segurança do paciente / do trabalho',
  conduta: 'Conduta antiética / conflito de interesses',
  outro: 'Outro',
} as const;
export const CATEGORIAS_DENUNCIA = Object.keys(
  ROTULOS_CATEGORIA_DENUNCIA,
) as (keyof typeof ROTULOS_CATEGORIA_DENUNCIA)[];
export type CategoriaDenuncia = keyof typeof ROTULOS_CATEGORIA_DENUNCIA;

/** Situações da denúncia (RHC9); a ordem é também a da lista da comissão (RHC17). */
export const ROTULOS_SITUACAO_DENUNCIA = {
  nova: 'Nova',
  em_apuracao: 'Em apuração',
  concluida: 'Concluída',
  arquivada: 'Arquivada',
} as const;
export const SITUACOES_DENUNCIA = ['nova', 'em_apuracao', 'concluida', 'arquivada'] as const;
export type SituacaoDenuncia = (typeof SITUACOES_DENUNCIA)[number];
/** Encerrada: não aceita mensagens (RHC20, RHC23). */
export const SITUACOES_DENUNCIA_ENCERRADA = [
  'concluida',
  'arquivada',
] as const satisfies readonly SituacaoDenuncia[];

/** Tipos de comunicado (Announcement.php:13; RHC26). */
export const ROTULOS_TIPO_COMUNICADO = {
  informativo: 'Informativo',
  urgente: 'Urgente',
  celebracao: 'Celebração',
} as const;
export const TIPOS_COMUNICADO = ['informativo', 'urgente', 'celebracao'] as const;
export type TipoComunicado = (typeof TIPOS_COMUNICADO)[number];

/** Tipos de pesquisa (Survey.php:24-35; RHC38). */
export const ROTULOS_TIPO_PESQUISA = {
  clima: 'Clima',
  enps: 'eNPS',
  pulse: 'Pulse',
  custom: 'Personalizada',
} as const;
export const TIPOS_PESQUISA = ['clima', 'enps', 'pulse', 'custom'] as const;
export type TipoPesquisa = (typeof TIPOS_PESQUISA)[number];

/** Situações da pesquisa (RHC40); a lista ordena ativa, rascunho, encerrada (RHC39). */
export const ROTULOS_SITUACAO_PESQUISA = {
  rascunho: 'Rascunho',
  ativa: 'Ativa (publicar)',
  encerrada: 'Encerrada',
} as const;
export const SITUACOES_PESQUISA = ['rascunho', 'ativa', 'encerrada'] as const;
export type SituacaoPesquisa = (typeof SITUACOES_PESQUISA)[number];

/** Situação da vaga (RHC56). */
export const ROTULOS_SITUACAO_VAGA = { aberta: 'Aberta', fechada: 'Fechada' } as const;
export const SITUACOES_VAGA = ['aberta', 'fechada'] as const;
export type SituacaoVaga = (typeof SITUACOES_VAGA)[number];

/** Situação do candidato (rh_candidates.status; RHC64: primeira letra maiúscula e `_` como espaço). */
export const SITUACOES_CANDIDATO = [
  'inscrito',
  'em_andamento',
  'aprovado',
  'reprovado',
  'banco_talentos',
] as const;
export type SituacaoCandidato = (typeof SITUACOES_CANDIDATO)[number];

/** Resultado da avaliação por etapa (rh_candidate_progress.status; RHC58). */
export const SITUACOES_PROGRESSO_CANDIDATO = ['pendente', 'aprovado', 'reprovado'] as const;
export type SituacaoProgressoCandidato = (typeof SITUACOES_PROGRESSO_CANDIDATO)[number];

/** Etapas criadas com cada vaga, na ordem 1..5 (RecruitmentController.php:78; RHC54). */
export const ETAPAS_PADRAO_VAGA = [
  'Triagem',
  'Entrevista RH',
  'Teste Prático',
  'Entrevista Final',
  'Contratação',
] as const;

/** Tipos do modelo de checklist (RHC73). */
export const ROTULOS_TIPO_ONBOARDING = { onboarding: 'Onboarding', offboarding: 'Offboarding' } as const;
export const TIPOS_ONBOARDING = ['onboarding', 'offboarding'] as const;
export type TipoOnboarding = (typeof TIPOS_ONBOARDING)[number];

/** Meses por extenso (BirthdayPoster::MONTHS; o índice 0 é vazio, como no PHP). */
export const MESES_RH = [
  '',
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

/**
 * Limites desta parte: os do PHP e os tetos explícitos do app (o que no PHP
 * só derrubava o pedido vira teto com mensagem).
 */
export const LIMITES_RH_PARTE_C = {
  // Canal (RHC11, RHC12, RHC17–RHC23)
  caracteresAssuntoDenuncia: 200,
  caracteresRelatoDenuncia: 20_000,
  caracteresMinimoRelato: 20,
  caracteresEnvolvidos: 300,
  caracteresLocal: 200,
  caracteresContato: 200,
  caracteresNotasInternas: 10_000,
  caracteresConclusao: 5_000,
  caracteresMensagemDenuncia: 5_000,
  denunciasNaLista: 300,
  tentativasProtocolo: 5,
  /** O anexo da denúncia: o envio do RH (5 MB) com as extensões do perfil do RH. */
  bytesAnexoDenuncia: 5 * 1024 * 1024,
  // Comunicados (RHC28, RHC29, RHC31, RHC37)
  caracteresTituloComunicado: 200,
  caracteresResumoComunicado: 300,
  caracteresNomeAnexo: 255,
  caracteresTrechoLista: 300,
  caracteresMensagemNotificacao: 160,
  caracteresPreheader: 140,
  extensoesCapa: ['jpg', 'jpeg', 'png'] as const,
  /**
   * Teto do corpo no e-mail do comunicado e da pesquisa (revisão 2, carga2-02):
   * sem as imagens embutidas, acima disto vai só o aviso com o botão do portal.
   */
  bytesCorpoEmail: 24 * 1024,
  // Pesquisas (RHC40, RHC41, RHC49, RHC50)
  caracteresTituloPesquisa: 200,
  caracteresPergunta: 1_000,
  caracteresApoio: 255,
  caracteresOpcao: 200,
  caracteresRotuloEscala: 60,
  caracteresRespostaTexto: 4_000,
  caracteresPerguntaNoErro: 60,
  opcoesMinimas: 2,
  amplitudeMaximaEscala: 100,
  avaliacaoMinima: 1,
  avaliacaoMaxima: 5,
  /** Ids da resposta anônima sorteados em 1..2^40; o contador da tabela fica em 2^41 (U4). */
  idAnonimoMaximo: 2 ** 40,
  contadorMinimoRespostas: 2 ** 41,
  sorteiosIdAnonimo: 5,
  // Recrutamento (RHC54, RHC62, RHC66)
  caracteresTituloVaga: 200,
  caracteresNomeCandidato: 200,
  caracteresEmailCandidato: 200,
  caracteresExperiencia: 5_000,
  caracteresTokenCandidato: 64,
  candidatosPorPagina: 20,
  extensoesCurriculo: ['pdf', 'doc', 'docx'] as const,
  // Onboarding (RHC73)
  caracteresNomeModelo: 200,
  caracteresTituloItem: 200,
  caracteresPapelResponsavel: 50,
} as const;
