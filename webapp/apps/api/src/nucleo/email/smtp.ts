/**
 * A conversa SMTP do Mailer do PHP (NC22; N/Mailer.php:152-399), com
 * node:net e node:tls, na MESMA ordem, com os MESMOS códigos de falha e os
 * MESMOS textos: o estado "retida" da fila depende do código, e a tela de
 * teste (etapa 3) mostra a transcrição. Uma biblioteca pronta traria outros
 * códigos e outro fluxo (docs/porte-nucleo.md §10).
 *
 *  1. DNS (pulado para IP; só IPv4, como o gethostbyname) → DNS;
 *  2. conexão (TLS direto com `ssl`), certificado conferido, SNI → CONEXAO
 *     ou TEMPO_ESGOTADO;
 *  3. orçamento TOTAL de 3× o tempo limite; cada LINHA espera no máximo o
 *     menor entre o tempo limite e o que sobra — também dentro de uma
 *     resposta de várias linhas (carga1-03) —, e uma resposta passa de no
 *     máximo 100 linhas ou 64 KB (carga1-02: um servidor que não termina a
 *     resposta não esgota a memória). XN23: o PHP não tem nenhum dos dois
 *     (PDN14);
 *  4. saudação 220 → SAUDACAO; 5. EHLO → EHLO; 6. STARTTLS (com `tls`) →
 *     STARTTLS/TLS e EHLO de novo — o certificado conferido contra o host
 *     configurado, também quando é um IP (seg1-04), e nada do que chegou em
 *     claro junto com o 220 é lido como se viesse cifrado (seg1-05: sobrou
 *     texto, falha TLS; XN24 — o PHP o lê, PDN12); 7. AUTH LOGIN ou PLAIN → AUTENTICACAO(_NAO_
 *     SUPORTADA); 8. MAIL FROM/RCPT TO/DATA → REMETENTE_RECUSADO/
 *     DESTINATARIO_RECUSADO/MENSAGEM_RECUSADA; 9. a mensagem e o "."; 10. QUIT
 *     sem esperar: nada depois do 250 transforma o envio em falha.
 *
 * A transcrição (só quando pedida) leva os segredos como "••••••" e a
 * mensagem como "<mensagem de N bytes>". Nada daqui vai para log.
 */
import { lookup } from 'node:dns/promises';
import { isIP, type Socket, connect as conectarTcp } from 'node:net';
import { connect as conectarTls, type TLSSocket } from 'node:tls';
import { Nucleo, inteiroPhp } from '@unificar/shared';
import { trimPhp } from '@unificar/documentos';
import { ocultarSegredos, SEGREDO_OCULTO } from './enderecos';
import { DestinoRecusado, type ConferirDestino } from './redeSegura';
import { montarMensagemEmPartes } from './mensagem';

const M = Nucleo.MENSAGENS_NUCLEO;
const R = M.rotulosSmtp;
type Codigo = Nucleo.CodigoErroEmail;
type Etapa = (typeof Nucleo.ETAPAS_SMTP)[number];

/** Uma falha da conversa, com o código, as etapas medidas e a transcrição até o ponto do erro. */
export class ErroSmtp extends Error {
  constructor(
    readonly codigo: Codigo,
    mensagem: string,
    readonly etapas: Partial<Record<Etapa, number>>,
    readonly transcricao: string[],
  ) {
    super(mensagem);
  }
}

/** Erro interno dos passos, prefixado pelo motivo como no PHP (TIMEOUT:, ESCRITA:, RESPOSTA:). */
class Falha extends Error {}

export interface ConfigSmtp {
  host: string;
  port: string;
  encryption: string;
  user: string;
  from: string;
  from_name: string;
  reply_to: string;
}

export interface OpcoesSmtp {
  senha: string;
  /** EHLO já resolvido (ehloDoEmail). */
  ehlo: string;
  /** Tempo limite em segundos já preso em 3..60. */
  tempoLimite: number;
  transcricao: boolean;
  responderPara?: string;
  /** Só nos testes: a autoridade do certificado do SMTP de teste (nunca por configuração). */
  ca?: string | Buffer;
  /** Credenciais da configuração GRAVADA para o redact (MailConfig::redact). */
  segredos: { senha: string; usuario: string };
  /**
   * A trava de rede (etapa 3, XA17; nucleo/email/redeSegura.ts): devolve o
   * IP conferido em que conectar, ou lança DestinoRecusado. Sem ela, o nome
   * é resolvido como no PHP.
   */
  conferirDestino?: ConferirDestino;
}

