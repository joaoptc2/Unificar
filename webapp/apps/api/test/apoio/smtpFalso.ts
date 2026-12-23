/**
 * Servidor SMTP FALSO dos testes (docs/porte-nucleo.md §4.5): escuta só em
 * 127.0.0.1, numa porta livre, guarda as mensagens em memória e é
 * roteirizado por teste — saudação errada, EHLO recusado, sem STARTTLS, TLS
 * com certificado não confiável, AUTH ausente, só PLAIN, LOGIN recusado,
 * MAIL/RCPT/DATA recusados, silêncio até estourar o tempo, conexão derrubada
 * depois do 250 do DATA. Nunca um SMTP real. O mesmo servidor atende o PHP e
 * o Node nos diferenciais (o mesmo roteiro, as mesmas respostas).
 *
 * O certificado é gerado na hora pelo openssl do sistema numa pasta
 * temporária (o PHP o aceita com -d openssl.cafile=<ca>; o Node, com o `ca`
 * passado por parâmetro ao cliente).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

export type Etapa =
  | 'saudacao'
  | 'EHLO'
  | 'STARTTLS'
  | 'AUTH LOGIN'
  | 'usuario'
  | 'senha'
  | 'AUTH PLAIN'
  | 'MAIL'
  | 'RCPT'
  | 'DATA'
  | 'FIM'
  | 'QUIT';

/** A resposta de uma etapa: o texto (várias linhas com \r\n), 'silencio' (nunca responde) ou 'derrubar'. */
export type Resposta = string;

export interface Roteiro {
  /** Anuncia e aceita STARTTLS (precisa do certificado). */
  starttls?: boolean;
  /** Métodos de AUTH anunciados no EHLO ('' = não anuncia AUTH). */
  auth?: string;
  /** Troca a resposta de uma etapa (para todas as conexões). */
  respostas?: Partial<Record<Etapa, Resposta>>;
  /** Resposta por destinatário (RCPT TO), para a fila: devolve o texto ou undefined (padrão). */
  porDestinatario?: (endereco: string) => Resposta | undefined;
  /** Fecha a conexão logo depois de responder ao fim da mensagem (o 250). */
  derrubarDepoisDoFim?: boolean;
  /** Espera (ms) antes de responder ao fim da mensagem (as corridas da fila). */
  demoraNoFim?: number;
  /** TLS desde o primeiro byte (encryption = ssl, porta 465); precisa do certificado. */
  sslDireto?: boolean;
  /**
   * No lugar da saudação, uma resposta que não termina (carga1-02, carga1-03):
   * 'continuacao' ("220-" + 1000 'A' por linha) ou 'sem-quebra' (blocos de 'A'
   * sem \n), até `tetoBytes` (padrão 32 MB; depois fica calado); ou
   * `{ gotejarMs }`: "220-ainda aqui" a cada tantos ms, para sempre.
   */
  saudacaoSemFim?: 'continuacao' | 'sem-quebra' | { gotejarMs: number };
  tetoBytes?: number;
  /** Só conta as mensagens (o `dados` fica vazio): para as rodadas de mensagens grandes (carga1-01). */
  naoGuardarDados?: boolean;
}

export interface MensagemRecebida {
  de: string;
  para: string;
  dados: string;
}

export interface Certificado {
  cert: string;
  key: string;
  /** O próprio certificado (autoassinado): é a CA que o cliente precisa aceitar. */
  ca: string;
  /** Caminho do arquivo da CA (para o -d openssl.cafile do PHP). */
  caminhoCa: string;
  pasta: string;
}

/**
 * Certificado autoassinado, válido por 2 dias: por padrão para localhost e
 * 127.0.0.1; `nomes` troca o subjectAltName (ex.: 'DNS:localhost' só, para
 * o host em IP do seg1-04).
 */
export function gerarCertificado(nomes = 'DNS:localhost,IP:127.0.0.1'): Certificado {
  const pasta = mkdtempSync(join(tmpdir(), 'smtp-falso-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      join(pasta, 'chave.pem'),
      '-out',
      join(pasta, 'cert.pem'),
      '-days',
      '2',
      '-subj',
      '/CN=localhost',
      '-addext',
      `subjectAltName=${nomes}`,
    ],
    { stdio: 'ignore' },
  );
  const cert = readFileSync(join(pasta, 'cert.pem'), 'utf8');
  return {
    cert,
    key: readFileSync(join(pasta, 'chave.pem'), 'utf8'),
    ca: cert,
    caminhoCa: join(pasta, 'cert.pem'),
    pasta,
  };
}

