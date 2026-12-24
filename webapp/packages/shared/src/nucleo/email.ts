/**
 * Constantes e formas do e-mail do núcleo: configuração (NC17–NC19), envio
 * (NC20–NC22), casca (NC27–NC28) e fila (NC30–NC33) de docs/porte-nucleo.md.
 * Os serviços (apps/api/src/nucleo/email/) e as telas da etapa 3 leem daqui;
 * nenhum destes valores é segredo.
 */
import { z } from 'zod';
import { DataHoraBanco } from './comum';

/** Códigos de falha do Mailer (N/Mailer.php:30-45) e o da restauração (NC21). */
export const CODIGOS_ERRO_EMAIL = [
  'DESABILITADO',
  'SEM_SERVIDOR',
  'ENDERECO_INVALIDO',
  'DNS',
  'CONEXAO',
  'TEMPO_ESGOTADO',
  'SAUDACAO',
  'EHLO',
  'STARTTLS',
  'TLS',
  'AUTENTICACAO',
  'AUTENTICACAO_NAO_SUPORTADA',
  'REMETENTE_RECUSADO',
  'DESTINATARIO_RECUSADO',
  'MENSAGEM_RECUSADA',
  'FUNCAO_MAIL',
  'RESTAURACAO',
  /**
   * novo (carga2-01): a tarefa caiu três vezes com a mensagem em voo (OOM,
   * kill, prazo da unit). A tentativa conta na hora de reivindicar a linha;
   * na 3ª queda a linha vira failed com este código, e a fila anda.
   */
  'INTERROMPIDO',
  // A mensagem de redefinição de senha cujo pedido venceu, foi usado ou cujo
  // token não abre com a APP_KEY: não sai (seg1-02 da revisão da etapa 3).
  'REDEFINICAO_VENCIDA',
] as const;
export const CodigoErroEmail = z.enum(CODIGOS_ERRO_EMAIL);
export type CodigoErroEmail = z.infer<typeof CodigoErroEmail>;

/**
 * Falhas de configuração: a mensagem fica "retida" (pending com error_code),
 * sem gastar tentativa, até alguém consertar a configuração (NC31 passo 7).
 */
export const CODIGOS_RETIDA: readonly CodigoErroEmail[] = [
  'DESABILITADO',
  'SEM_SERVIDOR',
  'AUTENTICACAO',
  'AUTENTICACAO_NAO_SUPORTADA',
  'DNS',
  'FUNCAO_MAIL',
];

/** Campos de mail.<campo> e os padrões de fábrica (N/MailConfig.php:30-42). */
export const PADROES_CONFIG_EMAIL = {
  enabled: '0',
  host: '',
  port: '587',
  encryption: 'tls',
  user: '',
  from: '',
  from_name: '',
  reply_to: '',
  ehlo: '',
  timeout: '15',
  fallback_mail: 'auto',
} as const;
export type CampoConfigEmail = keyof typeof PADROES_CONFIG_EMAIL;
export const CAMPOS_CONFIG_EMAIL = Object.keys(PADROES_CONFIG_EMAIL) as CampoConfigEmail[];

/** encryption: STARTTLS, SSL direto ou nenhuma, com os rótulos da tela (N/MailConfig.php:44-48). */
export const CRIPTOGRAFIAS_EMAIL = {
  tls: 'STARTTLS (porta 587 — recomendado)',
  ssl: 'SSL/TLS direto (porta 465)',
  '': 'Sem criptografia (porta 25 — só em rede interna)',
} as const;

/** Derivados da configuração (NC18). */
export const EMAIL_DERIVADOS = {
  portaPadrao: 587,
  remetentePadrao: 'nao-responda@localhost',
  ehloPadrao: 'localhost.localdomain',
  tempoLimitePadrao: 15,
  tempoLimiteMin: 3,
  tempoLimiteMax: 60,
  /** O orçamento total da conversa SMTP é este múltiplo do tempo limite (NC22 passo 3). */
  orcamentoMultiplo: 3,
  enderecoMax: 254,
} as const;