/** O errstr do stream_socket_client do PHP para os erros comuns de conexão. */
function detalheDaConexao(e: NodeJS.ErrnoException): string {
  switch (e.code) {
    case 'ECONNREFUSED':
      return 'Connection refused';
    case 'ETIMEDOUT':
    case 'TEMPO':
      return 'Connection timed out';
    case 'EHOSTUNREACH':
      return 'No route to host';
    case 'ENETUNREACH':
      return 'Network is unreachable';
    case 'ECONNRESET':
      return 'Connection reset by peer';
    default:
      return e.message ?? '';
  }
}

/**
 * Leitor de linhas sobre o socket, como o fgets($fp, 998) do PHP: devolve
 * até o "\n" (inclusive) ou 997 bytes, o que vier antes; no fim da conexão,
 * o que sobrou (ou null). Espera no máximo `esperaMs` por linha.
 */
/** Teto de uma resposta (carga1-02): linhas e bytes; e do que fica no buffer sem ser lido. */
const TETO_LINHAS_DA_RESPOSTA = 100;
const TETO_BYTES_DA_RESPOSTA = 64 * 1024;
const TETO_BUFFER = 256 * 1024;

class Leitor {
  private buffer = Buffer.alloc(0);
  private fim = false;
  private aguardando: (() => void) | null = null;
  /** O servidor mandou mais do que cabe no buffer sem ninguém ler: a conexão foi derrubada. */
  excesso = false;

  constructor(private socket: Socket) {
    this.prender(socket);
  }

  prender(socket: Socket): void {
    this.socket = socket;
    socket.on('data', (d: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, d]);
      if (this.buffer.length > TETO_BUFFER) {
        this.excesso = true;
        this.fim = true;
        this.buffer = Buffer.alloc(0);
        socket.destroy();
      }
      this.acordar();
    });
    socket.on('end', () => {
      this.fim = true;
      this.acordar();
    });
    socket.on('close', () => {
      this.fim = true;
      this.acordar();
    });
    socket.on('error', () => {
      this.fim = true;
      this.acordar();
    });
  }

  /** Bytes recebidos e ainda não lidos (o que chegou junto com a última resposta). */
  pendente(): number {
    return this.buffer.length;
  }

  /** Para a troca por TLS: o que chegar no socket antigo não conta mais (e o que sobrou é jogado fora). */
  soltar(): void {
    this.buffer = Buffer.alloc(0);
    this.socket.removeAllListeners('data');
    this.socket.removeAllListeners('end');
    this.socket.removeAllListeners('close');
    this.socket.removeAllListeners('error');
    this.socket.on('error', () => undefined);
  }

  private acordar(): void {
    const a = this.aguardando;
    this.aguardando = null;
    a?.();
  }

  /** A próxima linha; 'tempo' quando a espera estourou. */
  async linha(esperaMs: number): Promise<Buffer | null | 'tempo'> {
    const limite = Date.now() + esperaMs;
    for (;;) {
      const nl = this.buffer.indexOf(0x0a);
      if (nl >= 0 && nl < 997) return this.tirar(nl + 1);
      if (this.buffer.length >= 997) return this.tirar(997);
      if (this.fim) return this.buffer.length > 0 ? this.tirar(this.buffer.length) : null;
      const resta = limite - Date.now();
      if (resta <= 0) return 'tempo';
      await new Promise<void>((ok) => {
        const t = setTimeout(() => {
          this.aguardando = null;
          ok();
        }, resta);
        this.aguardando = () => {
          clearTimeout(t);
          ok();
        };
      });
    }
  }

  private tirar(n: number): Buffer {
    const l = this.buffer.subarray(0, n);
    this.buffer = this.buffer.subarray(n);
    return l;
  }
}

/** O fim do DATA: a quebra e o ponto sozinho na linha. */
const FIM_DA_MENSAGEM = Buffer.from('\r\n.\r\n', 'latin1');

/** Pedaço por escrita no socket (carga2-01). */
const BLOCO_DE_ESCRITA = 64 * 1024;

/**
 * Escreve a mensagem em blocos, esperando o socket escoar quando o buffer
 * enche (carga2-01): o corpo de ~16 MB não é copiado inteiro de novo para a
 * fila do socket (nem cifrado de uma vez no TLS). A espera por escoar
 * respeita o que sobra do orçamento da conversa (`sobra` lança TIMEOUT);
 * conexão que cai, ou que não escoa no prazo, é a falha do fwrite do PHP:
 * "A conexão caiu durante o envio da mensagem.".
 */
