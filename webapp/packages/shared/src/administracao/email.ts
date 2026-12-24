/**
 * Telas de administração do e-mail (AD65–AD92; XA17–XA23) —
 * docs/porte-administracao.md. Os campos, padrões, códigos, a casca e a fila
 * são os do núcleo (Nucleo.PADROES_CONFIG_EMAIL, CODIGOS_ERRO_EMAIL,
 * PADROES_CASCA, EstatisticaFila); aqui ficam as formas das telas e as
 * regras puras da gravação.
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { trimPhp } from '../login';
import {
  CAMPOS_CONFIG_EMAIL,
  CRIPTOGRAFIAS_EMAIL,
  EstatisticaFila,
  PADROES_CASCA,
  type CampoConfigEmail,
  type CampoCasca,
} from '../nucleo/email';
import { CampoTexto, DataHoraBanco, IdRegistro, ItemVerificacao, cortarCaracteres } from './comum';

/** As sete abas, na ordem da tela (C/admin_mail.php:35-46), com o caminho da web. */
export const ABAS_EMAIL = [
  { chave: 'config', rotulo: 'Configuração', caminho: '', icone: 'bi-sliders' },
  { chave: 'layout', rotulo: 'Layout', caminho: 'layout', icone: 'bi-palette' },
  { chave: 'test', rotulo: 'Teste de entrega', caminho: 'teste', icone: 'bi-send-check' },
  { chave: 'inbox', rotulo: 'Recebimento', caminho: 'recebimento', icone: 'bi-inbox' },
  { chave: 'queue', rotulo: 'Fila', caminho: 'fila', icone: 'bi-list-ol' },
  { chave: 'diag', rotulo: 'Diagnóstico', caminho: 'diagnostico', icone: 'bi-activity' },
  { chave: 'log', rotulo: 'Histórico de testes', caminho: 'historico', icone: 'bi-clock-history' },
] as const;

// ── Configuração (AD66–AD68) ────────────────────────────────────────────

/** De onde vem o valor efetivo de cada campo (N/MailConfig.php:86-92). */
export const OrigemCampo = z.enum(['tela', 'arquivo', 'padrao']);
export type OrigemCampo = z.infer<typeof OrigemCampo>;

export const ROTULOS_ORIGEM: Record<OrigemCampo, string> = {
  tela: 'tela',
  arquivo: 'arquivo',
  padrao: 'padrão',
};

/** Opções de "Se o SMTP falhar" (mail.fallback_mail; lido e ignorado no app, XN7). */
export const OPCOES_FALLBACK = ['auto', '0', '1'] as const;

export const ConfiguracaoEmailTela = z.object({
  /** MAIL_LOCK=1: campos desabilitados, sem botões (DA5). */
  travada: z.boolean(),
  valores: z.record(z.string(), z.string()),
  origens: z.record(z.string(), OrigemCampo),
  senhaGuardada: z.boolean(),
  /** Guardada com outra chave do aplicativo (NC29): a tela pede para digitar de novo. */
  senhaIlegivel: z.boolean(),
  chaveDeExemplo: z.boolean(),
});
export type ConfiguracaoEmailTela = z.infer<typeof ConfiguracaoEmailTela>;

export const GravacaoEmail = z.object({
  valores: z.partialRecord(
    z.enum(CAMPOS_CONFIG_EMAIL as [CampoConfigEmail, ...CampoConfigEmail[]]),
    CampoTexto,
  ),
  /** Em branco ou ausente = não mexer na senha guardada. */
  senha: z.string().max(1000).default(''),
  apagarSenha: z.boolean().default(false),
});
export type GravacaoEmail = z.input<typeof GravacaoEmail>;

export const ResultadoGravacaoEmail = z.object({ mensagem: z.string() });
export type ResultadoGravacaoEmail = z.infer<typeof ResultadoGravacaoEmail>;

/** MailConfig::clean (N/MailConfig.php:265-268): tira CR, LF e NUL e apara. */
export function limparCampoEmail(valor: string): string {
  return trimPhp(valor.replace(/[\r\n\0]/g, ''));
}

/**
 * Um campo como MailConfig::save grava (N/MailConfig.php:218-235). `atual` é
 * o valor efetivo de hoje (o "from" e o "reply_to" inválidos o mantêm) e
 * `ehEmail` é o MailConfig::isEmail do servidor.
 */
