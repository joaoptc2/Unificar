/**
 * Administração > E-mail > Recebimento (docs/porte-administracao.md
 * AD84–AD89; XA17, XA22): a configuração da caixa (mail.inbox.*) e o teste de
 * recebimento por IMAP ou POP3 — o MailInbox::test do PHP, com node:net e
 * node:tls, na mesma ordem e com os mesmos códigos (SEM_SERVIDOR, DNS,
 * CONEXAO, TEMPO_ESGOTADO, TLS, SAUDACAO, AUTENTICACAO, CAIXA, PROTOCOLO).
 *
 * XA22 (LGPD): o resultado leva só o total, se a mensagem do ciclo apareceu
 * e a data dela — nunca o remetente nem o assunto das mensagens de outras
 * pessoas; a transcrição não traz as linhas de cabeçalho nem as credenciais.
 * XA17: o servidor passa pela trava de rede e a conexão vai no IP conferido.
 */
import { lookup } from 'node:dns/promises';
import { isIP, connect as conectarTcp, type Socket } from 'node:net';
import { connect as conectarTls, type TLSSocket } from 'node:tls';
import type { Db } from '@unificar/db';
import { Administracao } from '@unificar/shared';
import type { Config } from '../../config';
import { ocultarSegredos } from '../../nucleo/email/enderecos';
import { conferidorDeDestino, DestinoRecusado } from '../../nucleo/email/redeSegura';
import { cifrarSegredo, revelarSegredo, segredoIlegivel } from '../../nucleo/email/segredo';
import { gravarConfiguracao, lerConfiguracoesComPrefixo } from '../../nucleo/settings';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
type Campo = Administracao.CampoCaixa;

// ── Configuração (AD85, AD86) ───────────────────────────────────────────

export async function configuracaoDaCaixa(
  db: Db,
  config: Config,
): Promise<{
  valores: Record<Campo, string>;
  senha: string;
  senhaGuardada: boolean;
  senhaIlegivel: boolean;
}> {
  const salvos = await lerConfiguracoesComPrefixo(db, 'mail.inbox.');
  const valores = {} as Record<Campo, string>;
  for (const c of A.CAMPOS_CAIXA) valores[c] = salvos.get(`mail.inbox.${c}`) ?? A.PADROES_CAIXA[c];
  const guardada = salvos.get('mail.inbox.password') ?? '';
  return {
    valores,
    senha: guardada === '' ? '' : revelarSegredo(guardada, config.APP_KEY),
    senhaGuardada: guardada !== '',
    senhaIlegivel: guardada !== '' && segredoIlegivel(guardada, config.APP_KEY),
  };
}

export async function telaDaCaixa(db: Db, config: Config): Promise<Administracao.ConfiguracaoCaixaTela> {
  const c = await configuracaoDaCaixa(db, config);
  return { valores: c.valores, senhaGuardada: c.senhaGuardada, senhaIlegivel: c.senhaIlegivel };
}

/**
 * MailInbox::save (N/MailInbox.php:73-126): normaliza e grava. O formulário
 * não tem `enabled` e o PHP grava sempre "0" (PDA17, igual de propósito).
 * O servidor novo passa pela trava de rede antes de gravar (XA17).
 */
export async function gravarCaixa(
  db: Db,
  config: Config,
  tabela: string,
  entrada: Administracao.GravacaoCaixa,
): Promise<{ ok: true } | { ok: false; status: 400; erro: string; mensagem: string }> {
  const e = A.GravacaoCaixa.parse(entrada);
  const valores: Partial<Record<Campo, string>> = { enabled: '0' };
  for (const c of A.CAMPOS_CAIXA) {
    if (c === 'enabled') continue;
    const cru = e.valores[c];
    // Caixa de seleção ausente = desmarcada (verify_peer), como o formulário do PHP.
    if (cru === undefined && c !== 'verify_peer') continue;
    valores[c] = A.normalizarCampoCaixa(c, cru ?? '0');
  }
  const conferir = conferidorDeDestino(config);
  if (conferir && valores.host) {
    try {
      await conferir(valores.host);
    } catch (erro) {
      if (erro instanceof DestinoRecusado)
        return { ok: false, status: 400, erro: 'endereco_interno', mensagem: erro.message };
      throw erro;
    }
  }
  for (const [c, v] of Object.entries(valores)) await gravarConfiguracao(db, `mail.inbox.${c}`, v, tabela);
  if (e.senha !== '')
    await gravarConfiguracao(db, 'mail.inbox.password', cifrarSegredo(e.senha, config.APP_KEY), tabela);
  return { ok: true };
}

