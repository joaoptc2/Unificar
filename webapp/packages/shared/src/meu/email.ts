/**
 * Caixa de e-mail pessoal (modules/meu/pages/email.php, lib.php,
 * core/src/ImapCliente.php e core/src/Mime.php; docs/porte-meu-espaco.md
 * MS85–MS110). A senha de aplicativo NUNCA está nestes contratos de
 * resposta e nunca vai ao banco: vive só na sessão, cifrada (DMS4).
 */
import { z } from 'zod';
import { emailValidoPhp } from '../emailPhp';
import { trimPhp } from '../login';
import { intCastPhp } from '../rh/comum';
import { CampoAparado, CampoMeu, DataHoraBanco, cortarCaracteres, textoDoCampo, vazioPhp } from './comum';
import { MENSAGENS_MEU } from './mensagens';

export const SEGURANCAS_IMAP = ['ssl', 'starttls'] as const;
export type SegurancaImap = (typeof SEGURANCAS_IMAP)[number];
export const SEGURANCAS_SMTP = ['ssl', 'tls'] as const;
export type SegurancaSmtp = (typeof SEGURANCAS_SMTP)[number];

export const LIMITES_EMAIL = {
  caracteresCampo: 190,
  caracteresHost: 253,
  /** Mensagens listadas (ImapCliente::listar, 25 mais recentes). */
  mensagensNaLista: 25,
  /** Corpo lido (ImapCliente::TAMANHO_MAX): acima disso, cortado e marcado. */
  bytesMensagem: 2 * 1024 * 1024,
  /** Tempo por comando IMAP (meu_email_conectar: 20 s). */
  segundosImap: 20,
  /** Linhas citadas na resposta (meu_email_citar). */
  linhasCitadas: 40,
  caracteresAssunto: 180,
  /** Teto do app para o corpo da resposta (o PHP não tinha). */
  caracteresResposta: 100_000,
  /** Teto do app para anexos listados por mensagem e nome do anexo (só listados, nunca baixados). */
  anexosListados: 50,
  caracteresNomeAnexo: 255,
  /** Profundidade de partes MIME (Mime::PROFUNDIDADE_MAX). */
  profundidadeMime: 8,
  /**
   * Tetos de memória do cliente IMAP (revisão 1, seg1-01/carga1-02/03): o
   * PHP só tinha o memory_limit, que derruba o pedido; no Node, um processo
   * atende todos. Bytes recebidos por comando (soma de linhas e literais).
   */
  bytesRespostaImap: 1024 * 1024,
  /** Bytes recebidos pela lista (cabeçalhos das 25 mais recentes). */
  bytesListaImap: 4 * 1024 * 1024,
  /** Bytes de um bloco de cabeçalhos guardados por mensagem na lista (o resto é lido e descartado). */
  bytesCabecalhosGuardados: 128 * 1024,
  /** Bytes recebidos na leitura de uma mensagem (a busca parcial devolve até bytesMensagem). */
  bytesLeituraImap: 3 * 1024 * 1024,
  /** Prazo total de uma conversa IMAP (da conexão ao LOGOUT), além dos 20 s por operação. */
  segundosTotaisImap: 60,
  /** Conversas IMAP ao mesmo tempo: por pessoa e no processo inteiro. */
  conexoesImapPorPessoa: 2,
  conexoesImapNoProcesso: 16,
  /**
   * Teto de falhas ao abrir a caixa (revisão 2, seg2-01; revisão 3,
   * verif-seg-01; XMS33): o PHP não conta nada. Só conta a credencial
   * recusada pelo servidor (NO/BAD ao LOGIN), numa janela fixa:
   *  - `falhasAoAbrirCaixa` por pessoa NA conta (usuário + servidor): a
   *    falha de uma pessoa não barra outra;
   *  - `falhasAoAbrirCaixaPorPessoa` por pessoa em todas as contas (quem
   *    troca de conta para seguir tentando);
   *  - `falhasNaContaParaQuemNuncaAbriu` na conta, somando todo mundo: acima
   *    disso, só quem nunca abriu aquela conta pelo portal (nos últimos
   *    `diasLembrarCaixaAberta` dias) espera; quem já abriu — o dono — abre.
   * Acima de um teto, 429 sem conectar; abrir zera os dois primeiros.
   */
  falhasAoAbrirCaixa: 5,
  falhasAoAbrirCaixaPorPessoa: 15,
  falhasNaContaParaQuemNuncaAbriu: 20,
  minutosJanelaFalhasCaixa: 15,
  diasLembrarCaixaAberta: 90,
  /**
   * Envios pelo SMTP pessoal ao mesmo tempo (revisão 2, carga2-01; XMS35):
   * por pessoa e no processo; acima disso, 429, e a mensagem só é montada
   * depois de conseguir a vaga.
   */
  enviosSmtpPorPessoa: 1,
  enviosSmtpNoProcesso: 8,
  /**
   * Teto para mostrar o HTML da mensagem formatado (revisão 2, carga2-04;
   * XMS37): acima da estimativa de nós (ou dos bytes), a tela mostra o texto
   * e avisa. A sanitização é síncrona no laço único do processo; com o teto,
   * a pausa por abertura fica em dezenas de milissegundos.
   */
  nosHtmlExibido: 20_000,
  bytesHtmlExibido: 512 * 1024,
} as const;