export function normalizarCampoEmail(
  campo: CampoConfigEmail,
  cru: string,
  atual: string,
  ehEmail: (v: string) => boolean,
): string {
  const v = limparCampoEmail(cru);
  switch (campo) {
    case 'enabled':
      return v === '1' ? '1' : '0';
    case 'port':
      return String(Math.max(1, Math.min(65535, inteiroPhp(v) || 587)));
    case 'timeout':
      return String(Math.max(3, Math.min(60, inteiroPhp(v) || 15)));
    case 'encryption':
      return Object.prototype.hasOwnProperty.call(CRIPTOGRAFIAS_EMAIL, v) ? v : 'tls';
    case 'fallback_mail':
      return (OPCOES_FALLBACK as readonly string[]).includes(v) ? v : 'auto';
    case 'from':
    case 'reply_to':
      return v === '' || ehEmail(v) ? v : atual;
    default:
      return cortarCaracteres(v, 190);
  }
}

// ── Teste de entrega e histórico (AD69–AD74) ────────────────────────────

/** Caminhos do teste (N/MailTester.php:34-38); desconhecido vira smtp. */
export const CAMINHOS_TESTE = {
  smtp: 'Direto pelo servidor SMTP',
  mail: 'Função mail() do PHP',
  queue: 'Pela fila (prova que o cron está agendado)',
} as const;
export type CaminhoTeste = keyof typeof CAMINHOS_TESTE;
export const CaminhoTeste = z.enum(['smtp', 'mail', 'queue']);

export function caminhoDoTeste(cru: string): CaminhoTeste {
  return cru === 'mail' || cru === 'queue' ? cru : 'smtp';
}

/** Regras do teste (N/MailTester.php). */
export const TESTE_ENTREGA = {
  limitePorHora: 12,
  historicoLinhas: 30,
  interrompidoMin: 10,
  expurgoDias: 90,
  /** Chance de 1 em 20 de expurgar a cada teste. */
  expurgoChance: 20,
  nomeMax: 150,
  codigoMax: 40,
  mensagemMax: 500,
  transcricaoMax: 60_000,
} as const;

export const EstadoTesteEntrega = z.object({
  restantes: z.number().int().nonnegative(),
  sugestao: z.string(),
});
export type EstadoTesteEntrega = z.infer<typeof EstadoTesteEntrega>;

export const PedidoTesteEntrega = z.object({
  para: z.string().max(320),
  caminho: z.string().max(10).default('smtp'),
});
export type PedidoTesteEntrega = z.input<typeof PedidoTesteEntrega>;

export const ResultadoTesteEntrega = z.object({
  /** Sem id, o teste nem começou (endereço inválido ou limite). */
  id: IdRegistro.nullable(),
  ok: z.boolean(),
  codigo: z.string().nullable(),
  mensagem: z.string(),
});
export type ResultadoTesteEntrega = z.infer<typeof ResultadoTesteEntrega>;

export const ResultadoDoTeste = z.enum(['running', 'ok', 'fail']);

export const LinhaTeste = z.object({
  id: IdRegistro,
  quando: DataHoraBanco,
  para: z.string(),
  caminho: CaminhoTeste,
  resultado: ResultadoDoTeste,
  codigo: z.string().nullable(),
  ms: z.number().int().nonnegative().nullable(),
  quem: z.string().nullable(),
});
export type LinhaTeste = z.infer<typeof LinhaTeste>;

export const HistoricoTestes = z.object({ testes: z.array(LinhaTeste) });
export type HistoricoTestes = z.infer<typeof HistoricoTestes>;

export const DetalheTeste = LinhaTeste.extend({
  terminouEm: DataHoraBanco.nullable(),
  /** O IP de quem pediu, mascarado como na auditoria (XA19). */
  ipMascarado: z.string(),
  mensagemErro: z.string().nullable(),
  dica: z.string(),
  etapas: z.record(z.string(), z.number().int().nonnegative()),
  transcricao: z.string(),
  fila: z
    .object({
      id: z.number().int().positive(),
      status: z.string(),
      tentativas: z.number().int().nonnegative(),
    })
    .nullable(),
});
export type DetalheTeste = z.infer<typeof DetalheTeste>;

/**
 * Dicas por código (N/MailTester.php:240-277). As de SEM_SERVIDOR não falam
 * mais da função mail() (XN7); as outras são as do PHP.
 */