/** Por onde a mensagem saiu (NC20). O app novo nunca usa `mail` (XN7). */
export const CaminhoEnvio = z.enum(['nenhum', 'smtp', 'mail']);
export type CaminhoEnvio = z.infer<typeof CaminhoEnvio>;

/** Etapas medidas da conversa SMTP, em ms (NC22). */
export const ETAPAS_SMTP = [
  'dns',
  'conexao',
  'saudacao',
  'ehlo',
  'tls',
  'ehlo_tls',
  'autenticacao',
  'envelope',
  'mensagem',
] as const;

/**
 * Resultado de um envio (o array do Mailer::send): `erro` já passou pelo
 * redact (NC19); a transcrição só existe quando pedida (tela de teste).
 */
export const ResultadoEnvio = z.object({
  ok: z.boolean(),
  caminho: CaminhoEnvio,
  codigo: CodigoErroEmail.nullable(),
  erro: z.string(),
  etapas: z.partialRecord(z.enum(ETAPAS_SMTP), z.number().int().nonnegative()),
  transcricao: z.array(z.string()),
  ms: z.number().int().nonnegative(),
});
export type ResultadoEnvio = z.infer<typeof ResultadoEnvio>;

/** mail_queue.status: os três valores do ENUM do banco. */
export const StatusFila = z.enum(['pending', 'sent', 'failed']);
export type StatusFila = z.infer<typeof StatusFila>;

/** Regras da fila (N/MailQueue.php). */
export const FILA_EMAIL = {
  maxTentativas: 3,
  reservaMinutos: 10,
  /**
   * novo (decisão do dono, 23/12/2026; XN31): a espera mínima, em minutos,
   * entre uma tentativa que falhou e a próxima da mesma mensagem — o ÚNICO
   * lugar desse valor. A fila roda a cada 5 min e a primeira tentativa sai na
   * primeira rodada; com 60, as 3 tentativas cobrem cerca de 2 h, como o
   * cron.php de hora em hora do PHP. A marca da última tentativa é o
   * `reserved_at` com `reserved_by` nulo (sem coluna nova); a falha de
   * configuração ("retida") não espera. Menos que `reservaMinutos` vale
   * `reservaMinutos`: uma linha em envio nunca é tomada antes da reserva vencer.
   */
  esperaEntreTentativasMinutos: 60,
  assuntoMax: 250,
  ultimoErroMax: 500,
  erroVazio: 'Falha no envio.',
  limiteMin: 1,
  limiteMax: 1000,
  /** Por rodada da rotina (cron.php:59) e do "Processar agora" (admin.php:1686). */
  limiteDaRotina: 300,
  limiteDoBotao: 200,
  recentesMax: 500,
  /** novo (carga2-01): o last_error da linha que derrubou a tarefa três vezes. */
  erroInterrompido:
    'A tarefa da fila parou no meio do envio desta mensagem três vezes (falta de memória, prazo ou parada); a mensagem não foi aceita pelo servidor.',
  /**
   * Teto de bytes de corpo por rodada do "Processar agora" (carga1-01/02 da
   * revisão da etapa 3; XA32): o corpo é lido uma linha por vez, na hora do
   * envio; passado o teto, a rodada do botão não pega mensagem nova e solta
   * a reserva das que sobraram (a primeira mensagem sai sempre, mesmo maior
   * que o teto). A tarefa fila-email não tem este teto: o lote inteiro
   * (limiteDaRotina) sai numa execução, como no núcleo (carga1-01: 300
   * corpos de ~1 MB cabem no heap de 256 MB da unit, porque cada corpo é
   * lido só na hora do envio) — junção da etapa 3, rev3-03.
   */
  bytesPorRodada: 48 * 1024 * 1024,
} as const;

