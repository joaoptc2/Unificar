/**
 * Integração da caixa de e-mail pessoal (docs/porte-meu-espaco.md §7.3,
 * MS85–MS110): IMAP falso e SMTP falso em 127.0.0.1 com certificado de
 * teste; resolvedor falso (os nomes `.example` "resolvem" para um IP
 * público, e a conexão vai ao servidor falso). Confere: a trava de SSRF ao
 * salvar e ao conectar (troca de DNS), a lista de portas, a senha que nunca
 * vai ao banco nem ao log nem à auditoria nem ao Redis em claro, o trancar e
 * o logout, duas pessoas, o MIME com imagens remotas bloqueadas, a resposta
 * pelo SMTP da pessoa e o interruptor `meu.email.ativo`.
 */
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Meu } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import type { RedeEmailPessoal } from '../../src/modulos/meu/email/rede';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ImapFalso } from '../apoio/imapFalso';
import { apagarCertificado, gerarCertificado, SmtpFalso, type Certificado } from '../apoio/smtpFalso';
import { definirSettings } from '../apoio/nucleo';

const P = 'meu8e_';
const SENHA = 'Senha@Ficticia1';
const SENHA_CAIXA = 'segredo-da-caixa-XYZ-987';
const CONTA = 'pessoa.ficticia@example.com';
const HOST_IMAP = 'imap.caixa-ficticia.example';
const HOST_SMTP = 'smtp.caixa-ficticia.example';
const M = Meu.MENSAGENS_MEU;

let amb: AmbienteTeste;
let cert: Certificado;
let imap: ImapFalso;
let smtp: SmtpFalso;
const logs: string[] = [];
const dns = new Map<string, string[]>();
let ana: Sessao;
let bia: Sessao;
let idAna = 0;

const MSG_HTML = [
  'From: =?UTF-8?B?Sm/Do28gRmljdMOtY2lv?= <joao@example.com>',
  'To: pessoa.ficticia@example.com',
  'Subject: =?ISO-8859-1?Q?Relat=F3rio_mensal?=',
  'Date: Wed, 16 Dec 2026 15:30:00 -0300',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/html; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  '<p>Ol=C3=A1</p><img src=3D"https://rastreio.example/pixel.png"><script>alert(1)</script>',
  '--b1',
  'Content-Type: application/pdf; name="plano.pdf"',
  'Content-Disposition: attachment; filename="plano.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0xLjQK',
  '--b1--',
  '',
].join('\r\n');