async function escreverPartes(
  socket: Socket,
  partes: Buffer[],
  sobra: () => number,
  caiu: () => Error,
): Promise<void> {
  for (const parte of partes) {
    for (let i = 0; i < parte.length; i += BLOCO_DE_ESCRITA) {
      if (socket.destroyed || !socket.writable) throw caiu();
      if (socket.write(parte.subarray(i, i + BLOCO_DE_ESCRITA))) continue;
      const espera = sobra() * 1000;
      const escoou = await new Promise<boolean>((ok) => {
        const fim = (v: boolean) => {
          clearTimeout(tempo);
          socket.off('drain', escoar);
          socket.off('close', fechar);
          socket.off('error', fechar);
          ok(v);
        };
        const escoar = () => fim(true);
        const fechar = () => fim(false);
        const tempo = setTimeout(() => fim(false), espera);
        socket.once('drain', escoar);
        socket.once('close', fechar);
        socket.once('error', fechar);
      });
      if (!escoou) throw caiu();
    }
  }
}

/** strtoupper() do PHP (só ASCII). */
const maiusculasAscii = (t: string) => t.replace(/[a-z]+/g, (m) => m.toUpperCase());

/**
 * Conversa SMTP de um envio. Sucesso devolve as etapas e a transcrição;
 * falha lança ErroSmtp com o código do PHP.
 */