/** MailQueue::stats(): contagem por status e as retidas (NC32, PDN4); e a espera (XN31). */
export const EstatisticaFila = z.object({
  pendentes: z.number().int().nonnegative(),
  enviados: z.number().int().nonnegative(),
  falhas: z.number().int().nonnegative(),
  retidos: z.number().int().nonnegative(),
  /**
   * novo (XN31; ver1-carga-02): das pendentes, as que a tarefa ainda não pega
   * só por causa da espera entre as tentativas — as que o "Processar agora"
   * com `ignorarEspera` pegaria e a tarefa não (a marca de uma falha, ou a
   * reserva vencida de uma queda com tentativa gasta, há menos de
   * esperaEntreTentativasMinutos). Com todas esperando, a rodada devolve zeros.
   */
  esperando: z.number().int().nonnegative(),
  /**
   * novo (XN31): quando a primeira das que esperam volta ao lote, no relógio
   * do banco (fuso -03:00, como o `reserved_at`); a tarefa a tenta na primeira
   * rodada depois disso (até 6 min). Nulo sem nenhuma esperando.
   */
  proximaTentativa: DataHoraBanco.nullable(),
});
export type EstatisticaFila = z.infer<typeof EstatisticaFila>;

/** MailQueue::process(): {sent, failed, retried, held} (NC31 passo 10). */
export const ResultadoProcessamento = z.object({
  enviados: z.number().int().nonnegative(),
  falhas: z.number().int().nonnegative(),
  reagendados: z.number().int().nonnegative(),
  retidos: z.number().int().nonnegative(),
});
export type ResultadoProcessamento = z.infer<typeof ResultadoProcessamento>;

/** mail.layout.<chave> e os padrões (N/MailTemplate.php:27-42). */
export const PADROES_CASCA = {
  enabled: '1',
  header_bg: '',
  header_text: '',
  show_logo: '1',
  show_name: '1',
  body_bg: '#f3f5f8',
  card_bg: '#ffffff',
  text_color: '#222222',
  link_color: '',
  font: 'Arial, Helvetica, sans-serif',
  width: '640',
  radius: '12',
  signature: '',
  footer_note: 'Esta é uma mensagem automática do portal. Não responda a este e-mail.',
  footer_extra: '',
} as const;
export type CampoCasca = keyof typeof PADROES_CASCA;

/** As 8 pilhas de fontes aceitas, com o rótulo da tela (N/MailTemplate.php:120-132). */
export const FONTES_CASCA = {
  'Arial, Helvetica, sans-serif': 'Arial',
  "'Segoe UI', Arial, sans-serif": 'Segoe UI',
  'Verdana, Geneva, sans-serif': 'Verdana',
  'Tahoma, Geneva, sans-serif': 'Tahoma',
  "'Trebuchet MS', Arial, sans-serif": 'Trebuchet MS',
  'Georgia, Times, serif': 'Georgia',
  "'Times New Roman', Times, serif": 'Times New Roman',
  "'Courier New', Courier, monospace": 'Courier New',
} as const;

/** Faixas da normalização (NC28). */
export const LIMITES_CASCA = {
  larguraMin: 320,
  larguraMax: 900,
  cantosMin: 0,
  cantosMax: 24,
  assinaturaMax: 120,
  notaMax: 500,
  outrosMax: 255,
} as const;

/** Cor primária padrão da marca e as duas cores de contraste (N/Tokens.php). */
export const CORES_MARCA = {
  primariaPadrao: '#0d5c8f',
  contrasteEscuro: '#1f2937',
  contrasteClaro: '#ffffff',
} as const;

/** Formatos guardados das senhas (NC29). */
export const SEGREDO_EMAIL = {
  prefixoCifrado: 'v1:',
  prefixoOfuscado: 'p1:',
  rotuloDaChave: 'mail.secret|',
  chaveAusente: 'sem-chave',
  chaveDeExemplo: 'troque-esta-chave',
  bytesNonce: 12,
  bytesTag: 16,
} as const;
