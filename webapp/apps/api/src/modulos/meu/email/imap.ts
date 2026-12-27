/**
 * Cliente IMAP portado de core/src/ImapCliente.php (docs/porte-meu-espaco.md
 * MS93–MS96, MS109; DMS5): saudação `* OK`; `ssl` direto ou `STARTTLS` antes
 * de tudo; `LOGIN` com as credenciais entre aspas; `SELECT`; `FETCH` dos
 * cabeçalhos das últimas N; leitura parcial da mensagem (2 MiB) e `\Seen`.
 *
 * Diferenças de transporte (MS92, XMS8): conecta no IP já conferido pela
 * trava de SSRF, com o nome no SNI e na conferência do certificado (o PHP
 * resolvia o nome de novo); a busca da mensagem é parcial
 * (`BODY.PEEK[]<0.2097152>`), sem o recuo que dessincronizava a conexão
 * (PDMS12). Tetos do PHP: prazo de 20 s renovado por comando, literais
 * lidos por tamanho com teto, mais de 20 000 linhas sem concluir → recusa.
 *
 * Tetos do app (revisão 1, seg1-01, carga1-02, carga1-03, carga1-04): no
 * PHP o memory_limit derrubava só o pedido; aqui um processo atende todos,
 * então cada comando tem um ORÇAMENTO DE BYTES recebidos (linhas e
 * literais somados, contados na chegada, antes de qualquer leitura — um
 * servidor que inunda a conexão é cortado mesmo antes do LOGIN); os
 * literais são lidos em fluxo, guardando só o que serve (o resto é
 * descartado); os literais contam nas 20 000 linhas; a conversa inteira
 * tem prazo total, e o aperto de mão do STARTTLS tem prazo próprio.
 *
 * Nada é registrado: nem as linhas da conversa, nem as credenciais.
 */
import type { Socket } from 'node:net';
import { connect as conectarTcp } from 'node:net';
import { connect as conectarTls, type TLSSocket } from 'node:tls';
import { Meu, trimPhp } from '@unificar/shared';
import { cabecalhos, decodeCabecalho, endereco, dataDoCabecalho } from './mime';

export const TAMANHO_MAX = Meu.LIMITES_EMAIL.bytesMensagem;
const LE = Meu.LIMITES_EMAIL;
const MARCA_LITERAL = '\x00LITERAL\x00';
const LINHAS_MAX = 20_000;
const BYTES_LINHA = 16_384;

/** O orçamento de um comando: bytes recebidos no todo e bytes guardados de cada literal. */
interface Orcamento {
  bytes: number;
  guardarLiteral: number;
}
const ORCAMENTO_PADRAO: Orcamento = { bytes: LE.bytesRespostaImap, guardarLiteral: 64 * 1024 };

export class ErroImap extends Error {}

/** O servidor respondeu ao comando com a etiqueta, mas sem OK (NO ou BAD). */
export class RespostaSemOk extends ErroImap {}

/**
 * O LOGIN chegou ao servidor e foi recusado (NO ou BAD na etiqueta do
 * LOGIN). Só essa falha conta no teto de tentativas ao abrir a caixa (revisão
 * 3, verif-seg-01): conexão, TLS, porta fechada ou servidor fora do ar não
 * dizem nada sobre a senha.
 */
export class CredencialRecusada extends ErroImap {}

export interface AlvoImap {
  /** O nome do servidor (SNI e certificado). */
  host: string;
  /** O endereço onde conectar (o IP conferido). */
  endereco: string;
  porta: number;
  seguranca: 'ssl' | 'starttls';
  /** Segundos por operação (meu_email_conectar: 20). */
  tempoLimite: number;
  /** Segundos da conversa inteira (padrão: LIMITES_EMAIL.segundosTotaisImap). */
  prazoTotal?: number;
  ca?: string | Buffer;
}

interface ItemFetch {
  uid: number;
  seq: number;
  flags: string;
  dados: string;
  tamanho: number | null;
}

export interface ResumoImap {
  uid: number;
  seq: number;
  lida: boolean;
  de: { nome: string; email: string };
  assunto: string;
  data: string;
}

/** citar() do PHP: aspas, `\` e `"` escapados, CR e LF fora. */
export function citarImap(v: string): string {
  return `"${v
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]/g, '')}"`;
}

/**
 * O assunto na lista (ImapCliente.php:159, `decodeCabecalho(...) ?: '(sem
 * assunto)'`): o `?:` do PHP trata '0' como vazio (MS7; revisão 2, fid2-07).
 */
export function assuntoDaLista(cru: string): string {
  const assunto = decodeCabecalho(cru);
  return Meu.vazioPhp(assunto) ? '(sem assunto)' : assunto;
}