export async function esquecerSenhaDaCaixa(db: Db): Promise<void> {
  const { sql } = await import('drizzle-orm');
  await db.execute(sql`DELETE FROM settings WHERE setting_key = 'mail.inbox.password'`);
}

// ── O cliente de diagnóstico (AD88) ─────────────────────────────────────

class FalhaCaixa extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/** Decodifica um cabeçalho RFC 2047 (=?charset?B|Q?...?=) o bastante para achar o código do ciclo. */
export function decodificarCabecalho(v: string): string {
  return v.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_m, charset: string, tipo: string, texto: string) => {
      try {
        const bytes =
          tipo.toUpperCase() === 'B'
            ? Buffer.from(texto, 'base64')
            : Buffer.from(
                texto
                  .replace(/_/g, ' ')
                  .replace(/=([0-9A-Fa-f]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16))),
                'latin1',
              );
        const nome = charset.toLowerCase();
        return new TextDecoder(nome === 'utf-8' || nome === 'utf8' ? 'utf-8' : 'latin1').decode(bytes);
      } catch {
        return texto;
      }
    },
  );
}

interface Mensagem {
  subject: string;
  date: string;
}

interface Sessao {
  socket: Socket | TLSSocket;
  buffer: Buffer;
  fim: boolean;
  acordar: (() => void) | null;
}

export interface ConfigTesteCaixa {
  valores: Record<Campo, string>;
  senha: string;
  /** Só nos testes: a autoridade do certificado do servidor de teste. */
  ca?: string | Buffer;
}

/**
 * MailInbox::test: conecta, autentica, conta as mensagens, lê os cabeçalhos
 * das até 10 últimas e procura `procurar` no assunto.
 */