export function apagarCertificado(c: Certificado | null): void {
  if (c) rmSync(c.pasta, { recursive: true, force: true });
}

const PADRAO: Record<Etapa, string> = {
  saudacao: '220 smtp.teste ESMTP pronto',
  EHLO: '',
  STARTTLS: '220 2.0.0 pronto para TLS',
  'AUTH LOGIN': '334 VXNlcm5hbWU6',
  usuario: '334 UGFzc3dvcmQ6',
  senha: '235 2.7.0 autenticado',
  'AUTH PLAIN': '235 2.7.0 autenticado',
  MAIL: '250 2.1.0 remetente ok',
  RCPT: '250 2.1.5 destinatario ok',
  DATA: '354 envie a mensagem',
  FIM: '250 2.0.0 mensagem aceita',
  QUIT: '221 2.0.0 tchau',
};

export class SmtpFalso {
  readonly mensagens: MensagemRecebida[] = [];
  /** Os comandos de cada conexão, na ordem (a mensagem não entra; os base64 do AUTH sim). */
  readonly conexoes: string[][] = [];
  private readonly sockets = new Set<Socket>();

  private constructor(
    private readonly servidor: Server,
    readonly porta: number,
    private roteiro: Roteiro,
    private readonly certificado: Certificado | null,
  ) {}

  static async iniciar(roteiro: Roteiro = {}, certificado: Certificado | null = null): Promise<SmtpFalso> {
    let instancia: SmtpFalso | null = null;
    const servidor = createServer((s) => instancia!.atender(s));
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', () => ok()));
    const porta = (servidor.address() as { port: number }).port;
    instancia = new SmtpFalso(servidor, porta, roteiro, certificado);
    return instancia;
  }

  /** Troca o roteiro (para a próxima conexão). */
  trocar(roteiro: Roteiro): void {
    this.roteiro = roteiro;
  }

  limpar(): void {
    this.mensagens.length = 0;
    this.conexoes.length = 0;
  }

  async parar(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((ok) => this.servidor.close(() => ok()));
  }

  private resposta(etapa: Etapa, padrao?: string): Resposta {
    return this.roteiro.respostas?.[etapa] ?? padrao ?? PADRAO[etapa];
  }

  private ehlo(tls: boolean): string {
    const auth = this.roteiro.auth ?? 'LOGIN PLAIN';
    const linhas = ['250-smtp.teste ola'];
    if (this.roteiro.starttls && !tls) linhas.push('250-STARTTLS');
    if (auth !== '') linhas.push(`250-AUTH ${auth}`);
    linhas.push('250 8BITMIME');
    return linhas.join('\r\n');
  }