export class ClienteImap {
  private sock: Socket | TLSSocket | null = null;
  /** O que já foi juntado para leitura; o que chegou depois espera em `pedacos` (sem cópia a cada pedaço). */
  private buffer: Buffer = Buffer.alloc(0);
  private pedacos: Buffer[] = [];
  private fim = false;
  private acordar: (() => void) | null = null;
  private tag = 0;
  private limite = 0;
  private readonly prazoFinal: number;
  /** Bytes recebidos no comando atual e o teto dele. */
  private recebidos = 0;
  private orcamento = ORCAMENTO_PADRAO.bytes;
  private estourou = false;

  constructor(private readonly alvo: AlvoImap) {
    this.prazoFinal = Date.now() + (alvo.prazoTotal ?? LE.segundosTotaisImap) * 1000;
  }

  private prender(s: Socket | TLSSocket): void {
    this.sock = s;
    s.on('data', (d: Buffer) => {
      if (this.estourou) return;
      this.recebidos += d.length;
      if (this.recebidos > this.orcamento) {
        // Corta na chegada: nada além do orçamento fica na memória.
        this.estourou = true;
        this.pedacos = [];
        this.buffer = Buffer.alloc(0);
        this.fim = true;
        s.destroy();
      } else {
        this.pedacos.push(d);
      }
      this.acordar?.();
    });
    const terminar = () => {
      this.fim = true;
      this.acordar?.();
    };
    s.on('end', terminar);
    s.on('close', terminar);
    s.on('error', terminar);
  }

  /** Um comando novo: orçamento zerado e prazo por operação renovado (nunca além do prazo total). */
  private novoComando(orcamento: number): void {
    this.recebidos = this.buffer.length + this.pedacos.reduce((t, p) => t + p.length, 0);
    this.orcamento = orcamento;
    this.limite = Math.min(Date.now() + this.alvo.tempoLimite * 1000, this.prazoFinal);
  }

  private conferirOrcamento(): void {
    if (this.estourou) throw new ErroImap(Meu.NOVAS_MENSAGENS_MEU.imapDadosDemais);
  }

  private juntar(): void {
    if (this.pedacos.length === 0) return;
    this.buffer =
      this.buffer.length === 0 && this.pedacos.length === 1
        ? this.pedacos[0]!
        : Buffer.concat([this.buffer, ...this.pedacos]);
    this.pedacos = [];
  }

  private esperar(): Promise<void> {
    const resta = Math.min(this.limite, this.prazoFinal) - Date.now();
    if (resta <= 0) return Promise.reject(new ErroImap('Tempo esgotado aguardando o servidor de e-mail.'));
    return new Promise((ok, falha) => {
      const t = setTimeout(() => {
        this.acordar = null;
        falha(new ErroImap('Tempo esgotado aguardando o servidor de e-mail.'));
      }, resta);
      this.acordar = () => {
        clearTimeout(t);
        this.acordar = null;
        ok();
      };
    });
  }

  private async lerLinha(): Promise<string> {
    for (;;) {
      this.conferirOrcamento();
      if (!this.sock) throw new ErroImap('A conexão com o servidor foi encerrada.');
      this.juntar();
      const nl = this.buffer.indexOf(0x0a);
      if (nl !== -1 && nl < BYTES_LINHA) {
        const linha = this.buffer.subarray(0, nl + 1).toString('latin1');
        this.buffer = this.buffer.subarray(nl + 1);
        return linha.replace(/[\r\n]+$/, '');
      }
      if (this.buffer.length >= BYTES_LINHA - 1) {
        // fgets($sock, 16384): a linha longa vem em pedaços de 16 383 bytes.
        const pedaco = this.buffer.subarray(0, BYTES_LINHA - 1).toString('latin1');
        this.buffer = this.buffer.subarray(BYTES_LINHA - 1);
        return pedaco.replace(/[\r\n]+$/, '');
      }
      if (this.fim) throw new ErroImap('O servidor encerrou a conexão sem responder.');
      await this.esperar();
    }
  }

  /**
   * Um literal de n bytes, lido em fluxo: guarda os primeiros `guardar`
   * bytes e descarta o resto à medida que chega (a memória não cresce com n).
   */
  private async lerLiteral(n: number, guardar: number): Promise<string> {
    const guardados: Buffer[] = [];
    let quantosGuardados = 0;
    let falta = n;
    for (;;) {
      this.conferirOrcamento();
      this.juntar();
      if (this.buffer.length > 0 && falta > 0) {
        const pega = Math.min(falta, this.buffer.length);
        const parte = this.buffer.subarray(0, pega);
        if (quantosGuardados < guardar) {
          const cabe = parte.subarray(0, guardar - quantosGuardados);
          guardados.push(cabe);
          quantosGuardados += cabe.length;
        }
        this.buffer = this.buffer.subarray(pega);
        falta -= pega;
      }
      if (falta === 0) return Buffer.concat(guardados).toString('latin1');
      if (this.fim || !this.sock) throw new ErroImap('A conexão caiu no meio de uma mensagem.');
      await this.esperar();
    }
  }