export async function testarCaixa(
  config: Config,
  cfg: ConfigTesteCaixa,
  procurar: string,
): Promise<Administracao.ResultadoTesteCaixa> {
  const t0 = performance.now();
  const v = cfg.valores;
  const transcricao: string[] = [];
  const segredos = { senha: cfg.senha, usuario: v.user };
  const reg = (linha: string) => {
    if (transcricao.length < A.LINHAS_TRANSCRICAO_CAIXA) transcricao.push(ocultarSegredos(linha, segredos));
  };
  let total: number | null = null;
  let encontrada: Mensagem | null = null;
  const fim = (codigo: string | null, mensagem: string): Administracao.ResultadoTesteCaixa => ({
    ok: codigo === null,
    codigo,
    mensagem: ocultarSegredos(mensagem, segredos),
    dica: codigo ? (A.DICAS_CAIXA[codigo] ?? '') : '',
    ms: Math.max(0, Math.round(performance.now() - t0)),
    total,
    codigoProcurado: procurar === '' ? null : procurar,
    encontrada: procurar === '' ? null : encontrada !== null,
    dataDaEncontrada: encontrada?.date ?? null,
    transcricao,
  });

  if (v.host === '') return fim('SEM_SERVIDOR', M.semServidorCaixa);
  if (v.user === '') return fim('AUTENTICACAO', M.semUsuarioCaixa);

  const tempo = Math.max(3, Math.min(60, Number.parseInt(v.timeout, 10) || 12));
  const prazo = performance.now() + tempo * 3 * 1000;
  const porta = Number.parseInt(v.port, 10) || A.portaPadraoCaixa(v.protocol, v.security);
  const host = v.host.replace(/^\[(.*)\]$/, '$1');
  let s: Sessao | null = null;

  try {
    // DNS e trava de rede (XA17): conecta no IP conferido.
    let alvo = host;
    const conferir = conferidorDeDestino(config);
    if (conferir) {
      try {
        alvo = await conferir(host);
      } catch (e) {
        if (e instanceof DestinoRecusado && e.motivo === 'dns')
          throw new FalhaCaixa('DNS', `Servidor não encontrado: ${host}`);
        throw new FalhaCaixa('CONEXAO', (e as Error).message);
      }
    } else if (isIP(host) === 0) {
      try {
        await lookup(host);
      } catch {
        throw new FalhaCaixa('DNS', `Servidor não encontrado: ${host}`);
      }
    }

    const verificar = v.verify_peer === '1';
    s = await conectar(alvo, host, porta, v.security === 'ssl', verificar, tempo, cfg.ca);
    reg(`conectado a ${host}:${porta} (${v.security})`);

    const sessao = s;
    const ler = async (registrar = true): Promise<string> => {
      if (performance.now() > prazo)
        throw new FalhaCaixa('TEMPO_ESGOTADO', 'Tempo esgotado aguardando o servidor.');
      const espera = Math.min(tempo * 1000, prazo - performance.now());
      const l = await linha(sessao, espera);
      if (l === 'tempo') throw new FalhaCaixa('TEMPO_ESGOTADO', 'Tempo esgotado aguardando o servidor.');
      if (l === null) throw new FalhaCaixa('PROTOCOLO', 'O servidor encerrou a conexão.');
      if (registrar) reg(`< ${l}`);
      return l;
    };
    const escrever = (texto: string, sigiloso = false) => {
      reg(`> ${sigiloso ? '(credenciais omitidas)' : texto}`);
      if (sessao.socket.destroyed) throw new FalhaCaixa('CONEXAO', 'Conexão fechada.');
      sessao.socket.write(`${texto}\r\n`);
    };
    const tls = async () => {
      try {
        s = await subirTls(sessao, host, verificar, tempo, cfg.ca);
      } catch {
        throw new FalhaCaixa('TLS', `Falha ao ativar TLS (${v.protocol === 'pop3' ? 'STLS' : 'STARTTLS'}).`);
      }
      reg('-- TLS ativado --');
    };

    const mensagens: Mensagem[] = [];
    if (v.protocol === 'pop3') {
      const saud = await ler();
      if (!saud.startsWith('+OK')) throw new FalhaCaixa('SAUDACAO', `Saudação POP3 inesperada: ${saud}`);
      const cmd = async (c: string, sigiloso = false) => {
        escrever(c, sigiloso);
        const l = await ler();
        if (!l.startsWith('+OK')) throw new FalhaCaixa('PROTOCOLO', l.trim());
        return l;
      };
      if (v.security === 'starttls') {
        await cmd('STLS');
        await tls();
      }
      try {
        await cmd(`USER ${v.user}`, true);
        await cmd(`PASS ${cfg.senha}`, true);
      } catch (e) {
        throw new FalhaCaixa(
          'AUTENTICACAO',
          `Usuário ou senha recusados pelo servidor POP3. ${(e as Error).message}`,
        );
      }
      const stat = await cmd('STAT');
      const m = /^\+OK\s+(\d+)/.exec(stat);
      total = m ? Number(m[1]) : 0;
      const de = Math.max(1, total - (A.MENSAGENS_LIDAS_CAIXA - 1));
      for (let i = total; i >= de; i--) {
        await cmd(`TOP ${i} 0`);
        const msg: Mensagem = { subject: '', date: '' };
        let omitidas = 0;
        for (;;) {
          const l = await ler(false);
          if (l === '.') break;
          omitidas++;
          const sub = /^Subject:\s*(.+)$/i.exec(l);
          if (sub) msg.subject = decodificarCabecalho(sub[1]!.trim());
          const dt = /^Date:\s*(.+)$/i.exec(l);
          if (dt) msg.date = dt[1]!.trim();
        }
        reg(`< (${omitidas} linha(s) de cabeçalho omitidas)`);
        mensagens.push(msg);
      }
      try {
        await cmd('QUIT');
      } catch {
        // despedida não é erro
      }
    } else {
      const saud = await ler();
      if (!saud.startsWith('* OK')) throw new FalhaCaixa('SAUDACAO', `Saudação IMAP inesperada: ${saud}`);
      let tag = 0;
      const cmd = async (c: string, sigiloso = false, registrarResposta = true): Promise<string[]> => {
        const t = `A${String(++tag).padStart(3, '0')}`;
        escrever(`${t} ${c}`, sigiloso);
        const linhas: string[] = [];
        for (;;) {
          const l = await ler(registrarResposta);
          if (l.startsWith(`${t} `)) {
            const resto = l.slice(t.length + 1);
            if (!registrarResposta) reg(`< ${l}`);
            if (!resto.startsWith('OK')) throw new FalhaCaixa('PROTOCOLO', resto.trim());
            return linhas;
          }
          linhas.push(l);
          if (linhas.length > 500) throw new FalhaCaixa('PROTOCOLO', 'Resposta longa demais do servidor.');
        }
      };
      const aspas = (t: string) =>
        `"${t
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/[\r\n]/g, '')}"`;
      if (v.security === 'starttls') {
        await cmd('STARTTLS');
        await tls();
      }
      try {
        await cmd(`LOGIN ${aspas(v.user)} ${aspas(cfg.senha)}`, true);
      } catch (e) {
        throw new FalhaCaixa(
          'AUTENTICACAO',
          `Usuário ou senha recusados pelo servidor IMAP. ${(e as Error).message}`,
        );
      }
      const caixa = v.mailbox || 'INBOX';
      let sel: string[];
      try {
        sel = await cmd(`SELECT ${aspas(caixa)}`);
      } catch (e) {
        throw new FalhaCaixa('CAIXA', `Não foi possível abrir a caixa "${caixa}". ${(e as Error).message}`);
      }
      total = 0;
      for (const l of sel) {
        const m = /^\*\s+(\d+)\s+EXISTS/i.exec(l);
        if (m) total = Number(m[1]);
      }
      if (total > 0) {
        const de = Math.max(1, total - (A.MENSAGENS_LIDAS_CAIXA - 1));
        const resp = await cmd(
          `FETCH ${de}:${total} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`,
          false,
          false,
        );
        reg(`< (${resp.length} linha(s) de cabeçalho omitidas)`);
        let atual: Mensagem | null = null;
        for (const l of resp) {
          if (/^\*\s+\d+\s+FETCH/i.test(l)) {
            if (atual) mensagens.push(atual);
            atual = { subject: '', date: '' };
            continue;
          }
          if (!atual) continue;
          const sub = /^Subject:\s*(.+)$/i.exec(l);
          if (sub) atual.subject = decodificarCabecalho(sub[1]!.trim());
          const dt = /^Date:\s*(.+)$/i.exec(l);
          if (dt) atual.date = dt[1]!.trim();
        }
        if (atual) mensagens.push(atual);
        mensagens.reverse();
      }
      try {
        await cmd('LOGOUT');
      } catch {
        // despedida não é erro
      }
    }
    if (procurar !== '') encontrada = mensagens.find((m) => m.subject.includes(procurar)) ?? null;
    return fim(null, '');
  } catch (e) {
    if (e instanceof FalhaCaixa) return fim(e.codigo, e.message);
    return fim('PROTOCOLO', (e as Error).message ?? '');
  } finally {
    s?.socket.destroy();
  }
}