export const DICAS_TESTE_ENTREGA: Record<string, string> = {
  DESABILITADO: 'O envio está desligado. Marque "Enviar e-mails" na aba Configuração.',
  SEM_SERVIDOR: 'Nenhum servidor SMTP informado. Preencha o servidor na aba Configuração.',
  ENDERECO_INVALIDO: 'Endereço inválido. Confira o destinatário e o remetente.',
  DNS:
    'O nome do servidor não foi resolvido. Verifique se está escrito certo ' +
    '(ex.: smtp.seudominio.com.br) e se a hospedagem permite consulta de DNS.',
  CONEXAO:
    'Não foi possível conectar. Em geral é porta bloqueada pela hospedagem: ' +
    'tente 587 com STARTTLS ou 465 com SSL/TLS direto.',
  TEMPO_ESGOTADO: 'O servidor não respondeu a tempo. Porta filtrada ou servidor sobrecarregado.',
  SAUDACAO: 'O que respondeu na porta não parece ser um servidor de e-mail. Confira a porta.',
  EHLO:
    'O servidor recusou a apresentação (EHLO). Alguns exigem um nome com ' +
    'domínio: preencha "Nome na apresentação (EHLO)".',
  STARTTLS:
    'O servidor não aceitou STARTTLS nessa porta. Use SSL/TLS direto na 465 ' +
    'ou confirme a porta com o provedor.',
  TLS:
    'A conexão segura falhou. Certificado vencido, nome do servidor diferente ' +
    'do certificado, ou versão de TLS incompatível.',
  AUTENTICACAO:
    'Usuário ou senha recusados. Em provedores com verificação em duas etapas ' +
    '(Gmail, Outlook) é preciso gerar uma "senha de aplicativo".',
  AUTENTICACAO_NAO_SUPORTADA:
    'O servidor não oferece a autenticação pedida. Se ele é interno e não exige ' +
    'login, deixe usuário e senha em branco.',
  REMETENTE_RECUSADO:
    'O remetente foi recusado. Quase sempre o endereço "De" precisa pertencer ' + 'ao domínio da conta SMTP.',
  DESTINATARIO_RECUSADO:
    'O destinatário foi recusado. Endereço inexistente ou o servidor não aceita ' +
    'enviar para fora do domínio (relay negado).',
  MENSAGEM_RECUSADA:
    'A mensagem foi recusada depois de aceito o envelope — costuma ser filtro ' +
    'antispam ou limite de tamanho.',
  FUNCAO_MAIL:
    'A função mail() do PHP não está disponível ou recusou a mensagem. ' +
    'Nessa hospedagem, configure um servidor SMTP.',
  LIMITE: 'Muitos testes seguidos. O limite existe para o botão não virar ferramenta de disparo.',
  INTERROMPIDO: 'O teste não chegou ao fim. Reduza o tempo limite na aba Configuração.',
};

export function dicaDoTeste(codigo: string | null): string {
  return codigo ? (DICAS_TESTE_ENTREGA[codigo] ?? '') : '';
}

// ── Fila (AD75–AD78) ────────────────────────────────────────────────────

/** Linhas da aba Fila (C/admin_mail.php:520). */
export const LINHAS_TELA_FILA = 60;

/** Teto de tempo do "Processar agora" (XA20). */
export const PROCESSAR_AGORA_TETO_S = 60;

export const LinhaFila = z.object({
  id: z.number().int().positive(),
  quando: DataHoraBanco,
  para: z.string(),
  teste: z.boolean(),
  assunto: z.string(),
  estado: z.enum(['enviada', 'falhou', 'retida', 'pendente']),
  tentativas: z.number().int().nonnegative(),
  via: z.string().nullable(),
  codigo: z.string().nullable(),
  erro: z.string().nullable(),
});
export type LinhaFila = z.infer<typeof LinhaFila>;

export const TelaFila = z.object({
  estatistica: EstatisticaFila,
  /** Falhas com error_code RESTAURACAO: "Reenfileirar" as devolveria (AD112). */
  canceladasPelaRestauracao: z.number().int().nonnegative(),
  linhas: z.array(LinhaFila),
});
export type TelaFila = z.infer<typeof TelaFila>;

// ── Diagnóstico (AD79–AD83) ─────────────────────────────────────────────

/** Portas testadas (N/MailDiagnostics.php:217-258), 4 s cada. */
export const PORTAS_DIAGNOSTICO = [25, 465, 587, 2525] as const;
export const TEMPO_PORTA_S = 4;
/** Tempo limite de cada consulta de DNS no app (XA21). */
export const TEMPO_DNS_S = 4;