/** Portas permitidas por padrão (DMS3: as mesmas da regra de saída do firewall; configuráveis). */
export const PORTAS_EMAIL_PADRAO = { imap: [993, 143], smtp: [465, 587] } as const;

export const ContaEntrada = z.object({
  usuario: CampoAparado,
  host: CampoAparado,
  porta: CampoMeu,
  seguranca: CampoMeu,
  caixa: CampoMeu,
  smtp_host: CampoAparado,
  smtp_porta: CampoMeu,
  smtp_seg: CampoMeu,
});
export type ContaEntrada = z.infer<typeof ContaEntrada>;

export interface ContaNormalizada {
  host: string;
  porta: number;
  seguranca: SegurancaImap;
  usuario: string;
  caixa: string;
  smtpHost: string;
  smtpPorta: number;
  smtpSeg: SegurancaSmtp;
}

function prender(n: number): number {
  return Math.max(1, Math.min(65535, n));
}

/**
 * op salvar (email.php:31-66): e-mail completo (FILTER_VALIDATE_EMAIL);
 * hosts vazios → os do Zoho; segurança fora da lista → ssl ('nenhuma' não
 * existe mais); porta (int) ou 993/143 conforme a segurança, presa em
 * 1..65535; porta SMTP (int) presa em 1..65535 (vazia vira 1, como no PHP);
 * caixa vazia → INBOX; campos cortados em 190. A trava de rede (hosts só
 * públicos, portas da lista) é do servidor, ao salvar e ao conectar.
 */
export function normalizarConta(
  c: ContaEntrada,
): { ok: true; valores: ContaNormalizada } | { ok: false; erro: string } {
  if (!emailValidoPhp(c.usuario)) return { ok: false, erro: MENSAGENS_MEU.informeEmailCompleto };
  const seg = textoDoCampo(c.seguranca);
  const seguranca: SegurancaImap = (SEGURANCAS_IMAP as readonly string[]).includes(seg)
    ? (seg as SegurancaImap)
    : 'ssl';
  const segSmtp = textoDoCampo(c.smtp_seg);
  const porta = intCastPhp(textoDoCampo(c.porta));
  const caixa = trimPhp(c.caixa === undefined || c.caixa === null ? 'INBOX' : textoDoCampo(c.caixa));
  return {
    ok: true,
    valores: {
      host: cortarCaracteres(vazioPhp(c.host) ? 'imap.zoho.com' : c.host, LIMITES_EMAIL.caracteresCampo),
      porta: prender(porta !== 0 ? porta : seguranca === 'ssl' ? 993 : 143),
      seguranca,
      usuario: cortarCaracteres(c.usuario, LIMITES_EMAIL.caracteresCampo),
      caixa: cortarCaracteres(vazioPhp(caixa) ? 'INBOX' : caixa, LIMITES_EMAIL.caracteresCampo),
      smtpHost: cortarCaracteres(
        vazioPhp(c.smtp_host) ? 'smtp.zoho.com' : c.smtp_host,
        LIMITES_EMAIL.caracteresCampo,
      ),
      smtpPorta: prender(
        c.smtp_porta === undefined || c.smtp_porta === null ? 465 : intCastPhp(textoDoCampo(c.smtp_porta)),
      ),
      smtpSeg: (SEGURANCAS_SMTP as readonly string[]).includes(segSmtp) ? (segSmtp as SegurancaSmtp) : 'ssl',
    },
  };
}

/** Senha de aplicativo para abrir a caixa (só vai à sessão). */
export const DestrancarEntrada = z.object({ senha: z.string().max(1000) });

/** Resposta pelo SMTP da própria pessoa. */
export const ResponderEmailEntrada = z.object({
  para: CampoAparado,
  assunto: CampoAparado,
  corpo: z.string().max(LIMITES_EMAIL.caracteresResposta),
});
export type ResponderEmailEntrada = z.infer<typeof ResponderEmailEntrada>;

/**
 * meu_email_assunto_resposta: tira UM prefixo re/res/rv/enc/fw/fwd (qualquer
 * caixa, com espaços) e põe "Re: " na frente do resto aparado, cortado em 180.
 */