function prender(socket: Socket | TLSSocket, s: Partial<Sessao>): Sessao {
  const sessao = s as Sessao;
  sessao.socket = socket;
  sessao.buffer ??= Buffer.alloc(0);
  sessao.fim = false;
  sessao.acordar = null;
  const acordar = () => {
    const a = sessao.acordar;
    sessao.acordar = null;
    a?.();
  };
  socket.on('data', (d: Buffer) => {
    sessao.buffer = Buffer.concat([sessao.buffer, d]);
    acordar();
  });
  for (const ev of ['end', 'close', 'error'] as const) {
    socket.on(ev, () => {
      sessao.fim = true;
      acordar();
    });
  }
  return sessao;
}

function conectar(
  alvo: string,
  host: string,
  porta: number,
  ssl: boolean,
  verificar: boolean,
  tempoSeg: number,
  ca?: string | Buffer,
): Promise<Sessao> {
  return new Promise((ok, falha) => {
    const socket: Socket = ssl
      ? conectarTls({
          host: alvo,
          port: porta,
          rejectUnauthorized: verificar,
          ...(isIP(host) === 0 ? { servername: host } : {}),
          ...(ca ? { ca } : {}),
        })
      : conectarTcp({ host: alvo, port: porta });
    const tempo = setTimeout(() => {
      socket.destroy();
      falha(
        new FalhaCaixa(
          'TEMPO_ESGOTADO',
          `Não foi possível conectar em ${host}:${porta} — Connection timed out`,
        ),
      );
    }, tempoSeg * 1000);
    socket.once(ssl ? 'secureConnect' : 'connect', () => {
      clearTimeout(tempo);
      ok(prender(socket, {}));
    });
    socket.once('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(tempo);
      const detalhe = e.code === 'ECONNREFUSED' ? 'Connection refused' : (e.message ?? 'sem detalhe');
      falha(
        new FalhaCaixa(
          ssl && e.code !== 'ECONNREFUSED' ? 'TLS' : 'CONEXAO',
          `Não foi possível conectar em ${host}:${porta} — ${detalhe}`,
        ),
      );
    });
  });
}

