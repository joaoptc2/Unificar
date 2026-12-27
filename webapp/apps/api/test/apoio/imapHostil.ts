/**
 * Servidor IMAP HOSTIL para os testes dos tetos do cliente da caixa pessoal
 * (docs/porte-meu-espaco.md, "Revisão, rodada 1": seg1-01, carga1-02,
 * carga1-03, carga1-04). Texto puro em 127.0.0.1 numa porta livre; saúda
 * "* OK" e, conforme o modo:
 *
 *  - `literais`: responde ao STARTTLS com N literais de M bytes, sem fim
 *    marcado (o cliente tem de cortar pelo orçamento de bytes);
 *  - `linhas`: responde ao STARTTLS com N linhas longas, sem fim marcado;
 *  - `calado`: responde "OK Begin TLS" e não faz o aperto de mão;
 *  - `lista`: faz o STARTTLS de verdade (certificado de teste), aceita o
 *    LOGIN e o SELECT e responde ao FETCH da lista com N literais de M
 *    bytes e o fim marcado.
 *
 * Escreve respeitando o fluxo (espera o "drain"): para de mandar quando o
 * cliente fecha, e conta os bytes que conseguiu mandar.
 */
import { createServer, type Server, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
import type { Certificado } from './smtpFalso';

export type ModoHostil = 'literais' | 'linhas' | 'calado' | 'lista';

export interface OpcoesHostil {
  modo: ModoHostil;
  /** Quantos blocos (literais ou linhas). */
  quantos: number;
  /** Bytes de cada bloco. */
  tamanho: number;
  cert?: Certificado;
}

export class ImapHostil {
  /** Bytes que o servidor conseguiu mandar (por conexão, somados). */
  enviados = 0;
  /** Conexões encerradas pelo outro lado (o cliente fechou). */
  fechadas = 0;

  private constructor(
    private readonly servidor: Server,
    readonly porta: number,
  ) {}

  static async iniciar(op: OpcoesHostil): Promise<ImapHostil> {
    let inst: ImapHostil | null = null;
    const servidor = createServer((s) => void inst!.atender(s, op));
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    inst = new ImapHostil(servidor, (servidor.address() as { port: number }).port);
    return inst;
  }

  private async escrever(s: Socket | TLSSocket, dados: string | Buffer): Promise<boolean> {
    if (s.destroyed) return false;
    const b = typeof dados === 'string' ? Buffer.from(dados, 'latin1') : dados;
    this.enviados += b.length;
    if (!s.write(b)) {
      await new Promise<void>((ok) => {
        const fim = () => {
          s.off('drain', fim);
          s.off('close', fim);
          ok();
        };
        s.on('drain', fim);
        s.on('close', fim);
      });
    }
    return !s.destroyed;
  }

  private async inundar(s: Socket | TLSSocket, op: OpcoesHostil, tag: string, fim: boolean): Promise<void> {
    const bloco = Buffer.alloc(op.tamanho, 0x42);
    for (let i = 0; i < op.quantos; i++) {
      if (op.modo === 'linhas') {
        if (!(await this.escrever(s, Buffer.concat([Buffer.from('* '), bloco, Buffer.from('\r\n')])))) return;
      } else {
        if (!(await this.escrever(s, `* ${i + 1} FETCH (UID ${i + 1} BODY[] {${op.tamanho}}\r\n`))) return;
        if (!(await this.escrever(s, bloco))) return;
        if (!(await this.escrever(s, ')\r\n'))) return;
      }
    }
    if (fim) await this.escrever(s, `${tag} OK FETCH completed\r\n`);
  }

  private atender(cru: Socket, op: OpcoesHostil): void {
    cru.on('error', () => {});
    cru.on('close', () => this.fechadas++);
    let s: Socket | TLSSocket = cru;
    let buffer = '';
    const aoLer = (d: Buffer) => {
      buffer += d.toString('latin1');
      let nl: number;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const linha = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const [tag, ...resto] = linha.split(' ');
        const cmd = resto.join(' ').toUpperCase();
        if (cmd === 'STARTTLS') {
          if (op.modo === 'calado') {
            void this.escrever(s, `${tag} OK Begin TLS negotiation now\r\n`);
          } else if (op.modo === 'lista') {
            void this.escrever(s, `${tag} OK Begin TLS negotiation now\r\n`).then(() => {
              cru.removeListener('data', aoLer);
              const t = new TLSSocket(cru, { isServer: true, cert: op.cert!.cert, key: op.cert!.key });
              t.on('error', () => {});
              t.on('data', aoLer);
              s = t;
            });
          } else {
            void this.inundar(s, op, tag!, false);
          }
          continue;
        }
        if (cmd.startsWith('LOGIN ')) void this.escrever(s, `${tag} OK LOGIN completed\r\n`);
        else if (cmd.startsWith('SELECT '))
          void this.escrever(s, `* 30 EXISTS\r\n${tag} OK SELECT completed\r\n`);
        else if (cmd.startsWith('FETCH ')) void this.inundar(s, op, tag!, true);
        else if (cmd.startsWith('LOGOUT')) void this.escrever(s, `* BYE\r\n${tag} OK\r\n`);
        else void this.escrever(s, `${tag} BAD comando desconhecido\r\n`);
      }
    };
    cru.on('data', aoLer);
    void this.escrever(cru, '* OK IMAP hostil pronto\r\n');
  }

  async encerrar(): Promise<void> {
    await new Promise<void>((ok) => this.servidor.close(() => ok()));
  }
}