  private escrever(linha: string): void {
    if (!this.sock || this.fim) throw new ErroImap('A conexão com o servidor foi encerrada.');
    this.sock.write(Buffer.from(`${linha}\r\n`, 'latin1'));
  }

  /** Um comando com etiqueta; devolve as linhas não etiquetadas (com os literais marcados). */
  private async comando(cmd: string, orc: Orcamento = ORCAMENTO_PADRAO): Promise<string[]> {
    this.novoComando(orc.bytes);
    const tag = `P${String(++this.tag).padStart(4, '0')}`;
    this.escrever(`${tag} ${cmd}`);
    const linhas: string[] = [];
    let lidas = 0;
    for (;;) {
      const l = await this.lerLinha();
      const lit = /\{(\d+)\}$/.exec(l);
      if (lit) {
        const n = Number(lit[1]);
        // Um bloco maior que o orçamento inteiro nem começa a ser lido.
        if (n > orc.bytes) throw new ErroImap(`O servidor anunciou um bloco grande demais (${n} bytes).`);
        if ((lidas += 2) > LINHAS_MAX)
          throw new ErroImap('O servidor mandou linhas demais sem concluir o comando.');
        linhas.push(l);
        linhas.push(MARCA_LITERAL + (await this.lerLiteral(n, orc.guardarLiteral)));
        continue;
      }
      if (l.startsWith(`${tag} `)) {
        const resto = trimPhp(l.slice(tag.length + 1));
        if (!resto.toUpperCase().startsWith('OK')) throw new RespostaSemOk(resto);
        return linhas;
      }
      linhas.push(l);
      if (++lidas > LINHAS_MAX) throw new ErroImap('O servidor mandou linhas demais sem concluir o comando.');
    }
  }

  async conectar(): Promise<void> {
    this.novoComando(ORCAMENTO_PADRAO.bytes);
    const { host, endereco: ip, porta, seguranca, ca } = this.alvo;
    const servername = /^[\d.]+$|:/.test(host) ? undefined : host;
    await new Promise<void>((ok, falha) => {
      const erro = (e: Error) =>
        falha(
          new ErroImap(`Não foi possível conectar em ${host}:${porta}${e.message ? ` — ${e.message}` : ''}.`),
        );
      const t = setTimeout(() => erro(new Error('Connection timed out')), this.alvo.tempoLimite * 1000);
      const s =
        seguranca === 'ssl'
          ? conectarTls({ host: ip, port: porta, servername, ca, rejectUnauthorized: true }, () => {
              clearTimeout(t);
              ok();
            })
          : conectarTcp({ host: ip, port: porta }, () => {
              clearTimeout(t);
              ok();
            });
      s.once('error', (e: Error) => {
        clearTimeout(t);
        erro(e);
      });
      this.prender(s);
    });
    const saudacao = await this.lerLinha();
    if (!saudacao.startsWith('* OK')) {
      this.fechar();
      throw new ErroImap(`O servidor não respondeu como IMAP: ${saudacao.slice(0, 200)}`);
    }
    if (seguranca === 'starttls') {
      await this.comando('STARTTLS');
      const cru = this.sock as Socket;
      cru.removeAllListeners('data');
      cru.removeAllListeners('end');
      cru.removeAllListeners('close');
      cru.removeAllListeners('error');
      this.buffer = Buffer.alloc(0);
      this.pedacos = [];
      this.novoComando(ORCAMENTO_PADRAO.bytes);
      // O aperto de mão tem prazo: um servidor que responde OK e se cala não prende o pedido (carga1-04).
      const resta = Math.max(0, this.limite - Date.now());
      await new Promise<void>((ok, falha) => {
        const s = conectarTls({ socket: cru, servername, ca, rejectUnauthorized: true }, () => {
          clearTimeout(t);
          ok();
        });
        const t = setTimeout(() => {
          s.destroy();
          cru.destroy();
          falha(new ErroImap('Tempo esgotado na criptografia (STARTTLS) com o servidor de e-mail.'));
        }, resta);
        s.once('error', () => {
          clearTimeout(t);
          falha(new ErroImap('O servidor aceitou STARTTLS mas a criptografia falhou.'));
        });
        this.prender(s);
      });
    }
  }