function subirTls(
  s: Sessao,
  host: string,
  verificar: boolean,
  tempoSeg: number,
  ca?: string | Buffer,
): Promise<Sessao> {
  return new Promise((ok, falha) => {
    s.socket.removeAllListeners('data');
    const seguro = conectarTls({
      socket: s.socket,
      rejectUnauthorized: verificar,
      ...(isIP(host) === 0 ? { servername: host } : {}),
      ...(ca ? { ca } : {}),
    });
    const tempo = setTimeout(() => {
      seguro.destroy();
      falha(new Error('tempo'));
    }, tempoSeg * 1000);
    seguro.once('secureConnect', () => {
      clearTimeout(tempo);
      ok(prender(seguro, { buffer: Buffer.alloc(0) }));
    });
    seguro.once('error', (e: Error) => {
      clearTimeout(tempo);
      falha(e);
    });
  });
}

/** A próxima linha (sem CRLF), como o fgets($sock, 8192) do PHP; 'tempo' ou null no fim. */
async function linha(s: Sessao, esperaMs: number): Promise<string | null> {
  const limite = Date.now() + esperaMs;
  for (;;) {
    const nl = s.buffer.indexOf(0x0a);
    if (nl >= 0 && nl < 8191) {
      const l = s.buffer.subarray(0, nl + 1);
      s.buffer = s.buffer.subarray(nl + 1);
      return l.toString('utf8').replace(/[\r\n]+$/, '');
    }
    if (s.buffer.length >= 8191) {
      const l = s.buffer.subarray(0, 8191);
      s.buffer = s.buffer.subarray(8191);
      return l.toString('utf8');
    }
    if (s.fim) {
      if (s.buffer.length === 0) return null;
      const l = s.buffer.toString('utf8');
      s.buffer = Buffer.alloc(0);
      return l.replace(/[\r\n]+$/, '');
    }
    const resta = limite - Date.now();
    if (resta <= 0) return 'tempo';
    await new Promise<void>((ok) => {
      const t = setTimeout(() => {
        s.acordar = null;
        ok();
      }, resta);
      s.acordar = () => {
        clearTimeout(t);
        ok();
      };
    });
  }
}