async function pedir(s: Sessao, metodo: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${API}/meu${url}`,
    ...comSessao(s),
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

const contaValida = (extra: Record<string, unknown> = {}) => ({
  usuario: CONTA,
  host: HOST_IMAP,
  porta: '993',
  seguranca: 'ssl',
  caixa: 'INBOX',
  smtp_host: HOST_SMTP,
  smtp_porta: '465',
  smtp_seg: 'ssl',
  ...extra,
});

beforeAll(async () => {
  cert = gerarCertificado(`DNS:${HOST_IMAP},DNS:${HOST_SMTP}`);
  imap = await ImapFalso.iniciar(cert, CONTA, SENHA_CAIXA);
  smtp = await SmtpFalso.iniciar({ sslDireto: true, auth: 'LOGIN PLAIN' }, cert);
  imap.mensagens = [
    {
      uid: 7,
      bruto:
        'From: Ana <ana@example.com>\r\nSubject: Primeira\r\nDate: Mon, 14 Dec 2026 08:00:00 -0300\r\n\r\ncorpo 1',
      lida: true,
    },
    { uid: 9, bruto: MSG_HTML },
  ];
  dns.set(HOST_IMAP, ['8.8.8.8']);
  dns.set(HOST_SMTP, ['8.8.4.4']);
  const rede: RedeEmailPessoal = {
    resolver: async (h) => {
      const r = dns.get(h);
      if (!r) throw new Error('NXDOMAIN');
      return r;
    },
    enderecoDeConexao: () => '127.0.0.1',
    ca: cert.ca,
    portasImap: [993, 143, imap.porta],
    portasSmtp: [465, 587, smtp.porta],
  };
  const destino = new Writable({
    write(c, _e, cb) {
      logs.push(String(c));
      cb();
    },
  });
  amb = await montarAmbiente({
    modulos: [...MODULOS.filter((m) => m.slug !== 'meu'), criarModuloMeu({ rede })],
    logger: { level: 'trace', stream: destino },
    extra: { APP_KEY: 'chave-de-teste-do-app-ficticia' },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  idAna = await criarUsuario(db, {
    username: `${P}ana`,
    nome: 'Ana Caixa',
    email: `${P}ana@example.com`,
    senha: SENHA,
  });
  await criarUsuario(db, {
    username: `${P}bia`,
    nome: 'Bia Caixa',
    email: `${P}bia@example.com`,
    senha: SENHA,
  });
  ana = (await entrar(amb.app, `${P}ana`, SENHA)).sessao!;
  bia = (await entrar(amb.app, `${P}bia`, SENHA)).sessao!;
}, 60_000);

afterAll(async () => {
  await definirSettings(amb.deps.banco.db, { 'meu.email.ativo': null });
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
  await imap.encerrar();
  await smtp.parar();
  apagarCertificado(cert);
});

describe('configurar: SSRF, portas e formato', () => {
  it('recusa e-mail incompleto, host interno, IP literal interno, nome que não resolve e porta fora da lista', async () => {
    expect(
      (await pedir(ana, 'PUT', '/email/conta', contaValida({ usuario: 'sem-arroba' }))).json(),
    ).toMatchObject({ mensagem: M.informeEmailCompleto });
    dns.set('interno.caixa-ficticia.example', ['8.8.8.8', '10.1.2.3']);
    for (const host of [
      'interno.caixa-ficticia.example',
      '127.0.0.1',
      '169.254.169.254',
      'nao-resolve.example',
      'localhost',
    ]) {
      const r = await pedir(ana, 'PUT', '/email/conta', contaValida({ host }));
      expect(r.statusCode, host).toBe(422);
      expect(r.json(), host).toMatchObject({ mensagem: M.servidorInvalido });
    }
    expect((await pedir(ana, 'PUT', '/email/conta', contaValida({ porta: '2525' }))).json()).toMatchObject({
      mensagem: Meu.NOVAS_MENSAGENS_MEU.portaNaoPermitida,
    });
  });

  it('grava a conta (sem senha) de cada pessoa', async () => {
    const r = await pedir(
      ana,
      'PUT',
      '/email/conta',
      contaValida({ porta: String(imap.porta), smtp_porta: String(smtp.porta) }),
    );
    expect(r.json()).toMatchObject({ mensagem: M.caixaConfigurada });
    const g = (await pedir(ana, 'GET', '/email')).json<Meu.ContaResposta>();
    expect(g).toMatchObject({ configurada: true, aberta: false, usuario: CONTA, host: HOST_IMAP });
    expect((await pedir(bia, 'GET', '/email')).json<Meu.ContaResposta>().configurada).toBe(false);
  });
});

describe('abrir, ler, responder e trancar', () => {
  it('senha errada não abre e não aparece na mensagem — nem quando o servidor a devolve na recusa (PDMS24, XMS42)', async () => {
    // O IMAP falso ecoa a senha recebida no NO do LOGIN: o PHP põe o texto da
    // exceção na tela sem trocar a senha (email.php:101); o app troca por
    // "(senha omitida)" como no responder (MS106).
    imap.ecoarSenhaNaRecusa = true;
    try {
      const r = await pedir(ana, 'POST', '/email/abrir', { senha: 'senha-errada-123' });
      expect(r.statusCode).toBe(422);
      const { mensagem } = r.json<{ mensagem: string }>();
      expect(mensagem).toMatch(/^Não consegui abrir a caixa: Usuário ou senha recusados/);
      expect(mensagem).toContain('Invalid credentials (recebida: (senha omitida))');
      expect(r.body).not.toContain('senha-errada-123');
    } finally {
      imap.ecoarSenhaNaRecusa = false;
    }
  });

  it('abre; a senha fica cifrada na sessão — nem no banco, nem no Redis em claro, nem na auditoria', async () => {
    const r = await pedir(ana, 'POST', '/email/abrir', { senha: SENHA_CAIXA });
    expect(r.json()).toMatchObject({ mensagem: M.caixaAberta });
    expect((await pedir(ana, 'GET', '/email')).json<Meu.ContaResposta>().aberta).toBe(true);
    const [linha] = (
      await amb.deps.banco.db.execute(sql`SELECT * FROM meu_email_contas WHERE user_id = ${idAna}`)
    )[0] as unknown as Record<string, unknown>[];
    expect(JSON.stringify(linha)).not.toContain(SENHA_CAIXA);
    expect(linha!.ultimo_ok).toBeTruthy();
    const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}*`);
    for (const k of chaves) {
      const c = k.slice(amb.deps.config.REDIS_PREFIX.length);
      const tipo = await amb.deps.redis.type(c);
      const valor =
        tipo === 'hash'
          ? JSON.stringify(await amb.deps.redis.hgetall(c))
          : tipo === 'string'
            ? await amb.deps.redis.get(c)
            : '';
      expect(valor ?? '').not.toContain(SENHA_CAIXA);
    }
    const aud = (
      await amb.deps.banco.db.execute(sql`
      SELECT action, details FROM audit_log WHERE user_id = ${idAna} AND action LIKE 'meu.email.%'`)
    )[0] as unknown as { action: string; details: string }[];
    // a senha errada do teste anterior também está lá, só com ok=false (revisão 2, seg2-01)
    expect(aud.map((a): unknown[] => [a.action, JSON.parse(a.details) as unknown])).toEqual([
      ['meu.email.abrir', { ok: false }],
      ['meu.email.abrir', { ok: true }],
    ]);
  });

  it('a outra pessoa não lê a caixa da primeira', async () => {
    expect((await pedir(bia, 'GET', '/email/mensagens')).statusCode).toBe(409);
    expect((await pedir(bia, 'GET', '/email/mensagens/9')).statusCode).toBe(409);
  });

  it('lista as mais recentes e lê o MIME com o HTML sanitizado e as imagens remotas bloqueadas', async () => {
    const l = (await pedir(ana, 'GET', '/email/mensagens')).json<Meu.ListaEmailResposta>();
    expect(l.erro).toBeNull();
    expect(l.mensagens.map((m) => [m.uid, m.assunto, m.lida])).toEqual([
      [9, 'Relatório mensal', false],
      [7, 'Primeira', true],
    ]);
    const m = (await pedir(ana, 'GET', '/email/mensagens/9')).json<Meu.MensagemLida>();
    expect(m.de).toEqual({ nome: 'João Fictício', email: 'joao@example.com' });
    expect(m.data).toBe('2026-12-16 15:30:00');
    expect(m.html).toContain('Olá');
    expect(m.html).not.toContain('rastreio.example');
    expect(m.html).not.toContain('script');
    expect(m.imagensBloqueadas).toBe(true);
    expect(m.anexos).toEqual([{ nome: 'plano.pdf', tipo: 'application/pdf', bytes: 9 }]);
    expect(m.assuntoResposta).toBe('Re: Relatório mensal');
    expect(m.citacao).toBe('\n\nEm 16/12/2026 às 15:30, João Fictício escreveu:\n> Olá');
    expect(imap.mensagens[1]!.lida).toBe(true);
  });

  it('responde pelo SMTP da pessoa; a auditoria guarda só o ok', async () => {
    const antes = smtp.mensagens.length;
    expect(
      (
        await pedir(ana, 'POST', '/email/mensagens/9/resposta', {
          para: 'sem-arroba',
          assunto: 'x',
          corpo: 'oi',
        })
      ).json(),
    ).toMatchObject({ mensagem: M.confiraDestinatario });
    const r = await pedir(ana, 'POST', '/email/mensagens/9/resposta', {
      para: 'joao@example.com',
      assunto: 'Re: Relatório mensal',
      corpo: 'Recebido <ok>\nobrigada',
    });
    expect(r.json()).toMatchObject({ mensagem: 'Resposta enviada para joao@example.com.' });
    expect(smtp.mensagens.length).toBe(antes + 1);
    expect(smtp.mensagens.at(-1)!.dados).toContain('Recebido &lt;ok&gt;<br />');
    const [aud] = (
      await amb.deps.banco.db.execute(sql`
      SELECT details FROM audit_log WHERE user_id = ${idAna} AND action = 'meu.email.responder' ORDER BY id DESC LIMIT 1`)
    )[0] as unknown as { details: string }[];
    expect(JSON.parse(aud!.details)).toEqual({ ok: true });
    expect(aud!.details).not.toContain('joao@example.com');
  });

  it('troca de DNS depois de salvar: a conexão é recusada (a conferência vale no uso)', async () => {
    dns.set(HOST_IMAP, ['192.168.0.10']);
    const l = (await pedir(ana, 'GET', '/email/mensagens')).json<Meu.ListaEmailResposta>();
    expect(l.erro).toBe('Servidor de e-mail inválido: use um endereço público.');
    dns.set(HOST_IMAP, ['8.8.8.8']);
  });

  it('trancar esquece a senha; logout apaga a sessão inteira', async () => {
    expect((await pedir(ana, 'POST', '/email/trancar')).json()).toMatchObject({ mensagem: M.senhaEsquecida });
    expect((await pedir(ana, 'GET', '/email')).json<Meu.ContaResposta>().aberta).toBe(false);
    await pedir(ana, 'POST', '/email/abrir', { senha: SENHA_CAIXA });
    await amb.app.inject({ method: 'POST', url: `${API}/auth/logout`, ...comSessao(ana) });
    const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}sess:*`);
    for (const k of chaves) {
      const campos = await amb.deps.redis.hkeys(k.slice(amb.deps.config.REDIS_PREFIX.length));
      const dados = await amb.deps.redis.hget(k.slice(amb.deps.config.REDIS_PREFIX.length), 'dados');
      if (dados && JSON.parse(dados).userId === idAna) expect(campos).not.toContain('x:meu_email_senha');
    }
    ana = (await entrar(amb.app, `${P}ana`, SENHA)).sessao!;
    expect((await pedir(ana, 'GET', '/email')).json<Meu.ContaResposta>().aberta).toBe(false);
  });

  it('a senha nunca aparece no log', () => {
    expect(logs.join('\n')).not.toContain(SENHA_CAIXA);
    expect(logs.join('\n')).not.toContain('senha-errada-123');
  });

  it('meu.email.ativo = 0 desliga as rotas da caixa', async () => {
    await definirSettings(amb.deps.banco.db, { 'meu.email.ativo': '0' });
    expect((await pedir(ana, 'GET', '/email')).statusCode).toBe(404);
    await definirSettings(amb.deps.banco.db, { 'meu.email.ativo': null });
    expect((await pedir(ana, 'GET', '/email')).statusCode).toBe(200);
  });
});