/** O que o sistema não alcança (N/MailDiagnostics.php:261-270). */
export const LIMITES_DO_TESTE = [
  'Se a mensagem caiu na caixa de entrada ou na pasta de spam do destinatário. ' +
    'Nenhum servidor informa isso ao remetente.',
  'Se o destinatário leu. Rastreamento por imagem invisível não é confiável e, num hospital, ' +
    'levanta questão de privacidade.',
  'A reputação do IP de saída da hospedagem, que é compartilhado com outros sites.',
] as const;

export const Diagnostico = z.object({
  servidor: z.array(ItemVerificacao),
  fila: z.array(ItemVerificacao),
  limites: z.array(z.string()),
});
export type Diagnostico = z.infer<typeof Diagnostico>;

export const VerificacaoDeRede = z.enum(['dns', 'portas']);
export const ParamVerificacao = z.object({ verificacao: VerificacaoDeRede });

export const ItensDiagnostico = z.object({
  itens: z.array(ItemVerificacao),
  verificadoEm: DataHoraBanco,
});
export type ItensDiagnostico = z.infer<typeof ItensDiagnostico>;

// ── Recebimento (AD84–AD89) ─────────────────────────────────────────────

/** mail.inbox.<campo> e os padrões (N/MailInbox.php:41-51). */
export const PADROES_CAIXA = {
  enabled: '0',
  protocol: 'imap',
  host: '',
  port: '',
  security: 'ssl',
  user: '',
  mailbox: 'INBOX',
  timeout: '12',
  verify_peer: '1',
} as const;
export type CampoCaixa = keyof typeof PADROES_CAIXA;
export const CAMPOS_CAIXA = Object.keys(PADROES_CAIXA) as CampoCaixa[];

/** Porta padrão do protocolo e da segurança (N/MailInbox.php:65-71). */
export function portaPadraoCaixa(protocolo: string, seguranca: string): number {
  if (protocolo === 'pop3') return seguranca === 'ssl' ? 995 : 110;
  return seguranca === 'ssl' ? 993 : 143;
}

/** MailInbox::normalize (N/MailInbox.php:113-126). */
export function normalizarCampoCaixa(campo: CampoCaixa, cru: string): string {
  const v = trimPhp(cru);
  switch (campo) {
    case 'enabled':
    case 'verify_peer':
      return v === '1' ? '1' : '0';
    case 'protocol':
      return v === 'pop3' ? 'pop3' : 'imap';
    case 'security':
      return v === 'ssl' || v === 'starttls' || v === 'none' ? v : 'ssl';
    case 'port':
      return v === '' ? '' : String(Math.max(1, Math.min(65535, inteiroPhp(v))));
    case 'timeout':
      return String(Math.max(3, Math.min(60, inteiroPhp(v) || 12)));
    case 'host':
      return v.replace(/[^A-Za-z0-9.\-:[\]]/g, '');
    case 'mailbox': {
      // `?: 'INBOX'` do PHP: "0" também é falso e vira INBOX.
      const caixa = cortarCaracteres(v.replace(/[\r\n]/g, ''), 100);
      return caixa === '' || caixa === '0' ? 'INBOX' : caixa;
    }
    default:
      return cortarCaracteres(v.replace(/[\r\n]/g, ''), 200);
  }
}

export const ConfiguracaoCaixaTela = z.object({
  valores: z.record(z.string(), z.string()),
  senhaGuardada: z.boolean(),
  senhaIlegivel: z.boolean(),
});
export type ConfiguracaoCaixaTela = z.infer<typeof ConfiguracaoCaixaTela>;

export const GravacaoCaixa = z.object({
  valores: z.partialRecord(z.enum(CAMPOS_CAIXA as [CampoCaixa, ...CampoCaixa[]]), CampoTexto),
  senha: z.string().max(1000).default(''),
});
export type GravacaoCaixa = z.input<typeof GravacaoCaixa>;

export const PedidoTesteCaixa = z.object({
  ciclo: z.boolean().default(true),
  para: z.string().max(320).default(''),
});
export type PedidoTesteCaixa = z.input<typeof PedidoTesteCaixa>;

/** Prefixo do assunto do ciclo completo (C/admin_mail.php:1081): "PORTAL-" + 6 hex maiúsculos. */
export const PREFIXO_CODIGO_CICLO = 'PORTAL-';
export const ESPERA_CICLO_S = 3;
export const MENSAGENS_LIDAS_CAIXA = 10;
export const LINHAS_TRANSCRICAO_CAIXA = 120;