  async autenticar(usuario: string, senha: string): Promise<void> {
    try {
      await this.comando(`LOGIN ${citarImap(usuario)} ${citarImap(senha)}`);
    } catch (e) {
      // O texto é o do PHP para qualquer falha do LOGIN (ImapCliente.php:97); a classe diz se o
      // servidor recusou a credencial ou se a conversa caiu antes da resposta.
      const mensagem =
        'Usuário ou senha recusados pelo servidor. No Zoho, use uma SENHA DE APLICATIVO — a senha normal da conta é recusada ' +
        `quando há verificação em duas etapas. (${(e as Error).message})`;
      throw e instanceof RespostaSemOk ? new CredencialRecusada(mensagem) : new ErroImap(mensagem);
    }
  }

  /** SELECT da caixa; o total vem do EXISTS. */
  async selecionar(caixa: string): Promise<number> {
    for (const l of await this.comando(`SELECT ${citarImap(caixa)}`)) {
      const m = /^\*\s+(\d+)\s+EXISTS/i.exec(l);
      if (m) return Number(m[1]);
    }
    return 0;
  }

  private static agrupar(linhas: string[]): ItemFetch[] {
    const itens: ItemFetch[] = [];
    let atual: ItemFetch | null = null;
    const colher = (item: ItemFetch, trecho: string) => {
      if (item.uid === 0) {
        const m = /\bUID\s+(\d+)/i.exec(trecho);
        if (m) item.uid = Number(m[1]);
      }
      if (item.flags === '') {
        const m = /\bFLAGS\s*\(([^)]*)\)/i.exec(trecho);
        if (m) item.flags = m[1]!;
      }
      if (item.tamanho === null) {
        const m = /\bRFC822\.SIZE\s+(\d+)/i.exec(trecho);
        if (m) item.tamanho = Number(m[1]);
      }
    };
    for (const l of linhas) {
      if (l.startsWith(MARCA_LITERAL)) {
        if (atual) atual.dados += l.slice(MARCA_LITERAL.length);
        continue;
      }
      const m = /^\*\s+(\d+)\s+FETCH\s*\((.*)$/is.exec(l);
      if (m) {
        if (atual) itens.push(atual);
        atual = { uid: 0, seq: Number(m[1]), flags: '', dados: '', tamanho: null };
        colher(atual, m[2]!);
        continue;
      }
      if (atual) colher(atual, l);
    }
    if (atual) itens.push(atual);
    return itens;
  }

  /** As N mais recentes, mais novas primeiro (data, depois sequência). */
  async listar(total: number, quantos: number): Promise<ResumoImap[]> {
    if (total <= 0) return [];
    const de = Math.max(1, total - quantos + 1);
    const itens = ClienteImap.agrupar(
      await this.comando(
        `FETCH ${de}:${total} (UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)])`,
        { bytes: LE.bytesListaImap, guardarLiteral: LE.bytesCabecalhosGuardados },
      ),
    );
    const msgs = itens.map((item) => {
      const cab = cabecalhos(item.dados);
      return {
        uid: item.uid,
        seq: item.seq,
        lida: item.flags.includes('\\Seen'),
        de: endereco(cab.from ?? ''),
        assunto: assuntoDaLista(cab.subject ?? ''),
        data: dataDoCabecalho(cab.date ?? ''),
      };
    });
    msgs.sort((a, b) => (a.data === b.data ? b.seq - a.seq : a.data < b.data ? 1 : -1));
    return msgs;
  }

  /** A mensagem bruta (até 2 MiB), se existe; marca `\Seen` quando pedido. */
  async mensagemBruta(
    uid: number,
    marcarLida: boolean,
  ): Promise<{ bruto: string; truncada: boolean } | null> {
    const itens = ClienteImap.agrupar(
      await this.comando(`UID FETCH ${uid} (RFC822.SIZE BODY.PEEK[]<0.${TAMANHO_MAX}>)`, {
        bytes: LE.bytesLeituraImap,
        guardarLiteral: TAMANHO_MAX,
      }),
    );
    const item = itens.find((i) => i.uid === uid) ?? itens[0];
    if (!item) return null;
    const truncada = (item.tamanho ?? 0) > TAMANHO_MAX || item.dados.length >= TAMANHO_MAX;
    if (marcarLida) {
      try {
        await this.comando(`UID STORE ${uid} +FLAGS (\\Seen)`);
      } catch {
        // marcar como lida é melhor esforço, como no PHP
      }
    }
    return { bruto: item.dados.slice(0, TAMANHO_MAX), truncada };
  }

  fechar(): void {
    const s = this.sock;
    if (!s) return;
    try {
      if (!this.fim) s.write(`P${String(++this.tag).padStart(4, '0')} LOGOUT\r\n`);
    } catch {
      // a conexão já caiu
    }
    s.end();
    s.destroy();
    this.sock = null;
  }
}