export async function conversarSmtp(
  cfg: ConfigSmtp,
  destino: string,
  assunto: string,
  html: string,
  o: OpcoesSmtp,
): Promise<{ etapas: Partial<Record<Etapa, number>>; transcricao: string[] }> {
  const tempoLimite = o.tempoLimite;
  const enc = cfg.encryption;
  const host = cfg.host;
  const porta = inteiroPhp(cfg.port) || 587;
  const prazo = performance.now() + tempoLimite * 3 * 1000;
  const etapas: Partial<Record<Etapa, number>> = {};
  const transcricao: string[] = [];

  const sobra = (): number => {
    const s = Math.ceil((prazo - performance.now()) / 1000);
    if (s <= 0) throw new Falha(`TIMEOUT:${M.conversaEstourou}`);
    return Math.max(1, Math.min(tempoLimite, s));
  };
  const marcar = (nome: Etapa, desde: number): number => {
    etapas[nome] = Math.max(0, Math.round(performance.now() - desde));
    return performance.now();
  };
  const dizer = (linha: string): void => {
    if (o.transcricao) transcricao.push(ocultarSegredos(linha.replace(/[\r\n]+$/, ''), o.segredos));
  };
  const erro = (codigo: Codigo, mensagem: string) => new ErroSmtp(codigo, mensagem, etapas, transcricao);

  // A mensagem é montada ANTES da conversa (seg2-03, carga2-01): a versão em texto e o
  // quoted-printable não rodam com a conexão aberta, e o corpo vai em pedaços de bytes.
  const partes = montarMensagemEmPartes(cfg, destino, assunto, html, {
    ...(o.responderPara !== undefined ? { responderPara: o.responderPara } : {}),
  });

  let t = performance.now();
  let alvo = host;
  if (o.conferirDestino) {
    try {
      alvo = await o.conferirDestino(host);
    } catch (e) {
      if (e instanceof DestinoRecusado && e.motivo === 'dns') throw erro('DNS', M.dnsFalhou(host));
      throw erro('CONEXAO', (e as Error).message);
    }
  } else if (isIP(host) === 0) {
    try {
      await lookup(host, { family: 4 });
    } catch {
      throw erro('DNS', M.dnsFalhou(host));
    }
  }
  t = marcar('dns', t);

  let socket: Socket | TLSSocket | null = null;
  try {
    const remoto = `${enc === 'ssl' ? 'ssl://' : ''}${host}:${porta}`;
    dizer(`… conectando em ${remoto}`);
    try {
      socket = await new Promise<Socket>((ok, falha) => {
        const s: Socket =
          enc === 'ssl'
            ? conectarTls({
                host: alvo,
                port: porta,
                rejectUnauthorized: true,
                ...(isIP(host) === 0 ? { servername: host } : {}),
                ...(o.ca ? { ca: o.ca } : {}),
              })
            : conectarTcp({ host: alvo, port: porta });
        const evento = enc === 'ssl' ? 'secureConnect' : 'connect';
        const tempo = setTimeout(() => {
          s.destroy();
          falha(Object.assign(new Error('Connection timed out'), { code: 'TEMPO' }));
        }, tempoLimite * 1000);
        s.once(evento, () => {
          clearTimeout(tempo);
          ok(s);
        });
        s.once('error', (e) => {
          clearTimeout(tempo);
          falha(e);
        });
      });
    } catch (e) {
      const detalhe = detalheDaConexao(e as NodeJS.ErrnoException);
      const codigo: Codigo = detalhe.toLowerCase().includes('timed out') ? 'TEMPO_ESGOTADO' : 'CONEXAO';
      throw erro(codigo, M.conexaoFalhou(host, porta, detalhe));
    }
    t = marcar('conexao', t);
    const leitor = new Leitor(socket);

    const ler = async (): Promise<string> => {
      let dados = '';
      let linhas = 0;
      for (;;) {
        // O prazo total vale a cada linha (carga1-03): um servidor que pinga "220-" não segura a conversa.
        const l = await leitor.linha(sobra() * 1000);
        if (l === 'tempo') throw new Falha(`TIMEOUT:${M.servidorNaoRespondeu(tempoLimite)}`);
        if (leitor.excesso) throw new Falha(`RESPOSTA:${M.respostaGrandeDemais}`);
        if (l === null) break;
        const texto = l.toString('latin1');
        dados += texto;
        linhas++;
        dizer(`S: ${Buffer.from(texto, 'latin1').toString('utf8')}`);
        if (texto.length > 3 && texto[3] === ' ') break;
        // carga1-02: continuação sem fim (ou bytes sem quebra de linha) não esgota a memória.
        if (linhas >= TETO_LINHAS_DA_RESPOSTA || dados.length >= TETO_BYTES_DA_RESPOSTA) {
          throw new Falha(`RESPOSTA:${M.respostaGrandeDemais}`);
        }
      }
      return Buffer.from(dados, 'latin1').toString('utf8');
    };
    const escrever = (s: Socket, dados: string): boolean => {
      if (s.destroyed || !s.writable) return false;
      s.write(dados);
      return true;
    };
    const comando = async (
      carga: string,
      espera: number[],
      rotulo: string,
      segredo = false,
    ): Promise<string> => {
      sobra();
      dizer(`C: ${segredo ? SEGREDO_OCULTO : carga}`);
      if (!escrever(socket!, `${carga}\r\n`)) throw new Falha(`ESCRITA:${M.conexaoCaiuDurante(rotulo)}`);
      const resp = await ler();
      if (!espera.includes(inteiroPhp(resp.slice(0, 3)))) {
        throw new Falha(`RESPOSTA:${M.etapaRecusada(rotulo, trimPhp(resp))}`);
      }
      return resp;
    };
    /** Mailer::try: traduz a falha de um comando para o código da etapa. */
    const tentar = async (
      carga: string,
      espera: number[],
      rotulo: string,
      codigo: Codigo,
      segredo = false,
    ) => {
      try {
        return await comando(carga, espera, rotulo, segredo);
      } catch (e) {
        const msg = (e as Error).message;
        if (msg.startsWith('TIMEOUT:')) throw erro('TEMPO_ESGOTADO', msg.slice(8));
        if (msg.startsWith('ESCRITA:')) throw erro('CONEXAO', msg.slice(8));
        throw erro(codigo, msg.replace('RESPOSTA:', ''));
      }
    };

    let saudacao: string;
    try {
      saudacao = await ler();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.startsWith('RESPOSTA:')) throw erro('SAUDACAO', msg.slice(9));
      throw e;
    }
    if (inteiroPhp(saudacao.slice(0, 3)) !== 220)
      throw erro('SAUDACAO', M.saudacaoInesperada(trimPhp(saudacao)));
    t = marcar('saudacao', t);

    let capacidades = await tentar(`EHLO ${o.ehlo}`, [250], R.ehlo, 'EHLO');
    t = marcar('ehlo', t);

    if (enc === 'tls') {
      await tentar('STARTTLS', [220], R.starttls, 'STARTTLS');
      // seg1-05: o que veio em claro junto com o 220 não pode virar resposta "do canal cifrado"
      // (quem está no caminho escolheria o AUTH ou responderia pela conversa inteira).
      if (leitor.pendente() > 0) throw erro('TLS', M.tlsFalhou(M.dadosEmClaroNoStarttls));
      leitor.soltar();
      const simples = socket;
      try {
        socket = await new Promise<TLSSocket>((ok, falha) => {
          const s = conectarTls({
            socket: simples,
            // seg1-04: a identidade do certificado é conferida contra o host configurado — sem
            // `host`, um IP (que não vai no SNI) era conferido contra "localhost".
            host,
            rejectUnauthorized: true,
            ...(isIP(host) === 0 ? { servername: host } : {}),
            ...(o.ca ? { ca: o.ca } : {}),
          });
          const tempo = setTimeout(() => {
            s.destroy();
            falha(new Error(''));
          }, sobra() * 1000);
          s.once('secureConnect', () => {
            clearTimeout(tempo);
            ok(s);
          });
          s.once('error', (e: Error) => {
            clearTimeout(tempo);
            falha(e);
          });
        });
      } catch (e) {
        if (e instanceof Falha) throw e;
        const detalhe = (e as Error).message ?? '';
        const ehCertificado = /certificate|self[- ]signed|verify failed/i.test(detalhe);
        throw erro('TLS', ehCertificado ? M.certificadoInvalido(detalhe) : M.tlsFalhou(detalhe));
      }
      leitor.prender(socket);
      dizer('… canal cifrado (TLS)');
      t = marcar('tls', t);
      capacidades = await tentar(`EHLO ${o.ehlo}`, [250], R.ehloTls, 'EHLO');
      t = marcar('ehlo_tls', t);
    }

    if (cfg.user !== '') {
      const maiusc = maiusculasAscii(capacidades);
      if (!maiusc.includes('AUTH')) throw erro('AUTENTICACAO_NAO_SUPORTADA', M.semAuth);
      if (maiusc.includes('LOGIN')) {
        await tentar('AUTH LOGIN', [334], R.authLogin, 'AUTENTICACAO');
        await tentar(
          Buffer.from(cfg.user, 'utf8').toString('base64'),
          [334],
          R.usuario,
          'AUTENTICACAO',
          true,
        );
        await tentar(Buffer.from(o.senha, 'utf8').toString('base64'), [235], R.senha, 'AUTENTICACAO', true);
      } else if (maiusc.includes('PLAIN')) {
        const plano = Buffer.from(`\0${cfg.user}\0${o.senha}`, 'utf8').toString('base64');
        await tentar(`AUTH PLAIN ${plano}`, [235], R.authPlain, 'AUTENTICACAO', true);
      } else {
        const anunciou = trimPhp(Buffer.from(capacidades, 'utf8').subarray(0, 200).toString('utf8'));
        throw erro('AUTENTICACAO_NAO_SUPORTADA', M.authNaoImplementada(anunciou));
      }
      t = marcar('autenticacao', t);
    }

    await tentar(`MAIL FROM:<${cfg.from}>`, [250], R.remetente, 'REMETENTE_RECUSADO');
    await tentar(`RCPT TO:<${destino}>`, [250, 251], R.destinatario, 'DESTINATARIO_RECUSADO');
    await tentar('DATA', [354], R.data, 'MENSAGEM_RECUSADA');
    t = marcar('envelope', t);

    const tamanho = partes.reduce((soma, p) => soma + p.length, 0);
    dizer(`C: ${M.mensagemNaTranscricao(tamanho)}`);
    await escreverPartes(socket, [...partes, FIM_DA_MENSAGEM], sobra, () =>
      erro('MENSAGEM_RECUSADA', M.conexaoCaiuNaMensagem),
    );
    const resp = await ler();
    if (inteiroPhp(resp.slice(0, 3)) !== 250)
      throw erro('MENSAGEM_RECUSADA', M.mensagemRecusada(trimPhp(resp)));
    marcar('mensagem', t);

    // Daqui para baixo a mensagem JÁ FOI ACEITA: nada transforma o envio em
    // erro (senão a fila reenvia e o hospital recebe tudo duas vezes).
    try {
      escrever(socket, 'QUIT\r\n');
      dizer('C: QUIT');
      // Fecha sem descartar o que falta escrever (o fclose do PHP também
      // entrega o QUIT antes de fechar); quem não fechar some em 1 s.
      const s = socket;
      s.end();
      setTimeout(() => s.destroy(), 1000).unref();
      socket = null;
    } catch {
      // ignorado de propósito
    }
    return { etapas, transcricao };
  } catch (e) {
    if (e instanceof ErroSmtp) throw e;
    let msg = (e as Error).message ?? '';
    let codigo: Codigo = 'CONEXAO';
    for (const [prefixo, mapeado] of [
      ['TIMEOUT:', 'TEMPO_ESGOTADO'],
      ['ESCRITA:', 'CONEXAO'],
      ['RESPOSTA:', 'MENSAGEM_RECUSADA'],
    ] as const) {
      if (msg.startsWith(prefixo)) {
        codigo = mapeado;
        msg = msg.slice(prefixo.length);
        break;
      }
    }
    throw erro(codigo, msg);
  } finally {
    socket?.destroy();
  }
}
