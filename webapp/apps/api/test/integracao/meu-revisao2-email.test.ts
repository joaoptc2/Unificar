/**
 * Integração da revisão 2 da caixa de e-mail pessoal
 * (docs/porte-meu-espaco.md §17), com o IMAP falso e um SMTP calado em
 * 127.0.0.1 (certificado de teste; os nomes `.example` "resolvem" para IPs
 * públicos e a conexão vai ao servidor local):
 *
 *  - seg2-01 e verif-seg-01 (revisão 3): teto de falhas ao abrir (por
 *    pessoa na conta, por pessoa e por conta só para quem nunca abriu), 429
 *    sem LOGIN, auditoria da falha só com o id e ok=false, sucesso zera, a
 *    conta não aparece em claro nas chaves do Redis; as falhas de outra
 *    pessoa não trancam o dono; erro de conexão não conta;
 *  - carga2-01: o "Responder" com teto de envios simultâneos (o SMTP calado
 *    vê no máximo 1 conversa da mesma pessoa);
 *  - carga2-04: a mensagem HTML densa de ~2 MiB não é sanitizada (vem o
 *    texto e o aviso), e o laço de eventos não para;
 *  - fid2-05: a porta SMTP vazia é recusada ao salvar (nada gravado);
 *  - fid2-07: o assunto "0" aparece como "(sem assunto)" na lista.
 */
import { createServer, type Server, type TLSSocket } from 'node:tls';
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
import { apagarCertificado, gerarCertificado, type Certificado } from '../apoio/smtpFalso';

const P = 'meu8r2e_';
const SENHA = 'Senha@Ficticia1';
const SENHA_CAIXA = 'a-senha-certa-da-caixa';
const CONTA = 'vitima.ficticia@example.com';
const HOST_A = 'imap.provedor-ficticio.example';
const HOST_B = 'imap.outro-provedor.example';
const HOST_SMTP = 'smtp.provedor-ficticio.example';
const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const LE = Meu.LIMITES_EMAIL;