export function assuntoDeResposta(assunto: string): string {
  const limpo = assunto.replace(/^\s*(re|res|rv|enc|fwd?)\s*:\s*/iu, '');
  return 'Re: ' + cortarCaracteres(trimPhp(limpo), LIMITES_EMAIL.caracteresAssunto);
}

/**
 * meu_email_citar: "\n\nEm <d/m/Y às H:i>, <nome ou e-mail> escreveu:\n> "
 * e as linhas do texto aparado com "> ", no máximo 40 e então "[...]".
 * `quando` já vem formatado pelo servidor (data da mensagem em São Paulo; '' sem data).
 */
export function citarMensagem(quando: string, quem: string, texto: string): string {
  let linhas = trimPhp(texto).split(/\r\n|\n|\r/);
  if (linhas.length > LIMITES_EMAIL.linhasCitadas) {
    linhas = [...linhas.slice(0, LIMITES_EMAIL.linhasCitadas), '[...]'];
  }
  return `\n\nEm ${quando}, ${quem} escreveu:\n> ` + linhas.join('\n> ');
}

/** Configuração mostrada na tela (sem senha, nunca). */
export const ContaResposta = z.object({
  configurada: z.boolean(),
  host: z.string(),
  porta: z.number().int(),
  seguranca: z.enum(['ssl', 'starttls', 'nenhuma']),
  usuario: z.string(),
  caixa: z.string(),
  smtpHost: z.string(),
  smtpPorta: z.number().int(),
  smtpSeg: z.enum(['ssl', 'tls', 'nenhuma']),
  ultimoOk: DataHoraBanco.nullable(),
  /** A senha desta sessão foi informada (a caixa está aberta). */
  aberta: z.boolean(),
  /** A requisição chegou por https (ou o endereço é local): sem isso a senha é recusada. */
  conexaoSegura: z.boolean(),
});
export type ContaResposta = z.infer<typeof ContaResposta>;

export const Endereco = z.object({ nome: z.string(), email: z.string() });

export const ResumoMensagem = z.object({
  uid: z.number().int().positive(),
  de: Endereco,
  assunto: z.string(),
  data: z.string(),
  lida: z.boolean(),
});
export type ResumoMensagem = z.infer<typeof ResumoMensagem>;

export const AnexoListado = z.object({
  nome: z.string(),
  tipo: z.string(),
  bytes: z.number().int().nonnegative(),
});

export const MensagemLida = z.object({
  uid: z.number().int().positive(),
  de: Endereco,
  para: z.string(),
  assunto: z.string(),
  data: z.string(),
  texto: z.string(),
  /** HTML já sanitizado e sem imagens remotas (XMS7); null sem parte HTML. */
  html: z.string().nullable(),
  imagensBloqueadas: z.boolean(),
  /** O HTML passou do teto de exibição e não veio (html null; a tela mostra o texto e avisa; XMS37). */
  htmlGrandeDemais: z.boolean(),
  truncada: z.boolean(),
  anexos: z.array(AnexoListado),
  /** Pronto para o formulário de resposta (MS104). */
  assuntoResposta: z.string(),
  citacao: z.string(),
});
export type MensagemLida = z.infer<typeof MensagemLida>;

/** A lista da caixa aberta; `erro` é o motivo sem a senha; `trancou` = a senha foi recusada e esquecida (MS101). */
export const ListaEmailResposta = z.object({
  mensagens: z.array(ResumoMensagem),
  erro: z.string().nullable(),
  trancou: z.boolean(),
});
export type ListaEmailResposta = z.infer<typeof ListaEmailResposta>;

/**
 * date('d/m H:i') ou date('d/m/Y H:i') de strtotime(data) (email.php:353 e
 * :371), sobre a data que a API já entrega no relógio de São Paulo
 * ('AAAA-MM-DD HH:MM:SS'). Por fatias, sem reinterpretar no navegador
 * (revisão 2, fid2-01: o Date.parse lia o texto como hora LOCAL do aparelho,
 * e a hora mudava fora de UTC−3). Formato inesperado → ''.
 */
export function dataDaCaixa(data: string, completo: boolean): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(data);
  if (!m) return '';
  return completo ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : `${m[3]}/${m[2]} ${m[4]}:${m[5]}`;
}

/**
 * Core\HealthCheck::bytes (email.php:399): B, KB, MB, GB, TB; uma casa fora
 * dos bytes; number_format com ',' decimal e '.' de milhar (revisão 2,
 * fid2-07: faltava o separador de milhar).
 */
export function bytesComoPhp(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  const [inteiro, frac] = v.toFixed(i === 0 ? 0 : 1).split('.') as [string, string | undefined];
  const comMilhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${frac !== undefined ? `${comMilhar},${frac}` : comMilhar} ${u[i]}`;
}