  private atender(cru: Socket): void {
    const comandos: string[] = [];
    this.conexoes.push(comandos);
    let s: Socket = cru;
    this.sockets.add(cru);
    let buffer = '';
    let etapa: 'cmd' | 'usuario' | 'senha' | 'dados' = 'cmd';
    let tls = false;
    let de = '';
    let para = '';
    let dados = '';
    let parado = false;

    const enviar = (r: Resposta, depois?: () => void): void => {
      if (parado) return;
      if (r === 'silencio') return;
      if (r === 'derrubar') {
        parado = true;
        s.destroy();
        return;
      }
      s.write(`${r}\r\n`, () => depois?.());
    };

    const processar = (linha: string): void => {
      if (etapa === 'usuario') {
        comandos.push(linha);
        etapa = 'senha';
        enviar(this.resposta('usuario'));
        return;
      }
      if (etapa === 'senha') {
        comandos.push(linha);
        etapa = 'cmd';
        // "{token}" repete a senha recebida em base64 (o servidor do vc-seg-01, com AUTH LOGIN).
        const r = this.resposta('senha');
        enviar(typeof r === 'string' ? r.replace('{token}', linha) : r);
        return;
      }
      comandos.push(linha);
      const maiusc = linha.toUpperCase();
      if (maiusc.startsWith('EHLO ') || maiusc.startsWith('HELO ')) {
        const r = this.resposta('EHLO', this.ehlo(tls));
        enviar(r === '' ? this.ehlo(tls) : r);
      } else if (maiusc === 'STARTTLS') {
        const r = this.resposta('STARTTLS');
        if (typeof r === 'string' && r.startsWith('220') && this.certificado) {
          enviar(r, () => {
            s.removeAllListeners('data');
            const seguro = new TLSSocket(s, {
              isServer: true,
              cert: this.certificado!.cert,
              key: this.certificado!.key,
            });
            seguro.on('error', () => undefined);
            seguro.on('data', aoDados);
            this.sockets.add(seguro);
            s = seguro;
            tls = true;
          });
        } else {
          enviar(r);
        }
      } else if (maiusc === 'AUTH LOGIN') {
        const r = this.resposta('AUTH LOGIN');
        if (typeof r === 'string' && r.startsWith('334')) etapa = 'usuario';
        enviar(r);
      } else if (maiusc.startsWith('AUTH PLAIN')) {
        // "{token}" na resposta repete o token recebido (o servidor do seg1-07).
        enviar(this.resposta('AUTH PLAIN').replace('{token}', linha.slice('AUTH PLAIN '.length)));
      } else if (maiusc.startsWith('MAIL FROM:')) {
        de = linha.slice(10).replace(/^<|>$/g, '');
        enviar(this.resposta('MAIL'));
      } else if (maiusc.startsWith('RCPT TO:')) {
        para = linha.slice(8).replace(/^<|>$/g, '');
        enviar(this.roteiro.porDestinatario?.(para) ?? this.resposta('RCPT'));
      } else if (maiusc === 'DATA') {
        const r = this.resposta('DATA');
        if (typeof r === 'string' && r.startsWith('354')) {
          etapa = 'dados';
          dados = '';
        }
        enviar(r);
      } else if (maiusc === 'QUIT') {
        enviar(this.resposta('QUIT'), () => s.end());
      } else {
        enviar('502 5.5.2 comando desconhecido');
      }
    };

    let buscarDesde = 0;
    const aoDados = (d: Buffer): void => {
      buffer += d.toString('latin1');
      for (;;) {
        if (etapa === 'dados') {
          // Procura o fim só no que chegou agora (mais 4 bytes): mensagens grandes sem custo quadrático.
          const fim = buffer.indexOf('\r\n.\r\n', buscarDesde);
          if (fim < 0) {
            buscarDesde = Math.max(0, buffer.length - 4);
            return;
          }
          buscarDesde = 0;
          dados = buffer.slice(0, fim);
          buffer = buffer.slice(fim + 5);
          etapa = 'cmd';
          this.mensagens.push({
            de,
            para,
            dados: this.roteiro.naoGuardarDados ? '' : Buffer.from(dados, 'latin1').toString('utf8'),
          });
          dados = '';
          const responder = () =>
            enviar(this.resposta('FIM'), () => {
              if (this.roteiro.derrubarDepoisDoFim) {
                parado = true;
                s.destroy();
              }
            });
          if (this.roteiro.demoraNoFim) setTimeout(responder, this.roteiro.demoraNoFim);
          else responder();
          continue;
        }
        const nl = buffer.indexOf('\r\n');
        if (nl < 0) return;
        const linha = Buffer.from(buffer.slice(0, nl), 'latin1').toString('utf8');
        buffer = buffer.slice(nl + 2);
        processar(linha);
      }
    };

    cru.on('error', () => undefined);
    cru.on('close', () => this.sockets.delete(cru));
    if (this.roteiro.sslDireto && this.certificado) {
      const seguro = new TLSSocket(cru, {
        isServer: true,
        cert: this.certificado.cert,
        key: this.certificado.key,
      });
      seguro.on('error', () => undefined);
      seguro.on('data', aoDados);
      seguro.once('secure', () => enviar(this.resposta('saudacao')));
      this.sockets.add(seguro);
      s = seguro;
      tls = true;
      return;
    }
    cru.on('data', aoDados);
    const semFim = this.roteiro.saudacaoSemFim;
    if (semFim !== undefined) {
      this.semFim(cru, semFim, this.roteiro.tetoBytes ?? 32 * 1024 * 1024);
      return;
    }
    enviar(this.resposta('saudacao'));
  }

  /** A saudação que não termina (carga1-02/03); para quando o cliente fecha. */
  private semFim(s: Socket, modo: NonNullable<Roteiro['saudacaoSemFim']>, teto: number): void {
    if (typeof modo === 'object') {
      const t = setInterval(() => {
        if (s.destroyed) clearInterval(t);
        else s.write('220-ainda aqui\r\n');
      }, modo.gotejarMs);
      s.on('close', () => clearInterval(t));
      return;
    }
    const bloco = modo === 'continuacao' ? `220-${'A'.repeat(1000)}\r\n`.repeat(64) : 'A'.repeat(64 * 1024);
    let enviados = 0;
    const encher = (): void => {
      while (!s.destroyed && enviados < teto) {
        enviados += bloco.length;
        if (!s.write(bloco)) {
          s.once('drain', encher);
          return;
        }
      }
    };
    encher();
  }
}