let amb: AmbienteTeste;
let cert: Certificado;
let imap: ImapFalso;
let calado: Server;
let portaCalada = 0;
let abertasNoCalado = 0;
let maxAbertasNoCalado = 0;
let conexoesNoCalado = 0;
const socketsCalados = new Set<TLSSocket>();
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pedir(s: Sessao, metodo: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${API}/meu${url}`,
    ...comSessao(s),
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

const conta = (host: string, extra: Record<string, unknown> = {}) => ({
  usuario: CONTA,
  host,
  porta: String(imap.porta),
  seguranca: 'ssl',
  caixa: 'INBOX',
  smtp_host: HOST_SMTP,
  smtp_porta: String(portaCalada),
  smtp_seg: 'ssl',
  ...extra,
});

const logins = () => imap.comandos.filter((c) => c === 'LOGIN (omitido)').length;

async function auditoria(quem: string) {
  const r = (
    await amb.deps.banco.db.execute(sql`
      SELECT action, details FROM audit_log WHERE user_id = ${ids[quem]!} AND action LIKE 'meu.email.%' ORDER BY id`)
  )[0] as unknown as { action: string; details: string }[];
  return r.map((a) => [a.action, JSON.parse(a.details) as unknown]);
}

async function apagarContadores(padrao = 'meu:email:falhas:*') {
  const prefixo = amb.deps.config.REDIS_PREFIX;
  const chaves = await amb.deps.redis.keys(`${prefixo}${padrao}`);
  if (chaves.length > 0) await amb.deps.redis.del(...chaves.map((c) => c.slice(prefixo.length)));
}

beforeAll(async () => {
  cert = gerarCertificado(`DNS:${HOST_A},DNS:${HOST_B},DNS:${HOST_SMTP}`);
  imap = await ImapFalso.iniciar(cert, CONTA, SENHA_CAIXA);
  imap.mensagens = [
    {
      uid: 5,
      bruto: 'From: a@example.com\r\nSubject: 0\r\nDate: Mon, 14 Dec 2026 08:00:00 -0300\r\n\r\nzero',
    },
    {
      uid: 9,
      bruto: `From: b@example.com\r\nSubject: Boletim denso\r\nDate: Tue, 15 Dec 2026 09:00:00 -0300\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${'<p>a</p>'.repeat(262_094)}`,
    },
  ];
  // SMTP que aceita a conexão TLS e não diz nada (o envio espera a saudação).
  calado = createServer({ cert: cert.cert, key: cert.key }, (s) => {
    conexoesNoCalado++;
    abertasNoCalado++;
    maxAbertasNoCalado = Math.max(maxAbertasNoCalado, abertasNoCalado);
    socketsCalados.add(s);
    s.on('error', () => {});
    s.on('close', () => {
      abertasNoCalado--;
      socketsCalados.delete(s);
    });
  });
  await new Promise<void>((ok) => calado.listen(0, '127.0.0.1', ok));
  portaCalada = (calado.address() as { port: number }).port;
  const dns = new Map([
    [HOST_A, ['8.8.8.8']],
    [HOST_B, ['1.1.1.1']],
    [HOST_SMTP, ['8.8.4.4']],
  ]);
  const rede: RedeEmailPessoal = {
    resolver: async (h) => {
      const r = dns.get(h);
      if (!r) throw new Error('NXDOMAIN');
      return r;
    },
    enderecoDeConexao: () => '127.0.0.1',
    ca: cert.ca,
    portasImap: [993, imap.porta],
    portasSmtp: [465, 587, portaCalada],
  };
  amb = await montarAmbiente({
    modulos: [...MODULOS.filter((m) => m.slug !== 'meu'), criarModuloMeu({ rede })],
    extra: { APP_KEY: 'chave-de-teste-do-app-ficticia' },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  for (const nome of ['ana', 'bia', 'carla', 'dani', 'edu', 'fabi', 'gil', 'hel', 'ivo', 'nova']) {
    ids[nome] = await criarUsuario(db, {
      username: `${P}${nome}`,
      nome: `${nome} Revisão`,
      email: `${P}${nome}@example.com`,
      senha: SENHA,
    });
    sessoes[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
  }
}, 60_000);

afterAll(async () => {
  await apagarContadores();
  await apagarContadores('meu:email:abriu:*');
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
  await imap.encerrar();
  for (const s of socketsCalados) s.destroy();
  await new Promise((ok) => calado.close(ok));
  apagarCertificado(cert);
});

describe('fid2-05: porta SMTP vazia', () => {
  it('é recusada ao salvar (fora da lista de portas), e nada é gravado', async () => {
    const r = await pedir(sessoes.ana!, 'PUT', '/email/conta', conta(HOST_A, { smtp_porta: '' }));
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ mensagem: N.portaNaoPermitida });
    const [linhas] = (await amb.deps.banco.db.execute(
      sql`SELECT smtp_porta FROM meu_email_contas WHERE user_id = ${ids.ana!}`,
    )) as unknown as [unknown[]];
    expect(linhas).toEqual([]);
  });
});

describe('seg2-01: teto de falhas ao abrir a caixa', () => {
  it(`${LE.falhasAoAbrirCaixa} falhas, depois 429 sem LOGIN; a auditoria guarda cada falha só com ok=false`, async () => {
    const ana = sessoes.ana!;
    expect((await pedir(ana, 'PUT', '/email/conta', conta(HOST_A))).statusCode).toBe(200);
    const antes = logins();
    for (let i = 0; i < LE.falhasAoAbrirCaixa; i++) {
      const r = await pedir(ana, 'POST', '/email/abrir', { senha: `chute-${i}` });
      expect(r.statusCode).toBe(422);
      expect(r.json<{ mensagem: string }>().mensagem).toMatch(/^Não consegui abrir a caixa/);
    }
    expect(logins() - antes).toBe(LE.falhasAoAbrirCaixa);
    for (let i = 0; i < 30; i++) {
      const r = await pedir(ana, 'POST', '/email/abrir', { senha: `chute-mais-${i}` });
      expect(r.statusCode).toBe(429);
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
      expect(r.json<{ mensagem: string }>().mensagem).toBe(
        N.muitasTentativasCaixa(LE.minutosJanelaFalhasCaixa),
      );
    }
    // nenhuma das 30 chegou ao servidor; nem a senha certa, enquanto durar a janela
    expect((await pedir(ana, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(429);
    expect(logins() - antes).toBe(LE.falhasAoAbrirCaixa);
    const aud = await auditoria('ana');
    expect(aud).toEqual(
      Array.from({ length: LE.falhasAoAbrirCaixa }, () => ['meu.email.abrir', { ok: false }]),
    );
    // a conta não aparece em claro nas chaves nem nos valores do Redis
    const prefixo = amb.deps.config.REDIS_PREFIX;
    const chaves = await amb.deps.redis.keys(`${prefixo}meu:email:falhas:*`);
    // por pessoa na conta, por pessoa e por conta (revisão 3)
    expect(chaves.length).toBe(3);
    expect(chaves.join(' ')).not.toMatch(/vitima|provedor|example/);
  });

  it('verif-seg-01: as falhas de outra pessoa na mesma conta não trancam o dono, que abre com a senha certa', async () => {
    // Antes (revisão 2): o teto era só por conta, e a bia — dona da caixa — recebia 429 com a senha
    // certa depois das 5 falhas da ana, sem chegar ao servidor.
    const bia = sessoes.bia!;
    expect((await pedir(bia, 'PUT', '/email/conta', conta(HOST_A))).statusCode).toBe(200);
    const antes = logins();
    const r = await pedir(bia, 'POST', '/email/abrir', { senha: SENHA_CAIXA });
    expect(r.statusCode).toBe(200);
    expect(logins()).toBe(antes + 1);
    // a ana continua barrada na mesma conta (as falhas dela), mesmo com a senha certa
    expect((await pedir(sessoes.ana!, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(429);
    expect(logins()).toBe(antes + 1);
  });

  it(`verif-seg-01: com ${LE.falhasNaContaParaQuemNuncaAbriu} falhas na conta, somando pessoas, só espera quem nunca a abriu`, async () => {
    // a ana já tem 5 na conta; mais três pessoas com 5 cada → 20
    for (const nome of ['dani', 'edu', 'fabi']) {
      const s = sessoes[nome]!;
      expect((await pedir(s, 'PUT', '/email/conta', conta(HOST_A))).statusCode).toBe(200);
      for (let i = 0; i < LE.falhasAoAbrirCaixa; i++)
        expect((await pedir(s, 'POST', '/email/abrir', { senha: `${nome}-chute-${i}` })).statusCode).toBe(
          422,
        );
      expect((await pedir(s, 'POST', '/email/abrir', { senha: `${nome}-mais` })).statusCode).toBe(429);
    }
    const nova = sessoes.nova!;
    expect((await pedir(nova, 'PUT', '/email/conta', conta(HOST_A))).statusCode).toBe(200);
    const antes = logins();
    const recusa = await pedir(nova, 'POST', '/email/abrir', { senha: 'qualquer-uma' });
    expect(recusa.statusCode).toBe(429);
    expect(Number(recusa.headers['retry-after'])).toBeGreaterThan(0);
    expect(logins()).toBe(antes);
    // a bia, que já abriu esta conta pelo portal, abre com a senha certa
    expect((await pedir(sessoes.bia!, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(200);
    expect(logins()).toBe(antes + 1);
    // e erra sem ser barrada pelos outros: a falha dela conta só para ela
    expect((await pedir(sessoes.bia!, 'POST', '/email/abrir', { senha: 'bia-errou' })).statusCode).toBe(422);
    expect(logins()).toBe(antes + 2);
  });

  it(`verif-seg-01: quem troca de conta para seguir tentando para em ${LE.falhasAoAbrirCaixaPorPessoa} falhas`, async () => {
    const gil = sessoes.gil!;
    const contas = LE.falhasAoAbrirCaixaPorPessoa / LE.falhasAoAbrirCaixa;
    const antes = logins();
    for (let k = 0; k < contas; k++) {
      expect(
        (await pedir(gil, 'PUT', '/email/conta', conta(HOST_A, { usuario: `alvo${k}@example.com` })))
          .statusCode,
      ).toBe(200);
      for (let i = 0; i < LE.falhasAoAbrirCaixa; i++)
        expect((await pedir(gil, 'POST', '/email/abrir', { senha: `x${i}` })).statusCode).toBe(422);
      // regravar a mesma conta não zera nada
      expect(
        (await pedir(gil, 'PUT', '/email/conta', conta(HOST_A, { usuario: `alvo${k}@example.com` })))
          .statusCode,
      ).toBe(200);
      expect((await pedir(gil, 'POST', '/email/abrir', { senha: 'de-novo' })).statusCode).toBe(429);
    }
    expect(logins() - antes).toBe(LE.falhasAoAbrirCaixaPorPessoa);
    expect(
      (await pedir(gil, 'PUT', '/email/conta', conta(HOST_A, { usuario: 'mais-um@example.com' }))).statusCode,
    ).toBe(200);
    expect((await pedir(gil, 'POST', '/email/abrir', { senha: 'outro' })).statusCode).toBe(429);
    expect(logins() - antes).toBe(LE.falhasAoAbrirCaixaPorPessoa);
  });

  it('verif-seg-01: porta errada não conta como falha; corrigida a porta, a senha certa abre', async () => {
    const hel = sessoes.hel!;
    // 993 está na lista de portas, e nada escuta nela em 127.0.0.1: a conexão é recusada
    expect((await pedir(hel, 'PUT', '/email/conta', conta(HOST_B, { porta: '993' }))).statusCode).toBe(200);
    const antes = logins();
    for (let i = 0; i < LE.falhasAoAbrirCaixa + 2; i++) {
      const r = await pedir(hel, 'POST', '/email/abrir', { senha: SENHA_CAIXA });
      expect(r.statusCode).toBe(422);
      expect(r.json<{ mensagem: string }>().mensagem).toMatch(/Não foi possível conectar/);
    }
    expect(logins()).toBe(antes);
    expect((await pedir(hel, 'PUT', '/email/conta', conta(HOST_B))).statusCode).toBe(200);
    expect((await pedir(hel, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(200);
    expect(logins()).toBe(antes + 1);
  });

  it('verif-seg-01: usuário errado (credencial recusada) conta; corrigido o usuário, a senha certa abre', async () => {
    const ivo = sessoes.ivo!;
    expect(
      (await pedir(ivo, 'PUT', '/email/conta', conta(HOST_B, { usuario: 'errado@example.com' }))).statusCode,
    ).toBe(200);
    for (let i = 0; i < LE.falhasAoAbrirCaixa; i++)
      expect((await pedir(ivo, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(422);
    expect((await pedir(ivo, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(429);
    expect((await pedir(ivo, 'PUT', '/email/conta', conta(HOST_B))).statusCode).toBe(200);
    expect((await pedir(ivo, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(200);
  });

  it('passada a janela, a senha certa abre e zera os contadores', async () => {
    await apagarContadores();
    const ana = sessoes.ana!;
    expect((await pedir(ana, 'POST', '/email/abrir', { senha: 'mais-um-chute' })).statusCode).toBe(422);
    expect((await pedir(ana, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(200);
    const prefixo = amb.deps.config.REDIS_PREFIX;
    expect(await amb.deps.redis.keys(`${prefixo}meu:email:falhas:p:${ids.ana!}`)).toEqual([]);
    expect(await amb.deps.redis.keys(`${prefixo}meu:email:falhas:pc:${ids.ana!}:*`)).toEqual([]);
    expect(await amb.deps.redis.keys(`${prefixo}meu:email:abriu:${ids.ana!}:*`)).toHaveLength(1);
    expect((await auditoria('ana')).slice(-2)).toEqual([
      ['meu.email.abrir', { ok: false }],
      ['meu.email.abrir', { ok: true }],
    ]);
  });
});

describe('fid2-07 e carga2-04: lista e leitura', () => {
  it('o assunto "0" aparece como "(sem assunto)", como o ?: do PHP', async () => {
    const l = (await pedir(sessoes.ana!, 'GET', '/email/mensagens')).json<Meu.ListaEmailResposta>();
    expect(l.erro).toBeNull();
    expect(l.mensagens.find((m) => m.uid === 5)?.assunto).toBe('(sem assunto)');
  });

  it('a mensagem HTML densa de ~2 MiB vem como texto, com o aviso, e o laço de eventos não para', async () => {
    let ultima = performance.now();
    let maiorPausa = 0;
    const relogio = setInterval(() => {
      const agora = performance.now();
      maiorPausa = Math.max(maiorPausa, agora - ultima);
      ultima = agora;
    }, 5);
    try {
      const [a, b] = await Promise.all([
        pedir(sessoes.ana!, 'GET', '/email/mensagens/9'),
        pedir(sessoes.ana!, 'GET', '/email/mensagens/9'),
      ]);
      for (const r of [a, b]) {
        expect(r.statusCode).toBe(200);
        const m = r.json<Meu.MensagemLida>();
        expect(m.htmlGrandeDemais).toBe(true);
        expect(m.html).toBeNull();
        expect(m.texto.length).toBeGreaterThan(0);
      }
    } finally {
      clearInterval(relogio);
    }
    // antes: ~1,2 s por abertura (2,1 s com duas); agora só o leitor MIME
    expect(maiorPausa).toBeLessThan(600);
  });
});

describe('carga2-01: o "Responder" com teto de envios', () => {
  it('20 respostas simultâneas da mesma pessoa contra um SMTP calado: 1 conversa chega, 19 recebem 429', async () => {
    const carla = sessoes.carla!;
    expect((await pedir(carla, 'PUT', '/email/conta', conta(HOST_B))).statusCode).toBe(200);
    expect((await pedir(carla, 'POST', '/email/abrir', { senha: SENHA_CAIXA })).statusCode).toBe(200);
    conexoesNoCalado = 0;
    maxAbertasNoCalado = 0;
    const pedidos = Array.from({ length: 20 }, () =>
      pedir(carla, 'POST', '/email/mensagens/5/resposta', {
        para: 'destino@example.com',
        assunto: 'Re: 0',
        corpo: '€'.repeat(100_000),
      }),
    );
    // o servidor calado derruba a conversa depois de ver quantas chegaram
    await new Promise((r) => setTimeout(r, 1500));
    for (const s of socketsCalados) s.destroy();
    const r = await Promise.all(pedidos);
    const porStatus = r.reduce<Record<number, number>>((acc, x) => {
      acc[x.statusCode] = (acc[x.statusCode] ?? 0) + 1;
      return acc;
    }, {});
    expect(porStatus[429]).toBe(19);
    expect(porStatus[422]).toBe(1);
    expect(conexoesNoCalado).toBe(1);
    expect(maxAbertasNoCalado).toBe(1);
    expect(r.find((x) => x.statusCode === 429)!.json()).toMatchObject({ mensagem: N.envioOcupado });
    expect(M.naoEnviou('x')).toMatch(/^Não consegui enviar/);
  });
});
