/**
 * Servidor IMAP falso para os testes da caixa de e-mail pessoal
 * (docs/porte-meu-espaco.md §7.3): TLS desde o primeiro byte em 127.0.0.1,
 * numa porta livre, com uma caixa em memória. Atende só o que o cliente do
 * Meu espaço manda (LOGIN, SELECT, FETCH dos cabeçalhos, UID FETCH parcial,
 * UID STORE, LOGOUT). Nunca um servidor real; dados fictícios.
 */
import { createServer, type Server, type TLSSocket } from 'node:tls';
import type { Certificado } from './smtpFalso';

export interface MensagemFalsa {
  uid: number;
  bruto: string;
  lida?: boolean;
}

export class ImapFalso {
  readonly comandos: string[] = [];
  mensagens: MensagemFalsa[] = [];
  /**
   * O NO do LOGIN recusado devolve a senha recebida (PDMS24, XMS42): um
   * servidor que ecoa a credencial no texto da recusa — o pior caso para a
   * mensagem de erro que vai à tela.
   */
  ecoarSenhaNaRecusa = false;

  private constructor(
    private readonly servidor: Server,
    readonly porta: number,
    readonly usuario: string,
    readonly senha: string,
  ) {}

  static async iniciar(cert: Certificado, usuario: string, senha: string): Promise<ImapFalso> {
    let inst: ImapFalso | null = null;
    const servidor = createServer({ cert: cert.cert, key: cert.key }, (s) => inst!.atender(s));
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    inst = new ImapFalso(servidor, (servidor.address() as { port: number }).port, usuario, senha);
    return inst;
  }

  private atender(s: TLSSocket): void {
    let buffer = '';
    let logado = false;
    s.write('* OK IMAP falso pronto\r\n');
    s.on('error', () => {});
    s.on('data', (d: Buffer) => {
      buffer += d.toString('latin1');
      let nl: number;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const linha = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const [tag, ...resto] = linha.split(' ');
        const cmd = resto.join(' ');
        this.comandos.push(/^LOGIN /i.test(cmd) ? 'LOGIN (omitido)' : cmd);
        const ok = (t = 'OK concluído') => s.write(`${tag} ${t}\r\n`);
        const login = /^LOGIN "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"$/i.exec(cmd);
        if (login) {
          const tirar = (v: string) => v.replace(/\\(.)/g, '$1');
          if (tirar(login[1]!) === this.usuario && tirar(login[2]!) === this.senha) {
            logado = true;
            ok('OK LOGIN completed');
          } else {
            const eco = this.ecoarSenhaNaRecusa ? ` (recebida: ${tirar(login[2]!)})` : '';
            s.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials${eco}\r\n`);
          }
          continue;
        }
        if (/^LOGOUT/i.test(cmd)) {
          s.write('* BYE\r\n');
          ok();
          s.end();
          continue;
        }
        if (!logado) {
          s.write(`${tag} BAD não autenticado\r\n`);
          continue;
        }
        if (/^SELECT /i.test(cmd)) {
          s.write(`* ${this.mensagens.length} EXISTS\r\n* 0 RECENT\r\n`);
          ok('OK [READ-WRITE] SELECT completed');
          continue;
        }
        const faixa = /^FETCH (\d+):(\d+) \(UID FLAGS BODY\.PEEK\[HEADER\.FIELDS/i.exec(cmd);
        if (faixa) {
          for (let seq = Number(faixa[1]); seq <= Number(faixa[2]); seq++) {
            const m = this.mensagens[seq - 1];
            if (!m) continue;
            const fim = m.bruto.search(/\r?\n\r?\n/);
            const cab = (fim === -1 ? m.bruto : m.bruto.slice(0, fim)) + '\r\n\r\n';
            const n = Buffer.byteLength(cab, 'latin1');
            s.write(
              `* ${seq} FETCH (UID ${m.uid} FLAGS (${m.lida ? '\\Seen' : ''}) BODY[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)] {${n}}\r\n`,
            );
            s.write(Buffer.from(cab, 'latin1'));
            s.write(')\r\n');
          }
          ok('OK FETCH completed');
          continue;
        }
        const umaUid = /^UID FETCH (\d+) \(RFC822\.SIZE BODY\.PEEK\[\]<0\.(\d+)>\)/i.exec(cmd);
        if (umaUid) {
          const seq = this.mensagens.findIndex((m) => m.uid === Number(umaUid[1]));
          if (seq !== -1) {
            const m = this.mensagens[seq]!;
            const todo = Buffer.from(m.bruto, 'latin1');
            const parte = todo.subarray(0, Number(umaUid[2]));
            s.write(
              `* ${seq + 1} FETCH (UID ${m.uid} RFC822.SIZE ${todo.length} BODY[]<0> {${parte.length}}\r\n`,
            );
            s.write(parte);
            s.write(')\r\n');
          }
          ok('OK UID FETCH completed');
          continue;
        }
        const store = /^UID STORE (\d+) \+FLAGS \(\\Seen\)/i.exec(cmd);
        if (store) {
          const m = this.mensagens.find((x) => x.uid === Number(store[1]));
          if (m) m.lida = true;
          ok('OK STORE completed');
          continue;
        }
        s.write(`${tag} BAD comando desconhecido\r\n`);
      }
    });
  }

  async encerrar(): Promise<void> {
    await new Promise<void>((ok) => this.servidor.close(() => ok()));
  }
}