/**
 * Resultado do teste (XA22): o total, se a mensagem do ciclo apareceu e a
 * data dela — nada de remetente nem assunto de outras mensagens.
 */
export const ResultadoTesteCaixa = z.object({
  ok: z.boolean(),
  codigo: z.string().nullable(),
  mensagem: z.string(),
  dica: z.string(),
  ms: z.number().int().nonnegative(),
  total: z.number().int().nonnegative().nullable(),
  codigoProcurado: z.string().nullable(),
  encontrada: z.boolean().nullable(),
  dataDaEncontrada: z.string().nullable(),
  transcricao: z.array(z.string()),
});
export type ResultadoTesteCaixa = z.infer<typeof ResultadoTesteCaixa>;

/** Dicas do recebimento (N/MailInbox.php:463-477) e a do ciclo (C/admin_mail.php:1156). */
export const DICAS_CAIXA: Record<string, string> = {
  SEM_SERVIDOR: 'Nenhum servidor de recebimento informado.',
  DNS: 'O nome do servidor não resolve. Confira a digitação (ex.: imap.seudominio.com.br).',
  CONEXAO:
    'A conexão não foi aceita. Confira a porta e se o firewall do servidor permite a saída (993/143 para IMAP, 995/110 para POP3).',
  TEMPO_ESGOTADO: 'O servidor aceitou a conexão mas não respondeu a tempo.',
  TLS: 'A conexão segura falhou. Tente outra opção de segurança (SSL direto x STARTTLS).',
  SAUDACAO:
    'A resposta inicial não parece ser deste protocolo. Confira se a porta corresponde a IMAP ou POP3.',
  AUTENTICACAO:
    'Usuário ou senha recusados. Em contas com verificação em duas etapas, use uma senha de aplicativo.',
  CAIXA: 'A caixa informada não existe. Em geral o nome correto é INBOX.',
  PROTOCOLO: 'O servidor recusou um comando. Veja a conversa abaixo.',
  ENVIO: 'O envio falhou antes da procura; resolva na aba "Teste de entrega".',
};

// ── Layout (AD90–AD92) ──────────────────────────────────────────────────

export const CAMPOS_CASCA = Object.keys(PADROES_CASCA) as CampoCasca[];

export const LayoutEmailTela = z.object({
  valores: z.record(z.string(), z.string()),
  corDaMarca: z.string(),
  nomeDaOrganizacao: z.string(),
});
export type LayoutEmailTela = z.infer<typeof LayoutEmailTela>;

export const GravacaoLayoutEmail = z.object({
  valores: z.partialRecord(z.enum(CAMPOS_CASCA as [CampoCasca, ...CampoCasca[]]), CampoTexto),
});
export type GravacaoLayoutEmail = z.input<typeof GravacaoLayoutEmail>;

/** Pares conferidos ao salvar (C/admin_mail.php:795-806), rótulo da tela e a razão mínima da WCAG. */
export const PARES_CONTRASTE_CASCA = [
  { rotulo: 'Texto do cabeçalho', texto: 'header_text', fundo: 'header_bg' },
  { rotulo: 'Texto do corpo', texto: 'text_color', fundo: 'card_bg' },
  { rotulo: 'Links', texto: 'link_color', fundo: 'card_bg' },
] as const;
export const RAZAO_MINIMA_WCAG = 4.5;

export const ResultadoLayoutEmail = z.object({
  mensagem: z.string(),
  tipo: z.enum(['success', 'warning']),
});
export type ResultadoLayoutEmail = z.infer<typeof ResultadoLayoutEmail>;

/** Textos fixos da pré-visualização (C/admin_mail.php:834-845). */
export const PREVIA_CASCA = {
  assunto: 'Exemplo de mensagem do portal',
  previa: 'Assim aparece a prévia na caixa de entrada.',
  botao: 'Abrir o portal',
} as const;

/** Assunto e corpo fixos do ciclo completo (C/admin_mail.php:1079-1086); o código é só [A-Z0-9-]. */
export function mensagemDoCiclo(codigo: string): { assunto: string; corpo: string } {
  return {
    assunto: 'Teste de recebimento ' + codigo,
    corpo:
      '<p>Se esta mensagem chegou, o envio e o recebimento estão funcionando.</p>' +
      '<p>Código deste teste: <strong>' +
      codigo +
      '</strong></p>',
  };
}
